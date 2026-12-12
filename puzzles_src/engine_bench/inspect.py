"""Create contact sheets from every full frame for side-by-side visual review."""
import sys
from pathlib import Path
from PIL import Image
from cad_engine.falsifier import VIEWS

for arg in sys.argv[1:]:
    folder = Path('qa/engine_bench/round'+arg)
    for prefix in ('cycles/', 'webgl/mobile_', 'webgl/fold_', 'overlay_'):
        views = ['front', 'side', 'hero'] if prefix == 'overlay_' else VIEWS
        files = [folder/(prefix+n+'.png') for n in views]
        if not all(f.exists() for f in files):
            continue
        w = 400
        h = 400
        sheet = Image.new('RGB', (w*min(4,len(views)), h*((len(views)+3)//4)))
        for i, f in enumerate(files):
            im = Image.open(f)
            if 'webgl' in prefix:
                im = im.crop((0, 0, im.width, round(im.height*.52)))
            im.thumbnail((w,h))
            sheet.paste(im, (i%4*w+(w-im.width)//2, i//4*h+(h-im.height)//2))
        sheet.save(folder/(prefix.replace('/', '')+'review.jpg'), quality=94)

