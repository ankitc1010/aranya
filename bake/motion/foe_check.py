"""The checks on a baked soldier: `python3 bake/motion/foe_check.py rk_brute` prints each attack clip's seconds, event times and
planted slide, and fails if one of his five archive clips differs from the committed sidecar (git HEAD) or validate.mjs or check_events.py fails."""
import json, subprocess, sys, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARCHIVE = ('idle', 'run', 'attack', 'hurt', 'fall')
cid = sys.argv[1]; now = json.load(open(f'{ROOT}/assets/chars/{cid}.json'))['clips']
old = json.loads(subprocess.check_output(['git', '-C', ROOT, 'show', f'HEAD:assets/chars/{cid}.json']))['clips']
bad = [k for k in ARCHIVE if now[k] != old[k]]
for k, c in now.items():
    if k in ARCHIVE: continue
    e = c['events']; T = c['seconds']
    print(f"{k:12s} {T:5.2f}s windup {e['windup']:.2f} active {e['active']:.2f} recover {e['recover']:.2f} hit {e['hit']:.2f}  slide {c['maxPlantedSlideCm']} cm")
print('archive clips unchanged' if not bad else f'ARCHIVE CLIPS CHANGED: {bad}')
v = subprocess.run(['node', f'{ROOT}/bake/validate.mjs', f'{ROOT}/assets/chars/{cid}.glb'], capture_output=True, text=True); print(*[l for l in (v.stdout + v.stderr).splitlines() if 'rror' in l] or ['validate: no output'])
e = subprocess.run(['python3', f'{ROOT}/bake/check_events.py', f'{ROOT}/assets/chars/{cid}.json'], capture_output=True, text=True); print(e.stdout.strip(), e.stderr.strip())
sys.exit(bool(bad) or v.returncode or e.returncode)
