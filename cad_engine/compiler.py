"""Compile a v1 dictionary. CLI: python -m cad_engine.compiler engine_bench [--round 2]."""
import argparse
if __name__ == '__main__' and not __package__:
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = 'cad_engine'
from copy import deepcopy
from importlib import import_module
import json
from math import ceil, sqrt
from pathlib import Path
import re
import numpy as np
from shapely import Polygon
from shapely.affinity import rotate, translate, scale
from .baker import bake
from .notch import machine
from .primitives import rings


def clean(v):
    if isinstance(v, np.ndarray):
        return clean(v.tolist())
    if isinstance(v, (np.floating, float)):
        f = round(float(v), 8)
        return int(f) if f.is_integer() else f
    if isinstance(v, np.integer):
        return int(v)
    if isinstance(v, dict):
        return {k: clean(x) for k, x in v.items()}
    if isinstance(v, (tuple, list)):
        return [clean(x) for x in v]
    return v


def normalize(spec):
    bp = deepcopy(spec)
    if not re.fullmatch('[a-zA-Z0-9_-]+', bp['id']):
        raise ValueError('Invalid puzzle id')
    bp.setdefault('schema', 'kinetic-birch-blueprint/v1')
    bp.setdefault('stockMm', 2)
    bp.setdefault('units', 'mm')
    bp.setdefault('theme', {})
    bp.setdefault('title', bp['id'])
    bp.setdefault('sheet', {})
    bp.setdefault('kinematics', {}).setdefault('drivers', {}).setdefault('fixed', dict(type='fixed'))
    bp['kinematics'].setdefault('period', 1)
    for p in bp['parts']:
        if 'poly' in p:
            p['loops'] = rings(p.pop('poly'))
        p.setdefault('M', np.eye(4))
        p.setdefault('playerSlot', None)
        p.setdefault('role', 'player' if p['playerSlot'] else 'static')
        p.setdefault('driver', 'fixed')
        p.setdefault('thickness', 2)
        p.setdefault('engrave', [])
        p.setdefault('material', 'birch')
        p.setdefault('insert', None)
        if p['role'] == 'player':
            ins = p['insert']
            ins.setdefault('sheetRot', 0)
            ins.setdefault('targetFocus', np.asarray(p['M'])[:3, 3].tolist())
            ins.setdefault('dependsOn', [])
    return clean(bp)


def nest(bp, path):
    """Top section is the player tray. Pack the remaining physical stock below."""
    sheet = bp['sheet']
    sheet['svg'] = 'laser_sheets/'+path.name
    paths, width, height = [], 0, 0
    for tray in (True, False):
        items = []
        for index, p in enumerate(bp['parts']):
            if (p['role'] == 'player') != tray:
                continue
            ins = p['insert'] if tray else {}
            poly = Polygon(p['loops'][0], p['loops'][1:])
            x, y, X, Y = poly.bounds
            poly = translate(poly, -(x+X)/2, -(y+Y)/2)
            shape = scale(rotate(poly, ins.get('sheetRot', 0), origin=(0, 0), use_radians=True),
                          yfact=-1, origin=(0, 0))
            x, y, X, Y = shape.bounds
            items.append((index, ins, shape, X-x, Y-y))
        area = sum((w+3)*(h+3) for _, _, _, w, h in items)
        target = sheet.get('width', 0) if tray else 0
        target = target or max(sqrt(area*2.7), max((i[3]+6 for i in items), default=0))
        x, y, row = 3, height+3, 0
        for i, ins, shape, w, h in sorted(items, key=lambda r: -r[-1]):
            if 'sheetPos' in ins:
                cx, cy = ins['sheetPos']
            else:
                if x+w+3 > target and x > 3:
                    x, y, row = 3, y+row+3, 0
                cx, cy = x-shape.bounds[0], y-shape.bounds[1]
                ins['sheetPos'] = [round(cx, 5), round(cy, 5)]
                x += w+3
                row = max(row, h)
            placed = translate(shape, cx, cy)
            width = max(width, ceil(placed.bounds[2]+3))
            height = max(height, ceil(placed.bounds[3]+3))
            d = ''.join('M'+'L'.join(f'{x:g},{y:g}' if x == int(x) and y == int(y) else f'{x:.5f},{y:.5f}'
                                    for x, y in loop[:-1])+'Z' for loop in rings(placed, 5))
            paths.append(f'<path id="cut-{i}" d="{d}"/>')
        if tray:
            sheet.setdefault('width', max(width, 1))
            sheet.setdefault('height', max(height, 1))
            height = max(height, sheet['height'])
            width = max(width, sheet['width'])
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}mm" height="{height}mm" '
                    f'viewBox="0 0 {width} {height}" fill="none" stroke="black" stroke-width=".01">\n'
                    +'\n'.join(paths)+'\n</svg>\n', encoding='utf-8')


def compile_puzzle(spec, *, root=None, notch=False, pitch=.4, qa_dir=None, concepts=None):
    from .falsifier import verify
    from .overlay import overlay
    root = Path(root or Path.cwd())
    bp = normalize(spec)
    key = bp['id']
    target = root/'public'/'puzzles'/key
    qa = Path(qa_dir or root/'qa'/key)
    laser = root/'output'/'laser_sheets'/(key+'.svg')
    for folder in (target, qa, laser.parent):
        folder.mkdir(exist_ok=True, parents=True)
    if notch:
        result = machine(bp)
        (qa/'machining.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    nest(bp, laser)
    bake(bp, target/'contact.png', pitch)
    bp = clean(bp)
    data = json.dumps(bp, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
    (target/'blueprint.json').write_bytes(data)
    if concepts:
        overlay(bp, concepts, qa)
    report = verify(bp, qa, laser, len(data))
    print(key, len(data), 'bytes', {k: v['pass'] for k, v in report['gates'].items()}, flush=True)
    return bp


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('puzzle')
    cli.add_argument('--round', type=int, default=3)
    cli.add_argument('--notch', action='store_true')
    args = cli.parse_args()
    mod = import_module(f'puzzles_src.{args.puzzle}.build')
    spec = mod.build(args.round)
    qa = Path('qa')/spec['id']/f'round{args.round}'
    compile_puzzle(spec, notch=args.notch, qa_dir=qa, concepts=getattr(mod, 'concepts', None))
