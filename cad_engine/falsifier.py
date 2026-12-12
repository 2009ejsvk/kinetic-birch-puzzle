"""Independent tests on compiled, quantized geometry and saved laser contours."""
import json
import hashlib
import re
from pathlib import Path
from xml.etree import ElementTree
import manifold3d as mf
import networkx as nx
import numpy as np
from shapely import Polygon, box, constrained_delaunay_triangles
from .notch import solid, pairs, PHASES, TOL
from .motion import Motion, as_list

VIEWS = 'front_headon hero_34 hero_34_opp left right rear top joint_macro'.split()


def survey(bp, motion):
    parts = bp['parts']
    local = [solid(p) for p in parts]
    graph = nx.Graph()
    graph.add_nodes_from(range(len(parts)))
    clashes, max_vol, tests = {}, 0., 0
    for phase in range(PHASES):
        poses = motion.poses(phase/PHASES)
        world = [s.transform(m[:3]) for s, m in zip(local, poses)]
        bounds = [s.bounding_box() for s in world]
        if phase == 0:
            for i, j in pairs(bounds, .12):
                gap = world[i].min_gap(world[j], .121)
                if gap <= .12:
                    graph.add_edge(i, j, gap=gap)
        for i, j in pairs(bounds, -1e-10):
            if phase and parts[i]['driver'] == parts[j]['driver']:
                continue  # relative transform is invariant
            tests += 1
            vol = (world[i] ^ world[j]).volume()
            max_vol = max(max_vol, vol)
            if vol > TOL:
                pair = (i, j)
                if pair not in clashes or vol > clashes[pair]['volume']:
                    clashes[pair] = dict(phase=phase, volume=vol, pair=[parts[i]['name'], parts[j]['name']])
    root = next((i for i, p in enumerate(parts) if p['name'] == bp.get('root', 'plinth')), 0)
    unseated = set(graph)-nx.node_connected_component(graph, root)
    f1 = dict(phases=PHASES, boolean_tests=tests, max_vol_mm3=max_vol, unresolved_pairs=len(clashes),
              collisions=list(clashes.values()))
    f2 = dict(seating_root=parts[root]['name'], edges=graph.number_of_edges(),
              unseated_components=nx.number_connected_components(graph)-1,
              unseated_count=len(unseated), floating=[parts[i]['name'] for i in sorted(unseated)])
    return f1, f2, graph


def perturb(bp, motion, contacts):
    parts = bp['parts']
    players = {p['playerSlot']: i for i, p in enumerate(parts) if p['role'] == 'player'}
    drive = nx.DiGraph()
    for k, d in motion.defs.items():
        if d['type'] == 'fixed':
            continue
        drive.add_node(k)
        for a in as_list(d.get('requiresDriver', d.get('parent'))):
            drive.add_edge(a, k)
        for slot in motion.required[k]:
            prior = parts[players[slot]]['driver']
            if prior != k and prior != 'fixed':
                drive.add_edge(prior, k)
    for k, i in players.items():
        for j in motion.deps[k]:
            a, b = parts[players[j]]['driver'], parts[i]['driver']
            if a != b and 'fixed' not in (a, b) and not motion.defs[b].get('requiresDriver'):
                drive.add_edge(a, b)
    outputs = bp['kinematics'].get('outputs', [k for k in drive if drive.out_degree(k) == 0])
    moving = {i for i, p in enumerate(parts) if p['driver'] in drive}
    connected = contacts.subgraph(moving)
    # A declared coupling must also have a physical contact path, excluding the plinth.
    def coupled(a, b):
        return any(nx.has_path(connected, i, j) for i in moving if parts[i]['driver'] == a
                   for j in moving if parts[j]['driver'] == b)
    missing_contacts = [[a, b] for a, b in drive.edges if not coupled(a, b)]
    # For explicitly declared transmissions, require actual driven surfaces at
    # every crank sample. A logical enable alone is not a mechanical coupling.
    coupling_gaps = []
    for a, b in drive.edges:
        if a not in as_list(motion.defs[b].get('requiresDriver')):
            continue
        links = [(i, j) for i in moving if parts[i]['driver'] == a for j in connected.neighbors(i)
                 if parts[j]['driver'] == b]
        if not links:
            if [a, b] not in missing_contacts:
                missing_contacts.append([a, b])
            continue
        bodies = {k: solid(parts[k]) for link in links for k in link}
        gaps = []
        for i in range(PHASES):
            d = motion.at(i/PHASES)
            placed = {k: s.transform((d[parts[k]['driver']] @ parts[k]['M'])[:3]) for k, s in bodies.items()}
            gaps.append(min(placed[l].min_gap(placed[r], .121) for l, r in links))
        coupling_gaps.append(dict(drivers=[a, b], minimum_mm=min(gaps), maximum_mm=max(gaps)))
        if max(gaps) > .12:
            missing_contacts.append([a, b])

    def amplitude(missing):
        samples = [motion.at(i/PHASES, missing) for i in range(PHASES)]
        return {k: float(max(np.linalg.norm(m[k]-np.eye(4)) for m in samples)) for k in drive}
    baseline = amplitude(None)
    tests = []
    for slot, idx in players.items():
        d = parts[idx]['driver']
        reduced = amplitude(slot)
        affected = [k for k in outputs if baseline[k]-reduced[k] > 1e-5]
        chain = d in drive and any(nx.has_path(drive, d, k) for k in affected)
        # Reject a disconnected decorative wheel even if its slot gates the animation.
        linked = idx in moving and (len(players) == 1 or any(j != idx and j in moving and
                  nx.has_path(connected, idx, j) for j in players.values()))
        tests.append(dict(slot=slot, name=parts[idx]['name'], stopped=affected, reduced=reduced,
                          causal=bool(chain and linked and baseline[d] > 1e-5)))
    return dict(causality_pass=bool(tests and not missing_contacts and all(t['causal'] for t in tests)),
                edges=list(drive.edges), baseline=baseline, outputs=outputs, removals=tests,
                uncoupled=missing_contacts, coupling_gaps=coupling_gaps)


def web(poly):
    """Minimum load-bearing bridge by inward offset, capped by stock gauge.
    Preserve the connected core and every enclosed hole, excluding pointed tips.
    """
    low, high = 0., 2.
    for _ in range(13):
        width = (low+high)/2
        core = poly.buffer(-width/2, quad_segs=8)
        if not core.is_empty and core.geom_type == 'Polygon' and len(core.interiors) == len(poly.interiors):
            low = width
        else:
            high = width
    return round(low, 3)


def swept(part, offset):
    """Exact translational sweep. General oblique case unions swept convex prisms."""
    M = np.array(part['M'])
    axis = M[:3, 2]
    dot = axis @ offset
    if np.linalg.norm(offset-dot*axis) < 1e-8:
        section = mf.CrossSection(part['loops'], mf.FillRule.EvenOdd)
        return section.extrude(2+abs(dot)).translate([0, 0, min(dot, 0)-1]).transform(M[:3])
    poly = Polygon(part['loops'][0], part['loops'][1:])
    hulls = []
    for tri in constrained_delaunay_triangles(poly).geoms:
        prism = solid(dict(loops=[list(tri.exterior.coords)])).transform(M[:3])
        hulls.append(mf.Manifold.batch_hull([prism, prism.translate(offset)]))
    return mf.Manifold.batch_boolean(hulls, mf.OpType.Add)


def check_svg(path, count):
    root = ElementTree.parse(path).getroot()
    _, _, w, h = map(float, root.attrib['viewBox'].split())
    sheet = box(0, 0, w, h)
    shapes = []
    errors = []
    for el in root.findall('{*}path'):
        contours = [[tuple(map(float, pt.split(','))) for pt in ring.split('L')]
                    for ring in re.findall('M([^Z]+)Z', el.attrib['d'])]
        p = Polygon(contours[0], contours[1:])
        if not p.is_valid or not sheet.covers(p):
            errors.append(el.attrib['id'])
        shapes.append(p)
    if len(shapes) != count:
        errors.append('cut count')
    overlaps = sum(a.intersection(b).area > 1e-7 for i, a in enumerate(shapes) for b in shapes[:i])
    return overlaps, errors


def fabrication(bp, path):
    parts = bp['parts']
    walls, invalid, insertions = {}, [], []
    static = []
    for p in parts:
        poly = Polygon(p['loops'][0], p['loops'][1:])
        M = np.asarray(p['M'])
        if (p['thickness'] != 2 or not poly.is_valid or poly.is_empty or
            any(r[0] != r[-1] for r in p['loops']) or not np.allclose(M[:3, :3].T@M[:3, :3], np.eye(3), atol=1e-5)
                or not np.isclose(np.linalg.det(M[:3, :3]), 1)):
            invalid.append(p['name'])
        walls[p['name']] = web(poly)
        static.append(solid(p).transform(M[:3]))
    plan = nx.DiGraph()
    owners = [p.get('playerSlot') or p.get('requiresSlot') for p in parts]
    for p in parts:
        if p['role'] == 'player':
            k = p['playerSlot']
            plan.add_node(k)
            plan.add_edges_from((j, k) for j in p['insert']['dependsOn'])
    for p in parts:
        if p['role'] != 'player':
            continue
        k, ins = p['playerSlot'], p['insert']
        prior = nx.ancestors(plan, k)
        offset = -np.array(ins['axis'], float)*ins['travel']
        if not np.isclose(np.linalg.norm(ins['axis']), 1) or ins['travel'] <= 0:
            invalid.append(p['name']+' axis/travel')
        for i, owner in enumerate(owners):
            if owner != k:
                continue
            sweep = swept(parts[i], offset)
            a = sweep.bounding_box()
            worst, hit = 0., None
            for j, other in enumerate(static):
                if owners[j] and owners[j] not in prior:
                    continue
                b = other.bounding_box()
                if all(a[d] < b[d+3]-1e-9 and a[d+3] > b[d]+1e-9 for d in range(3)):
                    vol = (sweep ^ other).volume()
                    if vol > worst:
                        worst, hit = vol, parts[j]['name']
            insertions.append(dict(part=parts[i]['name'], obstacle=hit, max_vol_mm3=worst))
    overlaps, errors = check_svg(path, len(parts))
    return dict(min_wall_mm=min(walls.values()), thin={k:v for k,v in walls.items() if v < 1.5},
                invalid=invalid, svg_overlap_count=overlaps, svg_errors=errors, insertions=insertions,
                max_insertion_mm3=max((r['max_vol_mm3'] for r in insertions), default=0))


def visual(qa, bp=None):
    def read(name):
        path = qa/name
        return json.loads(path.read_text(encoding='utf-8-sig')) if path.exists() else {}
    review = read('review.json')
    if bp is not None and 'sha256' in review:
        data = json.dumps(bp, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
        if hashlib.sha256(data).hexdigest() != review['sha256']:
            review = {}  # Do not carry an earlier visual review to a revised model.
    alignment = read('alignment.json')
    missing = [str(p.relative_to(qa)) for name in VIEWS for p in (
        qa/'cycles'/(name+'.png'), qa/'webgl'/('mobile_'+name+'.png'), qa/'webgl'/('fold_'+name+'.png'))
        if not p.is_file()]
    f5 = dict(alignment=alignment, inspected=review.get('overlay', False))
    f6 = dict(missing=missing, inspected=review.get('views', []))
    f5['pass'] = f5['inspected'] and all(k in alignment and (qa/f'overlay_{k}.png').exists() for k in ('front','side'))
    f6['pass'] = not missing and set(VIEWS) == set(f6['inspected'])
    return f5, f6


def verify(bp, qa, path, size):
    qa = Path(qa)
    motion = Motion(bp)
    f1, f2, contacts = survey(bp, motion)
    f3 = perturb(bp, motion, contacts)
    f4 = fabrication(bp, path)
    f5, f6 = visual(qa, bp)
    f1['pass'] = f1['unresolved_pairs'] == 0 and f1['max_vol_mm3'] <= TOL
    f2['pass'] = f2['unseated_components'] == 0
    f3['pass'] = f3['causality_pass']
    f4['pass'] = (not f4['invalid'] and not f4['thin'] and f4['max_insertion_mm3'] <= TOL
                  and not f4['svg_overlap_count'] and not f4['svg_errors'] and bp['stockMm'] == 2)
    gates = dict(F1=f1, F2=f2, F3=f3, F4=f4, F5=f5, F6=f6)
    report = dict(id=bp['id'], part_count=len(bp['parts']), blueprint_bytes=size, gates=gates,
                  passed=all(f['pass'] for f in gates.values()) and size < 200000,
                  physical_fabrication_tested=False)
    (qa/'falsifier_report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    return report
