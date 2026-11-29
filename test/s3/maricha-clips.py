"""Builds public/chars/maricha.{glb,json}: the film's Maricha with the shade's idle, run, attack and hurt clips grafted on.

The shade is the same figure (chars.rakshasa.MARICHA, gilded) on the same rig, so its clips drive Maricha's bones by name;
the shade's sword bone has no twin and its channels are dropped. Rerun after either model changes:
    python3 test/s3/maricha-clips.py
"""
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'assets' / 'chars'
OUT = ROOT / 'public' / 'chars'
GRAFT = ['idle', 'run', 'attack', 'hurt']


def read(path):
    b = path.read_bytes()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', b[o:o + 4])[0]
    return j, bytearray(b[o + 8:o + 8 + bl])


def pad(n):
    return (n + 3) & ~3


def write(path, j, binary):
    while len(binary) % 4:
        binary.append(0)
    j['buffers'][0]['byteLength'] = len(binary)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (pad(len(js)) - len(js))
    total = 12 + 8 + len(js) + 8 + len(binary)
    path.write_bytes(struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binary), 0x004E4942) + bytes(binary))


def main():
    mj, mbin = read(SRC / 'maricha.glb')
    sj, sbin = read(SRC / 'shade.glb')
    fallback = next(i for i, b in enumerate(mj['buffers']) if b.get('extensions', {}).get('EXT_meshopt_compression', {}).get('fallback'))
    names = {n.get('name'): i for i, n in enumerate(mj['nodes'])}
    have = {a['name'] for a in mj['animations']}
    views, accessors = {}, {}

    def view(i):
        if i in views:
            return views[i]
        v = json.loads(json.dumps(sj['bufferViews'][i]))
        ext = v.get('extensions', {}).get('EXT_meshopt_compression')
        if ext is None:
            raise SystemExit(f'shade bufferView {i} is not meshopt-compressed; this script only grafts compressed views')
        while len(mbin) % 4:
            mbin.append(0)
        chunk = sbin[ext['byteOffset']:ext['byteOffset'] + ext['byteLength']]
        ext['byteOffset'] = len(mbin)
        ext['buffer'] = 0
        mbin.extend(chunk)
        fb = mj['buffers'][fallback]
        v['buffer'] = fallback
        v['byteOffset'] = pad(fb['byteLength'])
        fb['byteLength'] = v['byteOffset'] + v['byteLength']
        mj['bufferViews'].append(v)
        views[i] = len(mj['bufferViews']) - 1
        return views[i]

    def accessor(i):
        if i in accessors:
            return accessors[i]
        a = dict(sj['accessors'][i])
        a['bufferView'] = view(a['bufferView'])
        mj['accessors'].append(a)
        accessors[i] = len(mj['accessors']) - 1
        return accessors[i]

    for anim in sj['animations']:
        if anim['name'] not in GRAFT or anim['name'] in have:
            continue
        samplers, channels = [], []
        for ch in anim['channels']:
            node = sj['nodes'][ch['target']['node']].get('name')
            if node not in names:
                continue
            s = anim['samplers'][ch['sampler']]
            samplers.append({**s, 'input': accessor(s['input']), 'output': accessor(s['output'])})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': names[node], 'path': ch['target']['path']}})
        mj['animations'].append({'name': anim['name'], 'samplers': samplers, 'channels': channels})

    OUT.mkdir(parents=True, exist_ok=True)
    write(OUT / 'maricha.glb', mj, mbin)
    car = json.loads((SRC / 'maricha.json').read_text())
    shade = json.loads((SRC / 'shade.json').read_text())
    for name in GRAFT:
        car['clips'].setdefault(name, {**shade['clips'][name], 'note': f"the shade's {name}, grafted by test/s3/maricha-clips.py: " + shade['clips'][name].get('note', '')})
    car['budget']['glbBytes'] = (OUT / 'maricha.glb').stat().st_size
    (OUT / 'maricha.json').write_text(json.dumps(car, indent=1) + '\n')
    print('maricha clips:', [a['name'] for a in mj['animations']], 'bytes', car['budget']['glbBytes'])


if __name__ == '__main__':
    sys.exit(main())
