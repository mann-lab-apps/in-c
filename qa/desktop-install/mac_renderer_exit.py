"""Collect macOS termination evidence for the renderer of an isolated startup trial."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
import json
import os
import re
import select
import subprocess
import sys
import time
import unicodedata


def report_files():
    files = {}
    errors = []
    locations = (Path.home() / 'Library/Logs/DiagnosticReports', Path('/Library/Logs/DiagnosticReports'))
    for label, location in zip(('user', 'system'), locations):
        try:
            for folder in (location, location / 'Retired'):
                if not folder.exists():
                    continue
                for path in folder.glob('*.ips'):
                    if not path.is_symlink():
                        info = path.stat()
                        files[path] = (info.st_mtime_ns, info.st_size)
        except OSError as exc:
            errors.append({'location': label, 'errno': exc.errno})
    return files, errors


def mac_time(value):
    try:
        parsed = datetime.fromisoformat(value)
    except (ValueError, TypeError):
        return None
    return parsed if parsed.tzinfo is not None else None


def fields(value, names):
    return {name: value[name] for name in names if isinstance(value.get(name), (str, int))}


def match_report(data, pids, helper_name, start, end):
    header, body = data.split(b'\n', 1)
    metadata, crash = json.loads(header), json.loads(body)
    name = unicodedata.normalize('NFC', crash.get('procName', ''))
    captured = mac_time(crash.get('captureTime') or metadata.get('timestamp'))
    if (str(metadata.get('bug_type')) != '309' or name != unicodedata.normalize('NFC', helper_name)
            or crash.get('pid') not in pids or captured is None or not start <= captured <= end):
        return None

    stack = []
    register_pc = None
    images, threads, fault = crash.get('usedImages', []), crash.get('threads', []), crash.get('faultingThread')
    if isinstance(fault, int) and 0 <= fault < len(threads):
        thread = threads[fault]
        registers = thread.get('threadState', {})
        for register in ('rip', 'pc'):
            value = registers.get(register, {}).get('value')
            if isinstance(value, int):
                register_pc = {'register': register, 'value': value}
                break
        for frame in thread.get('frames', [])[:12]:
            index = frame.get('imageIndex')
            image = images[index] if isinstance(index, int) and 0 <= index < len(images) else {}
            stack.append({**fields(frame, ('symbol', 'imageOffset')), **fields(image, ('name', 'uuid', 'arch', 'base', 'size'))})
    return {
        **fields(crash, ('pid', 'parentPid', 'procName', 'procLaunch', 'cpuType')),
        'translated': crash.get('translated'),
        'capturedAt': captured.isoformat(),
        'reportSha256': sha256(data).hexdigest(),
        'exception': fields(crash.get('exception', {}), ('type', 'signal', 'subtype')),
        'termination': fields(crash.get('termination', {}), ('namespace', 'code', 'indicator', 'byProc', 'byPid')),
        'faultingThread': fault,
        'registerPC': register_pc,
        'triggeredFrames': stack,
    }


def system_events(pids, start, end):
    terms = ' OR '.join(f'eventMessage CONTAINS "{pid}"' for pid in pids)
    predicate = ('process IN {"kernel", "ReportCrash", "runningboardd", "launchd", '
                 '"diagnosticd", "osanalyticshelper", "ReportCrash.Root"} AND (' + terms + ')')
    def argument(value):
        return value.astimezone(timezone.utc).strftime('%Y-%m-%d %H:%M:%S+0000')

    try:
        result = subprocess.run(['/usr/bin/log', 'show', '--style', 'json', '--info',
                                 '--start', argument(start), '--end', argument(end),
                                 '--predicate', predicate], capture_output=True, text=True, timeout=20)
        if result.returncode:
            return {'status': 'command-failed', 'exitCode': result.returncode, 'events': []}
        rows = json.loads(result.stdout)
    except subprocess.TimeoutExpired:
        return {'status': 'timeout', 'events': []}
    except (OSError, ValueError):
        return {'status': 'unavailable', 'events': []}

    events = []
    for row in rows:
        message = row.get('eventMessage', '')
        matched = [pid for pid in pids if re.search(rf'(?<!\d){pid}(?!\d)', message)]
        kinds = re.findall(r'\b(?:corpse|crash(?:ed)?|fatal|terminat\w+|exited|exit status|jetsam)\b', message, re.I)
        reasons = re.findall(r'\b(?:SIG[A-Z0-9]+|EXC_[A-Z_]+|(?:signal|status|code)\s*[:=]?\s*\d+)\b', message)
        if matched and (kinds or reasons):
            events.append({'pids': matched, 'timestamp': row.get('timestamp'), 'subsystem': row.get('subsystem'),
                           'process': Path(row.get('processImagePath') or '').name,
                           'events': sorted(set(kinds)), 'reasonTokens': sorted(set(reasons))})
    return {'status': 'queried', 'events': events[:60], 'matchedEventCount': len(events)}


def collect_exit(trace_file, helper_name, baseline, started, finished, failed, wait_seconds=30):
    trace = [json.loads(line) for line in trace_file.read_text().splitlines()] if trace_file.exists() else []
    root = next((row['rootPid'] for row in trace if row['kind'] == 'trace-start'), None)
    samples = [row for row in trace if row['kind'] == 'processes']
    pids = sorted({item['pid'] for row in samples for item in row['app'] if item['role'] == 'renderer'})
    final = {item['pid']: item['state'] for item in samples[-1]['app']} if samples else {}
    exited = [pid for pid in pids if pid not in final or final[pid].startswith('Z')]
    crash_events = [row['ms'] for row in trace if row.get('method') == 'Inspector.targetCrashed']
    kernel_exits = [row for row in trace if row['kind'] == 'renderer-exit-status'
                    and row['status'] == 'exited' and row['pid'] in pids]
    watched = sorted(set(exited) | {row['pid'] for row in kernel_exits})
    if not watched and crash_events:
        watched = pids
    report = {'rootPid': root, 'rendererPids': pids, 'exitedRendererPids': exited, 'watchedPids': watched,
              'inspectorCrashMs': crash_events, 'kernelExitEvents': kernel_exits,
              'kernelWatchEvents': [row for row in trace if row['kind'] == 'renderer-exit-watch'],
              'driverFailed': failed, 'reports': [],
              'window': {'start': started.isoformat(), 'end': finished.isoformat()},
              'snapshotErrors': baseline[1], 'systemLog': {'status': 'not-queried', 'events': []}}
    if not watched:
        report['status'] = 'no-renderer-exit-observed'
        return report

    checked = set()
    invalid = 0
    end = finished + timedelta(seconds=2)
    deadline = time.monotonic() + wait_seconds
    while True:
        files, errors = report_files()
        for path, identity in files.items():
            if identity == baseline[0].get(path) or (path, identity) in checked:
                continue
            checked.add((path, identity))
            if identity[1] > 10 * 1024 * 1024:
                invalid += 1
                continue
            try:
                evidence = match_report(path.read_bytes(), watched, helper_name, started, end)
            except (OSError, ValueError, AttributeError, TypeError):
                invalid += 1
                continue
            if evidence and all(item['reportSha256'] != evidence['reportSha256'] for item in report['reports']):
                report['reports'].append(evidence)
        if report['reports'] or time.monotonic() >= deadline:
            break
        time.sleep(min(2, max(0, deadline - time.monotonic())))
    report['reportReadErrors'] = errors
    report['unreadableNewCandidates'] = invalid
    report['systemLog'] = system_events(watched, started, end)
    report['status'] = 'matched-report' if report['reports'] else 'no-matching-report'
    return report


def watch_pid(pid):
    # Python's select module does not expose Darwin's NOTE_EXITSTATUS.
    note_exit_status = 0x04000000
    queue = select.kqueue()
    try:
        try:
            queue.control([select.kevent(pid, filter=select.KQ_FILTER_PROC,
                flags=select.KQ_EV_ADD | select.KQ_EV_ONESHOT,
                fflags=select.KQ_NOTE_EXIT | note_exit_status)], 0, 0)
        except OSError as error:
            print(json.dumps({'status': 'unavailable', 'errno': error.errno}), flush=True)
            return
        print(json.dumps({'status': 'armed'}), flush=True)
        events = queue.control(None, 1, None)
        event = events[0]
        result = {'status': 'exited'}
        if event.fflags & note_exit_status:
            result['signal'] = os.WTERMSIG(event.data) if os.WIFSIGNALED(event.data) else None
            result['exitCode'] = os.WEXITSTATUS(event.data) if os.WIFEXITED(event.data) else None
            result['waitStatus'] = event.data
        print(json.dumps(result), flush=True)
    finally:
        queue.close()


if __name__ == '__main__':
    watch_pid(int(sys.argv[1]))
