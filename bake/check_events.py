"""Fail when any clip event in a sidecar lies outside its clip: the runtime refuses such a character (parseCharacter's unknownEvent).

    python3 bake/check_events.py assets/chars/*.json"""
import sys, json

bad = 0
for path in sys.argv[1:]:
    for name, c in json.load(open(path))['clips'].items():
        for ev, t in (c.get('events') or {}).items():
            if not 0 <= t <= c['seconds'] + 1e-4: print(f'{path}: {name}.{ev} at {t} s, the clip is {c["seconds"]} s'); bad += 1
print(f'events outside their clip: {bad}'); sys.exit(1 if bad else 0)
