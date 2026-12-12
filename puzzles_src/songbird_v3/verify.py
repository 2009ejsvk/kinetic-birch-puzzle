from stock import *
from cad_engine.compiler import nest
from cad_engine.falsifier import verify
from shutil import copyfile
if __name__=='__main__':
    dest=qa/('round'+sys.argv[1]); bp=json.loads((dest/'blueprint.json').read_text())
    svg=dest/'songbird_v3.svg';nest(bp,svg)
    if '--publish' in sys.argv:
        copyfile(svg,root/'output/laser_sheets/songbird_v3.svg')
        for n in ['blueprint.json','contact.png']:copyfile(dest/n,out/n)
        (qa/'cycles').mkdir(exist_ok=True)
        from cad_engine.falsifier import VIEWS
        for n in VIEWS:copyfile(dest/(n+'.png'),qa/'cycles'/(n+'.png'))
        for n in ('overlay_front.png','overlay_side.png','alignment.json','review.json'):copyfile(dest/n,qa/n)
        dest=qa
    r=verify(bp,dest,svg,(out/'blueprint.json' if dest==qa else dest/'blueprint.json').stat().st_size)
    for k,f in r['gates'].items():print(k,f['pass'],str(f)[:250])
    if dest==qa:
        from scripts.audit_all_puzzles import audit,summary
        from hashlib import sha256
        from registration import bounds
        independently=audit(root,bp['id']);summary(independently);dump(qa/'independent.json',independently)
        def measured(assembly):
            rows=[]
            for part in assembly['parts']:
                m=np.array(part['M'])
                pts=np.array(part['loops'][0])@m[:3,:2].T+m[:3,3]
                rows.extend([pts+m[:3,2],pts-m[:3,2]])
            return np.vstack(rows)
        points=measured(bp)
        skull=measured(dict(parts=[p for p in bp['parts'] if p['name'].startswith(('mask','cap','orbit','iris','sweep','temple','brow','crown sweep','forehead','glint','median'))]))
        cuts=json.loads((qa/'round3/machining.json').read_text())['changes']
        review=json.loads((qa/'review.json').read_text())
        r.update(blueprint_sha256=sha256((out/'blueprint.json').read_bytes()).hexdigest(),
            independent_audit_passed=independently['passed'],stock_height_mm=float(np.ptp(points[:,1])),
            head_width_mm=float(np.ptp(skull[:,0])),machining_operations=len(cuts),opposing_laps=sum(op[-1]==2 for op in cuts),
            rounds_completed=sum(all((qa/('round'+str(i))/(n+'.png')).exists() for n in VIEWS+['overlay_front','overlay_side']) for i in (1,2,3)),
            visual_verdict=review['verdict'],release_recommended=review['recommended'])
        r['gates']['F6']['visual_verdict']=review['verdict']
        r['gates']['F6']['evidence_pass']=r['gates']['F6']['pass']
        (qa/'falsifier_report.json').write_text(json.dumps(r,indent=2))
        copyfile(qa/'falsifier_report.json',qa/'round3/falsifier_report.json')
        print({k:v for k,v in r.items() if k!='gates'})
