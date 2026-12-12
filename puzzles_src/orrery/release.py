"""Regenerate the final cartridge from the project root."""
import json
import re
import io
import numpy as np
from PIL import Image
from pathlib import Path
from cad_engine.compiler import compile_puzzle
from .build import build
from .align import align

qa=Path('qa/orrery/round3')
laser=Path('output/laser_sheets/orrery.svg')
atlas=Path('public/puzzles/orrery/contact.png')

def mark(bp):
    raw=laser.read_text()
    if 'engrave-' in raw:return
    etches=[]
    for i,p in enumerate(bp['parts']):
        if not p['engrave']:continue
        # Nest keeps sheetRot=0 for every part here. Recover translation from the first cut.
        d=re.search(f'id="cut-{i}" d="M([^L]+)',raw)[1]
        sheet=np.array(list(map(float,d.split(','))))
        offset=sheet-np.array(p['loops'][0][0])*[1,-1]
        for j,line in enumerate(p['engrave']):
            points=' '.join(f'{x:.4f},{y:.4f}' for x,y in offset+np.array(line)*[1,-1])
            etches.append(f'<polyline id="engrave-{i}-{j}" points="{points}" stroke="#0040dc"/>')
    laser.write_text(raw.replace('</svg>','\n'.join(etches)+'\n</svg>'))

def pack():
    im=Image.open(atlas).convert('RGB')
    # Reserve full emission, partial amber bounce, cut edge, shadow and unburned face.
    palette=Image.new("P",(1,1))
    palette.putpalette([0,0,0, 255,255,0, 200,255,0, 130,255,0, 62,255,0,
        240,130,0, 145,130,0, 63,130,0, 235,0,0, 100,0,0,
        63,255,255, 240,255,255, 140,135,255, 232,255,86, 92,255,86, 148,132,90])
    data=io.BytesIO()
    im.quantize(palette=palette,dither=Image.Dither.NONE).save(data,format="PNG",bits=4,optimize=True)
    print("atlas bytes",len(data.getvalue()))
    assert len(data.getvalue())<200000
    atlas.write_bytes(data.getvalue())
if __name__=='__main__':
    bp=compile_puzzle(build(),notch=True,pitch=.76,qa_dir=qa)
    mark(bp)
    align(3)
    pack()

