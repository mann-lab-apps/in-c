"""Analyze local Crashpad dumps from an isolated Electron x64 comparison."""
from hashlib import file_digest
from pathlib import Path
from shutil import copy2, copyfileobj, copytree
from struct import unpack_from
import json
import re
import subprocess
import time
import zipfile


VERSION = '42.11.18'
ELECTRON = ('electron/electron', f'v{VERSION}', f'electron-v{VERSION}-darwin-x64.zip',
            'bcbb66d317979d39399a380186d5cc3104609f85f7cbc6775358858cba46ea6a')
SYMBOLS = ('electron/electron', f'v{VERSION}', f'electron-v{VERSION}-darwin-x64-symbols.zip',
           '0711ad5b6293a089344fd8de962aef8f70a541664d603980bb3aef96bbb11508')
WALKER = ('rust-minidump/rust-minidump', 'v0.27.0', 'minidump-stackwalk-aarch64-apple-darwin.tar.xz',
          '5fcd4d25a5b0bbdc8faac6f4f81629bc67483c3eb458b86a8304733a7c6a2ca9')
FRAMEWORK = 'Contents/Frameworks/Electron Framework.framework/Electron Framework'


def digest(file):
    with file.open('rb') as stream:
        return file_digest(stream, 'sha256').hexdigest()


def fetch(cache, asset):
    repo, tag, name, expected = asset
    file = cache / name
    if not file.exists():
        subprocess.run(['gh', 'release', 'download', tag, '--repo', repo,
                        '--pattern', name, '--dir', cache], check=True, timeout=600)
    assert digest(file) == expected, name
    return file


def framework_uuid(app):
    text = subprocess.check_output(['/usr/bin/xcrun', 'dwarfdump', '--uuid', app / FRAMEWORK],
                                   text=True, timeout=30)
    build, = re.findall(r'UUID: ([0-9a-fA-F-]+) \(x86_64\)', text)
    return build.replace('-', '').upper()


def prepare_symbols(cache, build, sym_asset=None):
    cache.mkdir(parents=True, exist_ok=True)
    if sym_asset is None:
        sym_asset = fetch(cache, SYMBOLS)
    symbols = cache / 'symbols'
    name = 'Electron Framework'
    rel = Path(name) / (build + '0') / (name + '.sym')
    sym_file = symbols / rel
    if not sym_file.exists():
        with zipfile.ZipFile(sym_asset) as archive:
            member, = [entry for entry in archive.namelist() if entry.endswith(str(rel))]
            sym_file.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(member) as source, sym_file.open('wb') as destination:
                copyfileobj(source, destination)
    with sym_file.open() as stream:
        module_header = stream.readline().strip()
    assert module_header == f'MODULE mac x86_64 {build}0 {name}', module_header

    return symbols, module_header


def prepare(root, work, signed_app, cache):
    cache.mkdir(parents=True, exist_ok=True)
    runtime, sym_asset, walker_asset = (fetch(cache, asset) for asset in (ELECTRON, SYMBOLS, WALKER))
    extracted = cache / 'runtime'
    if not extracted.exists():
        extracted.mkdir()
        subprocess.run(['/usr/bin/ditto', '-x', '-k', runtime, extracted], check=True, timeout=120)
    app = extracted / 'Electron.app'
    build = framework_uuid(app)
    signed_build = framework_uuid(signed_app)
    assert build == signed_build, (build, signed_build)

    symbols, module_header = prepare_symbols(cache, build, sym_asset)

    tools = cache / 'tools'
    if not tools.exists():
        tools.mkdir()
        subprocess.run(['/usr/bin/tar', '-xf', walker_asset, '-C', tools], check=True, timeout=30)
    walker, = tools.rglob('minidump-stackwalk')
    payload = work / 'diagnostic-payload'
    payload.mkdir()
    source = signed_app / 'Contents/Resources/app.asar'
    asar = payload / source.name
    copy2(source, asar)
    assert digest(source) == digest(asar)
    unpacked = source.with_name('app.asar.unpacked')
    if unpacked.is_dir():
        copytree(unpacked, payload / unpacked.name, symlinks=True)
    launcher = work / 'diagnostic-launcher'
    launcher.mkdir()
    (launcher / 'package.json').write_text(json.dumps(
        {'name': 'in-c', 'version': '0.1.0-alpha.47', 'main': 'main.cjs'}))
    bootstrap = Path(__file__).with_name('mac-dump-bootstrap.cjs')
    copy2(bootstrap, launcher / 'main.cjs')
    dumps = work / 'local-dumps'
    dumps.mkdir()
    proof = {'electron': VERSION, 'frameworkX64Uuid': build, 'signedFrameworkX64Uuid': signed_build,
             'asarSha256': digest(asar), 'symbolModule': module_header, 'bootstrapSha256': digest(bootstrap),
             'electronZipSha256': ELECTRON[3], 'symbolZipSha256': SYMBOLS[3], 'stackwalkSha256': WALKER[3],
             'uploadToServer': False}
    (root / 'diagnostic-identity.json').write_text(json.dumps(proof, indent=2) + '\n')
    env = {'STUDIO_QA_DIAGNOSTIC_APP': str(launcher), 'STUDIO_QA_DUMP_ASAR': str(asar),
           'STUDIO_QA_DUMP_PATH': str(dumps)}
    return app / 'Contents/MacOS/Electron', env, (dumps, walker, symbols, build)


def dump_pid(data):
    # The optional MINIDUMP_MISC_INFO stream carries the original process ID.
    if len(data) < 32 or data[:4] != b'MDMP':
        return None
    count, directory = unpack_from('<II', data, 8)
    if directory < 32 or directory + count * 12 > len(data):
        return None
    for index in range(count):
        stream, size, rva = unpack_from('<III', data, directory + index * 12)
        if stream == 15 and size >= 12 and rva + 12 <= len(data):
            _, flags, pid = unpack_from('<III', data, rva)
            return pid if flags & 1 else None
    return None


def stack_evidence(diagnostic, evidence):
    dumps, walker, symbols, build = diagnostic
    deadline = time.monotonic() + (15 if evidence.get('driverFailed') else 0)
    while not (paths := sorted(dumps.rglob('*.dmp'))) and time.monotonic() < deadline:
        time.sleep(1)
    reduced = []
    for path in paths:
        data = path.read_bytes()
        pid = dump_pid(data)
        row = {'dumpSha256': digest(path), 'dumpBytes': len(data), 'pid': pid,
               'rendererPidMatched': pid in evidence.get('rendererPids', []),
               'observedExitSignals': [exit.get('signal') for exit in evidence.get('kernelExitEvents', [])
                                       if exit['pid'] == pid]}
        if row['rendererPidMatched']:
            completed = subprocess.run([walker, '--json', '--symbols-path', symbols, path],
                                       capture_output=True, text=True, timeout=120)
            row['stackwalkExitCode'] = completed.returncode
            if not completed.returncode:
                raw = json.loads(completed.stdout)
                image, = [m for m in raw['modules'] if Path(m['filename']).name == 'Electron Framework']
                row['frameworkDebugId'] = image.get('debug_id')
                row['frameworkSymbolsMatched'] = (image.get('debug_id', '').upper() == build + '0'
                                                   and image.get('loaded_symbols') is True)
                row['crashType'] = raw.get('crash_info', {}).get('type')
                frames = (raw.get('crashing_thread') or {}).get('frames') or []
                row['rip'] = frames[0].get('registers', {}).get('rip') if frames else None
                row['frames'] = [{field: frame.get(field) for field in (
                    'trust', 'offset', 'module', 'module_offset', 'function', 'file', 'line'
                )} for frame in frames[:24]]
        reduced.append(row)
    return reduced
