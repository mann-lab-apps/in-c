from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import file_digest, sha256
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from threading import Event
from zipfile import ZipFile
import argparse
import json
import os
import platform
import plistlib
import re
from shutil import copytree
import stat
import subprocess
import time
import unicodedata

from mac_dump import prepare as prepare_diagnostic, stack_evidence
from mac_live_debug import observe as observe_lldb, prepare as prepare_lldb, symbolize as symbolize_lldb
from mac_live_debug import prepare_copy as prepare_resigned_copy
from mac_live_debug import read_entitlements
from mac_renderer_exit import collect_exit, report_files
from mac_smoke import run_smoke

parser = argparse.ArgumentParser()
parser.add_argument('root', type=Path)
parser.add_argument('tag', choices=['v0.1.0-alpha.47'])
modes = parser.add_mutually_exclusive_group()
modes.add_argument('--rosetta', action='store_true')
modes.add_argument('--startup-only', choices=['arm64', 'arm64-delay', 'rosetta', 'rosetta-delay'])
options = parser.parse_args()
root = options.root.resolve()
release = json.loads((root / 'release.json').read_text())
tag = options.tag
startup_probe = options.startup_only
check_rosetta = options.rosetta or startup_probe in ('rosetta', 'rosetta-delay')
version = tag.removeprefix('v')
prefix = f'Ddirori-Studio-{version}-'
repository = 'https://github.com/mann-lab-apps/in-c'
download_root = f'{repository}/releases/download/{tag}'
mac_dmg = prefix + 'mac-universal.dmg'
mac_zip = prefix + 'mac-universal.zip'
windows = [prefix + 'windows-x64-setup.exe', prefix + 'windows-x64-portable.exe']
linux = prefix + 'linux-x86_64.AppImage'
assets = {asset['name']: asset for asset in release['assets']}
expected = {mac_dmg, mac_zip, *windows, linux, 'SHA256SUMS.txt'}
assert release['tagName'] == tag and release['isPrerelease'] and not release['isDraft']
assert release['url'] == f'{repository}/releases/tag/{tag}'
assert len(release['assets']) == len(expected) and set(assets) == expected
for name, asset in assets.items():
    assert asset['url'] == f'{download_root}/{name}', asset['url']
    assert asset['size'] > 0
    assert re.fullmatch(r'sha256:[0-9a-f]{64}', asset['digest']), name

curl = ['curl', '-fLsS', '--proto', '=https', '--proto-redir', '=https',
        '--connect-timeout', '15', '--max-time', '300']
checksums = root / 'SHA256SUMS.txt'
subprocess.run([*curl, '--retry', '3', '-o', str(checksums), assets[checksums.name]['url']], check=True)
assert checksums.read_bytes() == Path(__file__).with_name('alpha47-SHA256SUMS.txt').read_bytes()
expected_digests = {}
for line in checksums.read_text().splitlines():
    digest, name = line.split(maxsplit=1)
    assert name not in expected_digests and re.fullmatch('[a-f0-9]{64}', digest), line
    expected_digests[name] = digest
assert set(expected_digests) == expected - {checksums.name}

def disk_hash(path):
    with path.open('rb') as stream:
        return file_digest(stream, 'sha256').hexdigest()

def verify_receipt(name, size, digest):
    asset = assets[name]
    assert size == asset['size'], (name, size, asset['size'])
    assert 'sha256:' + digest == asset['digest'], name
    if name != checksums.name:
        assert digest == expected_digests[name], name
    return {'name': name, 'url': asset['url'], 'id': asset['id'], 'bytes': size, 'sha256': digest}

def receive(name, path=None):
    received = root / name
    if received.is_file():
        receipt = verify_receipt(name, received.stat().st_size, disk_hash(received))
        with received.open('rb') as stream:
            header = stream.read(64 * 1024)
        print(f'PASS {name} {receipt["bytes"]} bytes {receipt["sha256"]}', flush=True)
        return receipt, header
    for attempt in range(3):
        digest = sha256()
        size = 0
        header = bytearray()
        completed = False
        with subprocess.Popen([*curl, assets[name]['url']], stdout=subprocess.PIPE) as client:
            output = path.open('wb') if path else None
            try:
                for chunk in iter(lambda: client.stdout.read(1024 * 1024), b''):
                    size += len(chunk)
                    digest.update(chunk)
                    if len(header) < 64 * 1024:
                        header.extend(chunk[:64 * 1024 - len(header)])
                    if output:
                        output.write(chunk)
                completed = client.wait() == 0
            except BaseException:
                client.terminate()
                raise
            finally:
                if output:
                    output.close()
        if completed:
            receipt = verify_receipt(name, size, digest.hexdigest())
            print(f'PASS {name} {size} bytes {digest.hexdigest()}', flush=True)
            return receipt, bytes(header)
        if attempt < 2:
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f'Failed to download full asset {name}')

def run(name, command, *, timeout=120, env=None):
    result = subprocess.run(command, text=True, capture_output=True, timeout=timeout, env=env)
    log = root / f'{name}.log'
    log.write_text(result.stdout + result.stderr)
    if result.returncode:
        raise RuntimeError(f'{name} exited {result.returncode}, see {log}')
    return result.stdout + result.stderr

def hash_link(target):
    return 'link:' + target

def normalized(path):
    return unicodedata.normalize('NFC', str(path))

def mounted_hashes(app):
    hashes = {}
    for current, dirnames, filenames in os.walk(app, followlinks=False):
        parent = Path(current)
        for basename in dirnames + filenames:
            member = parent / basename
            relative = normalized(member.relative_to(app))
            if member.is_symlink():
                hashes[relative] = hash_link(os.readlink(member))
            elif member.is_file():
                hashes[relative] = disk_hash(member)
    return hashes

def zip_hashes(archive):
    hashes = {}
    with ZipFile(archive, metadata_encoding="utf-8") as zipped:
        for entry in zipped.infolist():
            member = PurePosixPath(entry.filename)
            if not member.parts or normalized(member.parts[0]) != '띠로리 Studio.app' or entry.is_dir():
                continue
            relative = normalized(PurePosixPath(*member.parts[1:]))
            assert relative not in hashes, relative
            with zipped.open(entry) as stream:
                if stat.S_ISLNK(entry.external_attr >> 16):
                    hashes[relative] = hash_link(stream.read().decode('utf-8'))
                else:
                    hashes[relative] = file_digest(stream, 'sha256').hexdigest()
    return hashes

def verify_mac(mount):
    app, = tuple(mount.glob('*.app'))
    assert normalized(app.name) == '띠로리 Studio.app'
    info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
    assert info['CFBundleDisplayName'] == '띠로리 Studio'
    assert info['CFBundleShortVersionString'] == version
    assert info['CFBundleIdentifier'] == 'com.mannlab.inc'
    executable = app / 'Contents/MacOS' / info['CFBundleExecutable']
    architecture = run('mac-architectures', ['lipo', '-archs', executable]).split()
    assert set(architecture) == {'arm64', 'x86_64'}
    run('mac-codesign', ['codesign', '--verify', '--deep', '--strict', '--verbose=2', app])
    identity = run('mac-identity', ['codesign', '-dv', '--verbose=4', app])
    assert 'Authority=Developer ID Application:' in identity
    run('mac-stapler', ['xcrun', 'stapler', 'validate', app])
    gatekeeper = run('mac-gatekeeper', ['spctl', '--assess', '--verbose=2', '--type', 'execute', app])
    assert 'Notarized Developer ID' in gatekeeper
    mode = 'rosetta' if check_rosetta else 'arm64' if startup_probe else 'intel'
    host_cpu = platform.machine()
    assert host_cpu == ('arm64' if check_rosetta or startup_probe else 'x86_64')
    run('host-macos', ['/usr/bin/sw_vers'])
    launch = ['/usr/bin/arch', '-x86_64'] if check_rosetta else []
    if check_rosetta:
        assert run('rosetta-host', [*launch, '/usr/sbin/sysctl', '-in', 'sysctl.proc_translated'],
                   timeout=15).strip() == '1'

    copied = mount.parent / 'installed' / app.name
    copied.parent.mkdir()
    run('mac-ditto', ['/usr/bin/ditto', app, copied], timeout=60)
    run('mac-installed-codesign', ['codesign', '--verify', '--deep', '--strict', copied])
    copied_executable = copied / executable.relative_to(app)
    asar = Path('Contents/Resources/app.asar')
    asar_digest = disk_hash(app / asar)
    assert disk_hash(copied / asar) == asar_digest
    executable_digest = disk_hash(executable)
    assert disk_hash(copied_executable) == executable_digest
    identity = {
        'name': info['CFBundleDisplayName'], 'version': version, 'appId': info['CFBundleIdentifier'],
        'architectures': architecture, 'signing': 'Developer ID', 'notarization': 'stapler validate passed',
        'gatekeeper': gatekeeper.strip(), 'appAsarSha256': asar_digest, 'executableSha256': executable_digest,
    }

    startup_work = mount.parent / f'startup-{mode}'
    env = {**os.environ, 'STUDIO_QA_APP_VERSION': version, 'STUDIO_QA_FORCE_ROSETTA': '1' if check_rosetta else '0',
           'TMPDIR': str(mount.parent) + '/'}
    diagnostic = None
    live_debug = None
    cdp_pair_mode = env.get('STUDIO_QA_LLDB_CDP_PAIR')
    architecture_crossover = env.get('STUDIO_QA_ARCHITECTURE_CROSSOVER') == '1'
    signing_comparison = env.get('STUDIO_QA_SIGNING_COMPARISON')
    offline_trial = env.get('STUDIO_QA_OFFLINE_TRIAL')
    recent_transition = env.get('STUDIO_QA_RECENT_IMAGE_TRANSITION') == '1'
    if recent_transition:
        assert offline_trial == 'cold' and env.get('STUDIO_QA_IMAGE_CAPTURE_MODE') == 'hold-decode-confirmation'
    image_capture_mode = env.get('STUDIO_QA_IMAGE_CAPTURE_MODE')
    if image_capture_mode:
        assert (offline_trial == 'reload' or recent_transition)
        assert image_capture_mode in ('parallel', 'hold-decode-confirmation')
    cdp_offline_mode = env.get('STUDIO_QA_CDP_OFFLINE_MODE')
    if cdp_offline_mode:
        assert offline_trial == 'reload' and cdp_offline_mode in ('enabled', 'disabled')
    reload_cache_mode = env.get('STUDIO_QA_RELOAD_CACHE_MODE')
    if reload_cache_mode:
        assert offline_trial == 'reload' and reload_cache_mode in ('bypass', 'normal')
    save_observation = env.get('STUDIO_QA_NATIVE_SAVE_OBSERVATION')
    if save_observation:
        assert offline_trial == 'cold' and save_observation in ('normal', 'hold-first-reply')
    if offline_trial:
        assert offline_trial in ('cold', 'reload') and signing_comparison == 'published'
        assert startup_probe == 'rosetta' and cdp_pair_mode == 'control'
    if architecture_crossover or signing_comparison:
        assert startup_probe in ('arm64', 'rosetta') and cdp_pair_mode == 'control'
        assert env.get('STUDIO_QA_LIVE_DEBUG') != '1' and env.get('STUDIO_QA_LOCAL_DUMPS') != '1'
        if signing_comparison:
            assert startup_probe == 'rosetta' and not architecture_crossover
            assert signing_comparison in ('published', 'ad-hoc', 'ad-hoc-original-entitlements')
    elif cdp_pair_mode:
        assert cdp_pair_mode in ('control', 'after-page-enable')
        assert startup_probe == 'rosetta' and env.get('STUDIO_QA_LIVE_DEBUG') == '1'
    if startup_probe == 'rosetta' and env.get('STUDIO_QA_LIVE_DEBUG') == '1':
        live_debug = prepare_lldb(root, mount.parent, copied, Path(env['STUDIO_QA_DIAGNOSTIC_ASSETS']))
        if cdp_pair_mode != 'control':
            env['STUDIO_QA_DEBUG_READY'] = str(mount.parent / 'lldb-ready')
    if startup_probe == 'rosetta' and env.get('STUDIO_QA_LOCAL_DUMPS') == '1':
        copied_executable, additions, diagnostic = prepare_diagnostic(
            root, mount.parent, copied, Path(env['STUDIO_QA_DIAGNOSTIC_ASSETS']))
        env.update(additions)
    # Asset download authentication belongs to the QA wrapper, not the app under test.
    env.pop('GH_TOKEN', None)
    env.pop('GITHUB_TOKEN', None)
    command = ['node', Path(__file__).with_name('drive.cjs'), 'startup',
               copied_executable, startup_work, asar_digest]
    if startup_probe:
        framework = copied / 'Contents/Frameworks/Electron Framework.framework/Electron Framework'
        run('mac-electron-framework-uuid', ['/usr/bin/xcrun', 'dwarfdump', '--uuid', framework], timeout=30)
        if architecture_crossover or signing_comparison:
            renderer, = copied.rglob('*Helper (Renderer).app')
            renderer_info = plistlib.loads((renderer / 'Contents/Info.plist').read_bytes())
            renderer_binary = renderer / 'Contents/MacOS' / renderer_info['CFBundleExecutable']
            for name, file in (('frameworkSha256', framework), ('rendererExecutableSha256', renderer_binary)):
                identity[name] = disk_hash(file)
                assert identity[name] == disk_hash(app / file.relative_to(copied))
            if signing_comparison:
                renderer_debug = signing_comparison == 'ad-hoc'
                if signing_comparison != 'published':
                    prepare_resigned_copy(copied, mount.parent, renderer_debug=renderer_debug)
                run('mac-runtime-codesign', ['codesign', '--verify', '--deep', '--strict', '--verbose=2', copied])
                expected_signature = ('Authority=Developer ID Application:' if signing_comparison == 'published'
                                      else 'Signature=adhoc')
                for name, bundle in (('app', copied), ('renderer', renderer)):
                    signature = run(f'mac-runtime-{name}-identity',
                                    ['codesign', '-dv', '--architecture', 'x86_64', '--verbose=4', bundle])
                    assert expected_signature in signature
                    original = read_entitlements(app / bundle.relative_to(copied), 'x86_64')
                    runtime = read_entitlements(bundle, 'x86_64')
                    expected = dict(original)
                    if name == 'renderer' and renderer_debug:
                        expected['com.apple.security.get-task-allow'] = True
                    for state, entitlements in (('original', original), ('runtime', runtime)):
                        (root / f'mac-{state}-{name}-entitlements.plist').write_bytes(plistlib.dumps(entitlements))
                    assert runtime == expected, f'x86_64 {name} entitlements differ from the expected signing mode'
                assert disk_hash(copied / asar) == asar_digest
                assert disk_hash(framework) == identity['frameworkSha256']
                identity['runtimeSigningMode'] = signing_comparison
                identity['runtimeExecutableSha256'] = disk_hash(copied_executable)
                identity['runtimeRendererSha256'] = disk_hash(renderer_binary)
        arch_probe = mount.parent / 'process-architecture'
        run('mac-arch-probe-build', ['/usr/bin/xcrun', 'cc', '-Wall', '-Wextra', '-Werror',
            Path(__file__).with_name('process-architecture.c'), '-o', arch_probe], timeout=60)
        env['STUDIO_QA_ARCH_PROBE'] = str(arch_probe)
        env['STUDIO_QA_HOLD_CAPTURE_REPLY'] = '1' if startup_probe.endswith('-delay') else '0'
        (root / 'startup-package.json').write_text(json.dumps(identity, ensure_ascii=False, indent=2) + '\n')
    capture_exit = (startup_probe == 'rosetta' or architecture_crossover) and env.get('STUDIO_QA_COLLECT_EXIT') == '1'
    if capture_exit:
        baseline = report_files()
        trial_started = datetime.now(timezone.utc)
    driver = None
    debug_pool = ThreadPoolExecutor(max_workers=1) if live_debug and cdp_pair_mode != 'control' else None
    if debug_pool:
        debug_stop = Event()
        debug_future = debug_pool.submit(observe_lldb, startup_work / 'results/startup-reload.jsonl',
                                         Path(env['STUDIO_QA_DEBUG_READY']), root, debug_stop,
                                         env.get('STUDIO_QA_LLDB_DIRECT') == '1',
                                         env.get('STUDIO_QA_LLDB_STARTUP_GATE') == '1',
                                         cdp_pair_mode == 'after-page-enable')
    try:
        if startup_probe:
            with (root / 'mac-startup.log').open('w') as log:
                driver = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT,
                                        timeout=360 if live_debug and env.get('STUDIO_QA_LLDB_DIRECT') == '1'
                                        else 300 if live_debug else 240, env=env)
            (root / 'startup-driver.json').write_text(json.dumps({
                'scenario': startup_probe, 'exitCode': driver.returncode, 'hostArchitecture': host_cpu,
            }, indent=2) + '\n')
            driver.check_returncode()
        else:
            run('mac-startup', command, timeout=240, env=env)
    finally:
        if (startup_work / 'results').exists():
            copytree(startup_work / 'results', root / 'startup')
        if debug_pool:
            debug_stop.set()
            try:
                debug_future.result()
                result_file = root / 'renderer-lldb.json'
                if result_file.is_file():
                    result = symbolize_lldb(json.loads(result_file.read_text()), *live_debug)
                    result_file.write_text(json.dumps(result, indent=2) + '\n')
            except Exception as error:
                (root / 'renderer-lldb-error.json').write_text(json.dumps(
                    {'type': type(error).__name__, 'error': str(error)}, indent=2) + '\n')
            finally:
                debug_pool.shutdown()
        if capture_exit:
            try:
                exit_evidence = collect_exit(root / 'startup/startup-reload.jsonl',
                    ('Electron' if diagnostic else info['CFBundleExecutable']) + ' Helper (Renderer)', baseline,
                    trial_started, datetime.now(timezone.utc), driver is None or driver.returncode != 0)
            except Exception as error:
                exit_evidence = {'status': 'collector-error', 'errorType': type(error).__name__}
            (root / 'mac-renderer-exit.json').write_text(json.dumps(exit_evidence, indent=2) + '\n')
            if diagnostic:
                try:
                    dump_records = {'dumps': stack_evidence(diagnostic, exit_evidence)}
                except Exception as error:
                    dump_records = {'errorType': type(error).__name__, 'error': str(error)}
                (root / 'mac-renderer-dumps.json').write_text(json.dumps(dump_records, indent=2) + '\n')
    startup = json.loads((root / 'startup/startup.json').read_text())
    assert startup['details']['startScreen'] and startup['details']['userDataIsolated']
    assert startup['exit'] == {'code': 0, 'signal': None} and startup['forceRosetta'] == check_rosetta
    assert startup['arch'] == ('arm64' if host_cpu == 'arm64' else 'x64')
    assert startup['appAsarSha256'] == asar_digest
    if offline_trial:
        assert startup['details']['offlineTrial'] == offline_trial and startup['details']['nativeOpened']
        artifact = 'startup-opened.png' if recent_transition else 'startup-edited.png'
        assert (root / 'startup' / artifact).stat().st_size > 1024
    if save_observation:
        save_evidence = json.loads((root / 'startup/native-save-observation.json').read_text())
        assert save_evidence['mode'] == save_observation and save_evidence['disk']['ok'] and save_evidence['ui']['ok']
    image = startup['offlineStartScreen']
    assert image['alt'] and image['width'] == image['height'] == 150
    assert (root / 'startup/startup-start-screen.png').stat().st_size > 1024
    print('PASS macOS startup ' + json.dumps({
        'mode': mode, 'hostCpu': host_cpu, 'asar': asar_digest, 'startScreenMs': startup['startScreenMs'],
        'rendererTargetMs': startup['rendererTargetMs'], 'offlineImage': image
    }, ensure_ascii=False), flush=True)

    if startup_probe:
        return identity, {}

    profile = mount.parent / 'smoke-profile'
    temporary = mount.parent / 'smoke-temp'
    profile.mkdir()
    temporary.mkdir()
    env.pop('ELECTRON_RUN_AS_NODE', None)
    env.pop('ELECTRON_RENDERER_URL', None)
    env['DDIRORI_PIANO_QA_DATA'] = str(profile)
    env['TMPDIR'] = str(temporary) + '/'
    command = [*launch, copied_executable, '--smoke-test', '--piano-audit', '--mute-audio']
    probe = run_smoke(root, f'mac-smoke-{mode}', command, env, timeout=300 if check_rosetta else 120)
    assert not probe['timedOut'] and probe['exitCode'] == 0 and probe['smoke'], probe
    for check in ('hasNativeProjectRoundTrip', 'hasNativeRecoveryRoundTrip', 'hasNativeBackupUiRecovery',
                  'hasMusicXmlFileWrite', 'hasMxlRoundTrip', 'hasPdfFileWrite', 'hasPartViewPdfFileWrite'):
        assert probe['smoke'][check] is True, check
    print('PASS macOS file round trips ' + json.dumps({
        'mode': mode, 'lastStage': probe['lastStage'], 'elapsedSeconds': probe['elapsedSeconds'],
        'asar': asar_digest, 'launchCpu': 'x86_64'
    }), flush=True)
    arm_profile = mount.parent / 'arm64-smoke-profile'
    arm_temp = mount.parent / 'arm64-smoke-temp'
    arm_profile.mkdir()
    arm_temp.mkdir()
    arm_env = {**env, 'DDIRORI_PIANO_QA_DATA': str(arm_profile), 'TMPDIR': str(arm_temp) + '/'}
    arm_smoke = run_smoke(root, 'mac-smoke-arm64',
                          [copied_executable, '--smoke-test', '--piano-audit', '--mute-audio'],
                          arm_env, timeout=120)
    assert not arm_smoke['timedOut'] and arm_smoke['exitCode'] == 0 and arm_smoke['smoke'], arm_smoke
    for check in ('hasNativeProjectRoundTrip', 'hasNativeRecoveryRoundTrip', 'hasNativeBackupUiRecovery',
                  'hasMusicXmlFileWrite', 'hasMxlRoundTrip', 'hasPdfFileWrite', 'hasPartViewPdfFileWrite'):
        assert arm_smoke['smoke'][check] is True, check
    smokes = {mode: probe['smoke'], 'arm64': arm_smoke['smoke']}
    hashes = mounted_hashes(app)
    return {
        'name': info['CFBundleDisplayName'], 'version': version, 'appId': info['CFBundleIdentifier'],
        'architectures': architecture, 'signing': 'Developer ID', 'notarization': 'stapler validate passed',
        'gatekeeper': gatekeeper.strip(), 'bundleEntries': len(hashes),
        'appAsarSha256': hashes['Contents/Resources/app.asar'],
        'executableSha256': hashes[normalized(executable.relative_to(app))],
        'smoke': smokes,
    }, hashes

receipts = [verify_receipt(checksums.name, checksums.stat().st_size, disk_hash(checksums))]
with TemporaryDirectory(prefix='studio-alpha47-published-', dir=root) as directory:
    work = Path(directory)
    artifact = (root / mac_dmg) if (root / mac_dmg).is_file() else (work / mac_dmg)
    receipt, _ = receive(mac_dmg, artifact)
    receipts.append(receipt)
    if startup_probe:
        (root / 'startup-assets.json').write_text(json.dumps(receipts, indent=2) + '\n')
    mount = work / 'mount'
    mount.mkdir()
    run('mac-dmg-attach', ['hdiutil', 'attach', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount, artifact])
    try:
        mac, dmg_hashes = verify_mac(mount)
    finally:
        run('mac-dmg-detach', ['hdiutil', 'detach', mount], timeout=60)
    if artifact.parent == work:
        artifact.unlink()
    if not startup_probe:
        (root / 'mac-dmg-bundle-hashes.json').write_text(json.dumps(dmg_hashes, ensure_ascii=False, indent=2) + '\n')
        artifact = (root / mac_zip) if (root / mac_zip).is_file() else (work / mac_zip)
        receipt, _ = receive(mac_zip, artifact)
        receipts.append(receipt)
        zip_entries = zip_hashes(artifact)
        zip_only = sorted(zip_entries.keys() - dmg_hashes.keys())
        dmg_only = sorted(dmg_hashes.keys() - zip_entries.keys())
        changed = sorted(name for name in zip_entries.keys() & dmg_hashes.keys() if zip_entries[name] != dmg_hashes[name])
        differences = {'zipOnly': zip_only, 'dmgOnly': dmg_only, 'different': changed}
        (root / 'mac-bundle-comparison.json').write_text(json.dumps(differences, ensure_ascii=False, indent=2) + '\n')
        assert zip_entries == dmg_hashes, differences

report = {
    'tag': tag, 'releaseUrl': release['url'], 'publishedAt': release['publishedAt'],
    'checkedAt': datetime.now(timezone.utc).isoformat(), 'verifiedMacAssets': receipts,
    'macDmg': mac,
}
if not startup_probe:
    report['macZip'] = {'identicalVerifiedBundleEntries': mac['bundleEntries']}
(root / 'download-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print('PASS published macOS checksum, signed bundle and launch' +
      ('' if startup_probe else ', and ZIP bundle equality'), flush=True)
