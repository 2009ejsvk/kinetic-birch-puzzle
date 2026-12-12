"""One vector sheet. Reserve the tray rectangle, then fit each stock envelope on a skyline."""
from model import *
from shapely import STRtree
from scipy.ndimage import maximum_filter1d
def wall(c):
    invalid=[];width=2.;governor='stock'
    for p in c['parts']:
        a=poly(p)
        if p['thickness']!=2 or not a.is_valid or not a.exterior.is_simple:
            invalid.append(p['name']);continue
        def intact(w):
            b=a.buffer(-w*.5,quad_segs=16)
            return not b.is_empty and b.geom_type=='Polygon' and len(b.interiors)==len(a.interiors)
        # Preserve all bridges AND all hole islands in the parallel body.
        # Stop at 2 mm since an out-of-plane section is already that thin.
        if not intact(width):
            lo,hi=0,width
            for _ in range(18):
                mid=(lo+hi)/2
                if intact(mid):lo=mid
                else:hi=mid
            width=lo;governor=p['name']
        assert all(a.buffer(.05).covers(LineString(curve)) for curve in p['engrave']),p['name']
    return dict(invalid=invalid,min_wall_mm=floor(width*10000)/10000,limiting_plate=governor,
        wall_method='First loss of connectivity or void topology under inward offset, bounded by stock thickness')
def sheet(c,path):
    width=740
    skyline=np.zeros(width,dtype=int)
    skyline[:334]=126
    todo=[]
    for p in c['parts']:
        x,y,u,v=poly(p).bounds
        todo.append((p,ceil(u-x+2),ceil(v-y+2),(x+u)/2,(y+v)/2))
    tray=box(0,0,332,124)
    placed=[];engrave=[];cuts=[]
    for p,w,h,mx,my in sorted(todo,key=lambda t:-max(t[1],t[2])):
        if p['insert']:
            a=p['insert']['sheetRot']
            x,y=p['insert']['sheetPos']
        else:
            options=[]
            for i,(dx,dy) in enumerate(((w,h),(h,w))):
                levels=maximum_filter1d(skyline,dx,origin=-(dx//2))[:width-dx+1]
                j=int(np.argmin(levels))
                options.append((int(levels[j])+dy,j,dx,dy,i))
            z,j,dx,dy,i=min(options)
            assert max(skyline[j:j+dx])<=z-dy
            skyline[j:j+dx]=z
            x=j+dx/2;y=z-dy/2;a=i*pi/2
        def projected(line):
            mm=(np.array(line)-[mx,my])@rz(a)[:2,:2].T*[1,-1]+[x,y]
            return coords(mm,5)
        loops=[projected(l) for l in p['loops']]
        part=Polygon(loops[0],loops[1:])
        if p['insert']:assert tray.contains(part)
        placed.append(part)
        def svg(line):
            return 'M'+' '.join(f'{u},{v}' for u,v in line)
        for k,e in enumerate(p['engrave']):engrave.append(f'<path id="engrave-{p["name"]}-{k}" d="{svg(projected(e))}"/>')
        data=' '.join(svg(l)+'Z' for l in [*loops[1:],loops[0]])
        cuts.append(f'<path id="{p["name"]}" d="{data}"/>')
    height=int(max(skyline))
    for a in placed:assert a.is_valid and box(0,0,width,height).contains(a)
    tree=STRtree(placed)
    overlap=sum(1 for i,g in enumerate(placed) for j in tree.query(g,predicate='intersects') if i<j)
    gap=min(placed[i].distance(placed[j]) for i,g in enumerate(placed) for j in tree.query(g.buffer(5)) if i<j)
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}mm" height="{height}mm" viewBox="0 0 {width} {height}" fill="none" stroke-width="0.08">\n'
        +'<g id="engrave" stroke="#0000ff">\n'+'\n'.join(engrave)+'</g>\n'
        +'<g id="cut" stroke="#ff0000">\n'+'\n'.join(cuts)+'</g></svg>\n')
    return dict(sheet_mm=[width,height],svg_overlap_count=overlap,svg_min_gap_mm=round(gap,5),paths=len(cuts))
if __name__=='__main__':
    c=json.loads((QA/'round3/blueprint.json').read_text())
    print(wall(c),sheet(c,SVG))
