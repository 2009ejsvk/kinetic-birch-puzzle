"""Re-check saved rounds after inspection. Does not create human review attestations."""
from pathlib import Path
import json
from shutil import copy2, copytree
import hashlib
from cad_engine.falsifier import verify


def run():
    qa = Path('qa/engine_bench')
    summary = []
    for i in (1, 2, 3):
        folder = qa/f'round{i}'
        data = (folder/'blueprint.json').read_bytes()
        bp = json.loads(data)
        report = verify(bp, folder, folder/'engine_bench.svg', len(data))
        f1, f2, f3, f4, f5, f6 = report['gates'].values()
        result = dict(round=i, passed=report['passed'], blueprint_bytes=len(data), parts=len(bp['parts']),
                      sha256=hashlib.sha256(data).hexdigest(), max_vol_mm3=f1['max_vol_mm3'],
                      unseated=f2['unseated_count'], causality=f3['causality_pass'], wall=f4['min_wall_mm'],
                      svg_overlap=f4['svg_overlap_count'], insertion=f4['max_insertion_mm3'])
        print(result, flush=True)
        summary.append(result)
    if not all(r['passed'] for r in summary):
        raise SystemExit('Round incomplete')
    for name in ('blueprint.json', 'contact.png'):
        assert (Path('public/puzzles/engine_bench')/name).read_bytes() == (folder/name).read_bytes()
    assert Path('output/laser_sheets/engine_bench.svg').read_bytes() == (folder/'engine_bench.svg').read_bytes()
    for path in folder.iterdir():
        if path.is_dir():
            copytree(path, qa/path.name, dirs_exist_ok=True)
        elif path.name not in ('engine_bench.svg', 'contact.png', 'blueprint.json', 'foldcrop.png'):
            copy2(path, qa/path.name)
    (qa/'rounds.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')


if __name__ == '__main__':
    run()
