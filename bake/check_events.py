"""Fail when any clip event in a sidecar lies outside its clip: the runtime refuses such a character (parseCharacter's unknownEvent).
For a hero whose moves are listed in docs/<id>/motion-needs.json (Laxman's), also fail when a move's clip does not name the start of
every phase the kit gives that move, since the clip source maps each phase onto its clip between those events.

    python3 bake/check_events.py assets/chars/*.json"""
import sys, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bad = 0
for path in sys.argv[1:]:
    side = json.load(open(path)); clips = side['clips']
    for name, c in clips.items():
        for ev, t in (c.get('events') or {}).items():
            if not 0 <= t <= c['seconds'] + 1e-4: print(f'{path}: {name}.{ev} at {t} s, the clip is {c["seconds"]} s'); bad += 1
    needs = os.path.join(ROOT, 'docs', side['id'], 'motion-needs.json')
    if not os.path.exists(needs): continue
    for m in json.load(open(needs))[side['id']]['moves']:
        for name in [f"{m['clip']}_{d}" for d in m.get('variants', [])] or [m['clip']]:
            if name not in clips:
                if m['fallback'] != 'procedural' or m['keys']: print(f'{path}: {m["tag"]} has no clip {name}'); bad += 1
                continue
            missing = [p for p in m['phases'] if p not in (clips[name].get('events') or {})]
            if missing: print(f'{path}: {name} names no start for the phases {missing} of {m["tag"]}'); bad += 1
print(f'events outside their clip or phases unnamed: {bad}'); sys.exit(1 if bad else 0)
