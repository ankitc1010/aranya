"""Stack the key-pose sheets of one soldier into one picture to look at: `python3 bake/motion/sheets_join.py rk_sword slash stab ...` writes bake/out/motion/join_<id>.png"""
import sys, os
from PIL import Image
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'out', 'motion'); cid, names = sys.argv[1], sys.argv[2:]
ims = [Image.open(f'{d}/sheet_{cid}_{n}.png').convert('RGB') for n in names]; W = max(i.width for i in ims)
o = Image.new('RGB', (W, sum(i.height for i in ims)), (240, 232, 220)); y = 0
for i in ims: o.paste(i, (0, y)); y += i.height
o = o.resize((min(W, 2000), round(o.height * min(W, 2000) / W))); o.save(f'{d}/join_{cid}.png'); print(o.size)
