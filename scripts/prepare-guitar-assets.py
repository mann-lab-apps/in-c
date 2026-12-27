"""Build the Studio nylon-string samples from the FreePats CC0 bank.

Source https://freepats.zenvoid.org/Guitar/acoustic-guitar.html
2019-06-18 Spanish classical guitar by Roberto for FreePats, recorded in 2008.
https://creativecommons.org/publicdomain/zero/1.0/
"""
import hashlib
import io
import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parents[1]
BANK = 'SpanishClassicalGuitar-SFZ+FLAC-20190618'
URL = f'https://freepats.zenvoid.org/Guitar/SpanishClassicalGuitar/{BANK}.7z'
DIGEST = '903916921a21662d2237ade7f0e98e55de93cb7b86da219e4e10f4ad385b8f5e'


def prepare(archive: Path):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != DIGEST:
        raise ValueError('FreePats 원본 체크섬이 다릅니다.')
    out = ROOT / 'src/renderer/public/guitar'
    out.mkdir(parents=True, exist_ok=True)
    tar = shutil.which('bsdtar')
    seven = shutil.which('7z') or shutil.which('7zz')
    notes = []
    for midi in json.loads((ROOT / 'src/renderer/src/playback/guitar-roots.json').read_text()):
        key = 'C C# D D# E F F# G G# A A# B'.split()[midi % 12]
        source = f'{BANK}/samples/{key}{midi // 12 - 1}.flac'
        extract = ([seven, 'x', '-so', str(archive), source] if seven and not tar
                   else [tar or 'tar', '-xOf', str(archive), source])
        raw = subprocess.check_output(extract)
        y, rate = sf.read(io.BytesIO(raw))
        if rate != 44100 or y.ndim != 1 or not np.isfinite(y).all():
            raise ValueError(source)
        # Keep the recorded attack, relative levels and decay. Leave headroom
        # for interpolation and the Vorbis decoder without normalizing notes.
        path = out / f'{midi}.ogg'
        sf.write(path, resample_poly(y, 320, 441) * 0.86, 32000, subtype='VORBIS')
        decoded, rate = sf.read(path)
        peak = float(np.max(np.abs(decoded)))
        if not 0.1 < peak < 1 or rate != 32000 or len(decoded) < rate // 2:
            raise ValueError(f'{path.name} peak {peak}')
        notes.append(dict(midi=midi, source=source, sourceSha256=hashlib.sha256(raw).hexdigest(),
                          file=path.name, bytes=path.stat().st_size, peak=peak,
                          sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    manifest = dict(sourceUrl=URL, sourceSha256=DIGEST, license='CC0-1.0',
                    attribution='Spanish classical guitar, Roberto / FreePats, 2019-06-18', notes=notes)
    (out / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(len(notes), 'samples,', sum(n['bytes'] for n in notes), 'bytes')


if __name__ == '__main__':
    prepare(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'external-references/guitar' / f'{BANK}.7z')
