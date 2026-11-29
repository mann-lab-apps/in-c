"""Set up an isolated ad-hoc QA copy and correlate its LLDB fault frames."""
from pathlib import Path
import json
import plistlib
import shlex
import subprocess
import time

from mac_dump import framework_uuid, prepare_symbols


def read_entitlements(bundle, architecture=None):
    select = ['--architecture', architecture] if architecture else []
    info = subprocess.check_output(['/usr/bin/codesign', '-d', *select, '--entitlements', ':-', bundle],
                                   stderr=subprocess.DEVNULL, timeout=20)
    return plistlib.loads(info) if info else {}


def resign(bundle, work, allow_debug):
    entitlements = read_entitlements(bundle)
    if allow_debug:
        entitlements['com.apple.security.get-task-allow'] = True
    policy = work / ('helper-debug.plist' if allow_debug else 'app-debug.plist')
    policy.write_bytes(plistlib.dumps(entitlements))
    subprocess.run(['/usr/bin/codesign', '--force', '--sign', '-', '--options', 'runtime',
                    '--entitlements', policy, bundle], check=True, timeout=60)


def code_hash(bundle):
    summary = subprocess.run(['/usr/bin/codesign', '--display', '--architecture', 'x86_64', '--verbose=4', bundle],
                             capture_output=True, text=True, check=True, timeout=20)
    line, = [line for line in summary.stderr.splitlines() if line.startswith('CDHash=')]
    return line.removeprefix('CDHash=')


def prepare_copy(app, work, *, renderer_debug=True):
    uuid = framework_uuid(app)
    helper, = app.rglob('*Helper (Renderer).app')
    resign(helper, work, renderer_debug)
    resign(app, work, False)
    subprocess.run(['/usr/bin/codesign', '--verify', '--deep', '--strict', app], check=True, timeout=60)
    assert framework_uuid(app) == uuid
    return helper, uuid


def prepare(root, work, app, cache):
    helper, uuid = prepare_copy(app, work)
    symbols, header = prepare_symbols(cache, uuid)
    (root / 'live-debug-identity.json').write_text(json.dumps(
        {'frameworkX64Uuid': uuid, 'symbolModule': header, 'diagnosticAdHoc': True,
         'appCodeHash': code_hash(app), 'rendererCodeHash': code_hash(helper)}, indent=2) + '\n')
    return symbols, uuid


def run_observer(args, log, timing, renderer_pid, timeout):
    def mark(phase, **details):
        with timing.open('a') as stream:
            stream.write(json.dumps({'phase': phase, 'unixMs': time.time_ns() // 1000000,
                                     'rendererPid': renderer_pid, **details}) + '\n')

    mark('spawn-requested')
    with subprocess.Popen(args, stdout=log, stderr=subprocess.STDOUT) as child:
        try:
            mark('spawned', processPid=child.pid)
            status = child.wait(timeout=timeout)
        except BaseException:
            child.kill()
            child.wait()
            raise
    mark('finished', exitCode=status)
    return status


def observe(trace, ready, root, stop, direct=False, startup_wait=False, after_page_enable=False):
    deadline = time.monotonic() + 160
    request = ready.with_suffix('.request')
    while time.monotonic() < deadline and not stop.is_set():
        if request.is_file() and trace.exists():
            lines = trace.read_text().splitlines()
            if after_page_enable:
                lines.reverse()
            for line in lines:
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                for item in row.get('app', []):
                    if item['role'] != 'renderer':
                        continue
                    if startup_wait:
                        if not item.get('startupWait'):
                            continue
                        (root / 'renderer-startup-gate.json').write_text(json.dumps(
                            {'pid': item['pid'], 'startupWait': True, 'sampleMs': row['ms']}) + '\n')
                    (root / 'renderer-first-sample.json').write_text(json.dumps(
                        {'pid': item['pid'], 'startupWait': bool(item.get('startupWait')), 'sampleMs': row['ms']}) + '\n')
                    plugin = Path(__file__).with_name('mac_lldb_watch.py').resolve()
                    output = root / 'renderer-lldb.json'
                    command = shlex.join(['studio-snapshot', str(item['pid']), str(output)])
                    with (root / 'renderer-lldb.log').open('w') as log:
                        args = ['/usr/bin/xcrun', 'lldb', '--batch', '--no-lldbinit',
                                '-O', 'settings set target.preload-symbols false']
                        load_command = 'command script import ' + shlex.quote(str(plugin))
                        if direct:
                            watch = shlex.join(['studio-observe', str(item['pid']), str(ready), str(output)])
                            args += ['-o', load_command, '-o', watch]
                        else:
                            args += ['-p', str(item['pid']), '-o', load_command,
                                     '-o', 'process handle SIGTRAP -s true -n true -p true',
                                     '-o', 'script from pathlib import Path; Path(' + repr(str(ready)) + ').touch()',
                                     '-o', 'continue', '-k', command, '-o', command]
                        status = run_observer(args, log, root / 'renderer-lldb-launch.jsonl',
                                              item['pid'], timeout=235 if direct else 195)
                    if not ready.exists():
                        ready.with_suffix('.failed').write_text(str(status))
                    return
        stop.wait(0.25)


def symbolize(result, symbols, uuid):
    # A Breakpad FUNC record covers subsequent line rows in that function.
    offsets = {frame['offset'] for frame in result.get('frames', [])
               if (frame['uuid'] or '').replace('-', '').upper() == uuid and frame['offset'] is not None}
    if not offsets:
        return result
    offsets = sorted(offsets)
    files, resolved = {}, {}
    index = 0
    end = 0
    found = []
    name = None
    symbol_file = symbols / 'Electron Framework' / (uuid + '0') / 'Electron Framework.sym'
    with symbol_file.open() as stream:
        assert stream.readline().strip() == f'MODULE mac x86_64 {uuid}0 Electron Framework'
        for line in stream:
            if index == len(offsets) and not found:
                break
            if line.startswith('FILE '):
                identifier, source = line[5:].strip().split(' ', 1)
                files[identifier] = source
            elif line.startswith('FUNC '):
                fields = line[5:].strip().removeprefix('m ').split(' ', 3)
                start, size = (int(value, 16) for value in fields[:2])
                end = start + size
                name = fields[3]
                found = []
                while index < len(offsets) and offsets[index] < end:
                    offset = offsets[index]
                    index += 1
                    if offset >= start:
                        resolved[offset] = {'function': name, 'functionOffset': offset - start}
                        found.append(offset)
            elif found and line[0] in '0123456789abcdefABCDEF':
                parts = line.strip().split()
                if len(parts) == 4:
                    begin, size = (int(value, 16) for value in parts[:2])
                    for offset in found:
                        if begin <= offset < min(end, begin + size):
                            resolved[offset].update({'file': files.get(parts[3]), 'line': int(parts[2])})
    for frame in result['frames']:
        if (frame['uuid'] or '').replace('-', '').upper() == uuid and frame.get('offset') in resolved:
            frame['matchedSymbol'] = resolved[frame['offset']]
    return result
