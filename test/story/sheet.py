# Contact sheet of stills: python3 -I test/story/sheet.py <out.png> <cols> <files...>
import sys
from PIL import Image
out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).resize((422, 195)) for f in files]
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (422 * cols, 195 * rows), 'white')
for i, im in enumerate(ims):
    sheet.paste(im, ((i % cols) * 422, (i // cols) * 195))
sheet.save(out)
