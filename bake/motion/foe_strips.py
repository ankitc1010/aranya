"""One small JPEG of a soldier's attack strips: `python3 bake/motion/foe_strips.py rk_brute` runs bake/strip.py (side, 8 frames) on each
attack clip under the GPU lock and stacks them into docs/motion/<id>_attacks.jpg (under 250 KB)."""
import json, os, subprocess, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PY = os.path.expanduser('~/Projects/Movies/ramayana/.mm/env/bin/python'); LOCK = os.path.expanduser('~/Projects/Games/.gpu.lock')
cid = sys.argv[1]; clips = [k for k in json.load(open(f'{ROOT}/assets/chars/{cid}.json'))['clips'] if k not in ('idle', 'run', 'attack', 'hurt', 'fall')]
env = {k: v for k, v in os.environ.items() if k != '__EGL_VENDOR_LIBRARY_DIRS'}
for c in clips: subprocess.run(['flock', LOCK, PY, f'{ROOT}/bake/strip.py', cid, c, 'side', '8'], cwd=ROOT, env=env, check=True, capture_output=True)
ims = [Image.open(f'{ROOT}/bake/out/proof/{cid}_{c}_side_strip.png').convert('RGB') for c in clips]
W = 1500; ims = [i.resize((W, round(i.height * W / i.width)), Image.LANCZOS) for i in ims]
out = Image.new('RGB', (W, sum(i.height for i in ims))); y = 0
for i in ims: out.paste(i, (0, y)); y += i.height
for q in range(80, 30, -5):
    out.save(f'{ROOT}/docs/motion/{cid}_attacks.jpg', quality=q, optimize=True)
    if os.path.getsize(f'{ROOT}/docs/motion/{cid}_attacks.jpg') < 250_000: break
print(f'docs/motion/{cid}_attacks.jpg', out.size, os.path.getsize(f'{ROOT}/docs/motion/{cid}_attacks.jpg'), 'bytes, quality', q)
