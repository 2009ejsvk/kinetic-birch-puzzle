"""Audit shipped cartridges directly. No project compiler or QA reports are imported.

Requires numpy, scipy, shapely>=2.1, manifold3d, networkx, Pillow, svgelements.
Run python scripts/audit_all_puzzles.py [--bench-only] from any directory.
"""
import argparse
from collections import defaultdict
from functools import lru_cache
import json
import math
from pathlib import Path
import re
import sys
from urllib.parse import quote

import manifold3d as mf
import networkx as nx
import numpy as np
from PIL import Image
from scipy.spatial.transform import Rotation, Slerp
import shapely as sh
import svgelements as svg

ROOT = Path(__file__).resolve().parents[1]
BENCH = ROOT / 'qa' / 'audit_bench'
LIMIT, GAP, WALL, PHASES = .00008, .12, 1.5, 72
ANGLES = 'front_headon hero_34 hero_34_opp left right rear top joint_macro'.split()
OVERLAYS = ['overlay_front', 'overlay_side']
SCHEMA = 'kinetic-birch-blueprint/v1'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fields(data, names):
    require(isinstance(data, dict), 'expected object')
    missing = set(names.split()) - data.keys()
    require(not missing, 'missing ' + ', '.join(sorted(missing)))


def number(x):
    require(type(x) in (int, float) and math.isfinite(x), f'expected finite number, got {x!r}')
    return x


def vector(x, n, unit=False):
    require(isinstance(x, list) and len(x) == n, f'expected vector of length {n}')
    a = np.array([number(v) for v in x], float)
    if unit:
        require(abs(np.linalg.norm(a) - 1) < 1e-5, 'non-unit axis')
    return a


def matrix(x, flat=False):
    if flat and isinstance(x, list) and len(x) == 16:
        x = [x[i:i+4] for i in range(0, 16, 4)]
    require(isinstance(x, list) and len(x) == 4, 'expected row-major 4x4 M')
    m = np.array([vector(row, 4) for row in x])
    r = m[:3, :3]
    require(np.array_equal(m[3], [0, 0, 0, 1]) and
            np.allclose(r.T @ r, np.eye(3), atol=1e-5, rtol=0) and
            abs(np.linalg.det(r) - 1) <= 1e-5, 'non-rigid or left-handed M')
    return m


def many(value):
    return [] if value is None else value if isinstance(value, list) else [value]


def read_png(path):
    with Image.open(path) as image:
        require(image.format == 'PNG', 'expected PNG')
        size = list(image.size)
        image.verify()
    with Image.open(path) as image:
        image.load()
    return size


def unique_fields(items):
    data = dict(items)
    require(len(data) == len(items), 'duplicate JSON key')
    return data


def check_header(bp, key, dimensions, size):
    fields(bp, 'schema id title stockMm units camera theme atlas sheet kinematics parts')
    require(bp['schema'] == SCHEMA and bp['id'] == key and re.fullmatch(r'[\w-]+', key),
            'invalid schema or directory id')
    require(isinstance(bp['title'], str) and bp['title'].strip(), 'empty title')
    require(bp['stockMm'] == 2 and bp['units'] == 'mm', 'expected 2 mm stock')
    require(size < 200 * 1024, 'blueprint >= 200 KiB')
    for cam, width in [(bp['camera'], 'view'), (bp['camera']['detail'], 'width')]:
        fields(cam, 'focus height yaw elev ' + width)
        vector(cam['focus'], 3)
        number(cam['yaw'])
        number(cam['elev'])
        require(min(number(cam[width]), number(cam['height'])) > 0, 'invalid camera')
    theme = bp['theme']
    fields(theme, 'bgTop bgBottom lanternLights')
    require(isinstance(theme['lanternLights'], list), 'expected lanternLights array')
    for color in [theme['bgTop'], theme['bgBottom']]:
        require(re.fullmatch(r'#[0-9a-fA-F]{6}', color), 'invalid theme color')
    for light in theme['lanternLights']:
        fields(light, 'pos color intensity distance')
        vector(light['pos'], 3)
        require(number(light['intensity']) >= 0 and number(light['distance']) > 0 and
                re.fullmatch(r'#[0-9a-fA-F]{6}', light['color']), 'invalid light')
    atlas = bp['atlas']
    fields(atlas, 'image size pitch')
    require(atlas['image'] == 'contact.png' and atlas['size'] == dimensions and
            number(atlas['pitch']) > 0,
            f"atlas mismatch, declared {atlas['size']}, decoded {dimensions}")
    sheet = bp['sheet']
    fields(sheet, 'width height svg')
    require(min(number(sheet['width']), number(sheet['height'])) > 0 and
            sheet['svg'] == f'laser_sheets/{key}.svg', 'invalid sheet dimensions/path')
    fields(bp['kinematics'], 'period drivers')
    require(number(bp['kinematics']['period']) > 0, 'nonpositive period')


def profile(part):
    loops = part['loops']
    require(isinstance(loops, list) and loops, 'missing loops')
    for ring in loops:
        require(len(ring) >= 4 and ring[0] == ring[-1], 'open/short loop')
        for v in ring:
            vector(v, 2)
    poly = sh.Polygon(loops[0], loops[1:])
    require(poly.is_valid and poly.area > 0, sh.is_valid_reason(poly))
    require(poly.exterior.is_ccw and all(not r.is_ccw for r in poly.interiors),
            'expected CCW exterior and CW cutouts')
    return poly


def check_part(p, defs, dimensions):
    fields(p, 'name role playerSlot driver M loops engrave thickness material uvChart insert')
    require(isinstance(p['name'], str) and p['name'].strip(), 'invalid name')
    require(p['driver'] in defs and p['thickness'] == 2, 'invalid driver or thickness')
    require(p['material'] in ('birch', 'walnut', 'emissive_lantern'), 'invalid material')
    matrix(p['M'])
    require(isinstance(p['engrave'], list), 'invalid engrave')
    for line in p['engrave']:
        require(len(line) >= 2, 'short engraving')
        for v in line:
            vector(v, 2)
    x, y, w, h, lo, pitch = p['uvChart']
    vector(lo, 2)
    require(all(type(i) is int for i in (x, y, w, h)) and min(w, h, number(pitch)) > 0
            # Both faces share a chart row, separated by a two-pixel gutter.
            and dimensions and 0 <= x <= dimensions[0]-2*w-2 and 0 <= y <= dimensions[1]-h,
            'uvChart outside contact.png or invalid')
    slot, ins = p['playerSlot'], p['insert']
    if p['role'] == 'static':
        require(slot is None and ins is None, 'static slot or insert')
    else:
        require(p['role'] == 'player' and type(slot) is int and slot > 0, 'invalid role/slot')
        fields(ins, 'axis travel sheetPos sheetRot targetFocus dependsOn')
        vector(ins['axis'], 3, unit=True)
        vector(ins['targetFocus'], 3)
        vector(ins['sheetPos'], 2)
        number(ins['sheetRot'])
        require(number(ins['travel']) > 0, 'invalid travel')
        require(isinstance(ins['dependsOn'], list), 'invalid dependsOn')
        for driver in many(ins.get('causesDriver')):
            require(driver in defs, 'unknown causesDriver')


def sample_driver(d, t):
    """Independent world displacements, relative to phase zero."""
    kind = d['type']
    out = np.tile(np.eye(4), (len(t), 1, 1))
    if kind == 'fixed':
        return out
    if kind == 'keyframes':
        frames = d.get('frames', d.get('keyframes'))
        require(isinstance(frames, list) and frames, 'missing keyframes')
        times, poses = [], []
        for i, f in enumerate(frames):
            if isinstance(f, dict):
                times.append(number(f.get('p', f.get('t', i/len(frames)))))
                f = f['M']
            else:
                times.append(i/len(frames))
            poses.append(matrix(f, flat=True))
        require(times[0] == 0 and times[-1] <= 1 and np.all(np.diff(times) > 0),
                'invalid keyframe phases')
        if times[-1] < 1:
            times.append(1.)
            poses.append(poses[0])
        require(np.allclose(poses[0], poses[-1]), 'noncyclic keyframes')
        frames = np.array(poses)
        phase = t % 1
        out[:, :3, :3] = Slerp(times, Rotation.from_matrix(frames[:, :3, :3]))(phase).as_matrix()
        for k in range(3):
            out[:, k, 3] = np.interp(phase, times, frames[:, k, 3])
        return out @ np.linalg.inv(poses[0])
    require(kind in ('rotate', 'oscillate'), f'unsupported driver {kind}')
    axis = vector(d.get('axis', [0, 0, 1]), 3, unit=True)
    origin = vector(d.get('origin', [0, 0, 0]), 3)
    angle = math.tau * t * number(d.get('ratio', d.get('frequency', 1)))
    if kind == 'oscillate':
        phase = number(d.get('phase', 0))
        angle = number(d.get('amplitude', d.get('amp', 1))) * (np.sin(angle+phase)-math.sin(phase))
    out[:, :3, :3] = Rotation.from_rotvec(angle[:, None] * axis).as_matrix()
    out[:, :3, 3] = origin - out[:, :3, :3] @ origin
    return out


class Cycle:
    def __init__(self, bp):
        self.parts = bp['parts']
        defs = bp['kinematics']['drivers']
        self.players = {p['playerSlot']: i for i, p in enumerate(self.parts) if p['role'] == 'player'}
        require(sorted(self.players) == list(range(1, len(self.players)+1)) and
                len(self.players) == sum(p['role'] == 'player' for p in self.parts),
                'duplicate/nonconsecutive player slots')
        self.slots = nx.DiGraph()
        self.slots.add_nodes_from(self.players)
        self.drivers = nx.DiGraph()
        self.drivers.add_nodes_from(defs)
        self.gates = defaultdict(set)
        for slot, i in self.players.items():
            ins = self.parts[i]['insert']
            for pre in ins['dependsOn']:
                require(type(pre) is int and pre in self.players, 'unknown prerequisite')
                self.slots.add_edge(pre, slot)
            for key in many(ins.get('causesDriver')):
                require(key in defs, 'unknown causesDriver')
                self.gates[key].add(slot)
        for p in self.parts:
            for s in many(p.get('requiresSlot')):
                require(type(s) is int and s in self.players, 'unknown part slot')
            require(p['driver'] in defs, 'unknown part driver')
        for key, d in defs.items():
            for pre in many(d.get('requiresDriver')) + many(d.get('parent')):
                require(pre in defs, 'unknown driver dependency')
                self.drivers.add_edge(pre, key)
            for slot in many(d.get('requiresSlot')):
                require(type(slot) is int and slot in self.players, 'unknown driver slot')
                self.gates[key].add(slot)
        require(nx.is_directed_acyclic_graph(self.slots) and nx.is_directed_acyclic_graph(self.drivers),
                'cyclic dependencies')
        self.transforms = {}
        t = np.arange(PHASES) / PHASES * number(bp['kinematics']['period'])
        self.motion_groups = {}
        trajectories = {}
        for key in nx.topological_sort(self.drivers):
            d = defs[key]
            poses = sample_driver(d, t)
            if d.get('parent'):
                poses = self.transforms[d['parent']] @ poses
            require(np.isfinite(poses).all(), 'invalid motion')
            self.transforms[key] = poses
            # Identical driver trajectories preserve relative pose at all phases.
            self.motion_groups[key] = trajectories.setdefault(poses.tobytes(), len(trajectories))

    def disabled(self, missing):
        absent = nx.descendants(self.slots, missing) | {missing}
        off = set()
        for key in nx.topological_sort(self.drivers):
            if self.gates[key] & absent or off.intersection(self.drivers.predecessors(key)):
                off.add(key)
        return absent, off


def solid(cs, height=2., z=-1.):
    obj = cs.extrude(height).translate((0, 0, z))
    require(obj.status() == mf.Error.NoError and not obj.is_empty(), 'invalid extruded solid')
    return obj


def intersection(a, b):
    common = a ^ b
    vol = common.volume()
    require(common.status() == mf.Error.NoError and math.isfinite(vol) and vol >= -1e-9,
            f'unresolved Boolean {common.status()}')
    return max(0., vol)


def pairs(bounds, pad):
    """Sweep-and-prune with inclusive bounds. Excluded pairs have a separating axis."""
    order = np.argsort(bounds[:, 0])
    low = bounds[order, 0]
    for k, i in enumerate(order):
        tail = order[k+1:np.searchsorted(low, bounds[i, 3]+pad, side='right')]
        candidates = tail[np.all((bounds[tail, 1:3] <= bounds[i, 4:]+pad) &
                                 (bounds[tail, 4:]+pad >= bounds[i, 1:3]), axis=1)]
        for j in candidates:
            yield (int(min(i, j)), int(max(i, j)))


def inspect_cycle(cycle, rest):
    parts = cycle.parts
    drivers = [p['driver'] for p in parts]
    root = next((i for i, p in enumerate(parts) if p['role'] == 'static'
                 and np.allclose(cycle.transforms[drivers[i]], np.eye(4))), None)
    require(root is not None, 'no stationary root')
    cache, collisions, floating, contacts = {}, {}, set(), []
    maximum = checks = worst_components = 0
    worst_gap = 0.
    for t in range(PHASES):
        objects = [s if t == 0 or np.array_equal(cycle.transforms[d][t], np.eye(4))
                   else s.transform(cycle.transforms[d][t, :3]) for s, d in zip(rest, drivers)]
        bounds = np.array([s.bounding_box() for s in objects])
        graph = nx.Graph()
        graph.add_nodes_from(range(len(parts)))
        for i, j in pairs(bounds, GAP + 1e-8):
            if (i, j) not in cache:
                vol = 0.
                if np.all(np.minimum(bounds[i, 3:], bounds[j, 3:]) >
                          np.maximum(bounds[i, :3], bounds[j, :3])):
                    vol = intersection(objects[i], objects[j])
                    checks += 1
                gap = 0. if vol else objects[i].min_gap(objects[j], GAP + .01)
                require(math.isfinite(gap), 'nonfinite gap')
                if cycle.motion_groups[drivers[i]] == cycle.motion_groups[drivers[j]]:
                    cache[i, j] = vol, gap
            else:
                vol, gap = cache[i, j]
            if vol > LIMIT and vol > collisions.get((i, j), (0,))[0]:
                collisions[i, j] = vol, t
            maximum = max(maximum, vol)
            if gap <= GAP + 1e-9:
                graph.add_edge(i, j, gap=gap)
        contacts.append(graph)
        floating.update(set(graph) - nx.node_connected_component(graph, root))
        worst_components = max(worst_components, nx.number_connected_components(graph)-1)
        for _, _, gap in nx.minimum_spanning_edges(graph, weight='gap'):
            worst_gap = max(worst_gap, gap['gap'])
    return (dict(passed=not collisions, phases=PHASES, pairs_per_phase=math.comb(len(parts), 2),
                 boolean_checks=checks, max_vol_mm3=maximum, unresolved_pairs=0,
                 collision_pairs=len(collisions),
                 examples=[dict(pair=[parts[i]['name'], parts[j]['name']], volume_mm3=v, phase=t)
                           for (i, j), (v, t) in sorted(collisions.items(), key=lambda x: -x[1][0])[:12]]),
            dict(passed=not floating, root=parts[root]['name'], unseated_components=worst_components,
                 unseated_count=len(floating), unseated=[parts[i]['name'] for i in sorted(floating)],
                 worst_spanning_gap_mm=worst_gap, tolerance_mm=GAP), contacts, root)


def perturb(cycle, contacts, root):
    """Measure loss of motion of actual material points, not just a change of gate bits."""
    parts = cycle.parts
    amplitude = {}
    for i, p in enumerate(parts):
        # Three noncollinear points suffice to distinguish rigid transforms, but
        # use the whole perimeter so an off-centre pivot cannot hide motion.
        vertices = np.asarray(p['loops'][0][:-1])
        points = np.c_[vertices, np.ones((len(vertices), 2))] @ np.array(p['M']).T
        delta = cycle.transforms[p['driver']] - np.eye(4)
        motion = delta[:, :3] @ points.T
        amplitude[i] = float(np.sqrt(np.max(np.sum(motion**2, axis=1))))
    moving = {i for i, a in amplitude.items() if a > 1e-5}
    seated = set.intersection(*(nx.node_connected_component(g, root) for g in contacts))
    tests = []
    for slot, index in sorted(cycle.players.items()):
        absent, off = cycle.disabled(slot)
        # Exclude the removed piece itself. A label that only turns off its own
        # isolated animation does not demonstrate torque transfer.
        affected = {i for i in moving - {index} if parts[i]['driver'] in off or
                    parts[i]['playerSlot'] in absent or
                    absent.intersection(many(parts[i].get('requiresSlot')))}
        disconnected = set()
        for graph in contacts:
            before = nx.node_connected_component(graph, root)
            reduced = nx.restricted_view(graph, [index], [])
            disconnected.update((before - nx.node_connected_component(reduced, root)
                                 - {index}) & moving)
        # A terminal player can itself be the output if its motion is gated
        # and receives input from a different moving part.
        drv = parts[index]['driver']
        upstream = nx.ancestors(cycle.drivers, drv)
        linked = any(parts[i]['driver'] in upstream for i in moving - {index})
        linked |= any(bool(set(g[index]) & moving) for g in contacts)
        terminal = index in moving and drv in off and linked
        loss = max((amplitude[i] for i in affected | disconnected), default=0.)
        if terminal:
            loss = max(loss, amplitude[index])
        tests.append(dict(slot=slot, passed=bool(index in seated and loss > 1e-5),
                          seated=index in seated, disabled_drivers=sorted(off),
                          downstream=[parts[i]['name'] for i in sorted(affected)],
                          support_lost=[parts[i]['name'] for i in sorted(disconnected)],
                          terminal=bool(terminal), lost_peak_displacement_mm=loss))
    ok = bool(tests) and all(test['passed'] for test in tests)
    return dict(passed=ok, causality_pass=ok, players=len(tests),
                passed_slots=sum(t['passed'] for t in tests), tests=tests)


def wall_bound(poly):
    """Certify a lower bound up to WALL, resolving sub-threshold widths by bisection.

    Geometry is eroded in vector space. A closed channel splits material, merges
    holes or opens a hole to the outside. Check ring distances explicitly too:
    a thin annulus can disappear before its neighbours separate.
    """
    rings = [poly.exterior, *poly.interiors]
    cap = WALL
    if len(rings) > 1:
        tree = sh.STRtree(rings)
        for i, ring in enumerate(rings):
            for j in tree.query(ring, predicate='dwithin', distance=WALL):
                if j > i:
                    cap = min(cap, ring.distance(rings[j]))

    section = mf.CrossSection([np.asarray(r.coords)[:-1] for r in rings], mf.FillRule.EvenOdd)

    def survives(width):
        # Clipper preserves the residual sliver of a wall exactly at the limit.
        # GEOS buffer can discard an entire 1.5000 mm rectangle as empty.
        core = section.offset(-max(0, width/2 - 1e-8), circular_segments=256)
        return core.num_contour() == len(rings) and len(core.decompose()) == 1

    if survives(cap):
        return cap
    lo, hi = 0., cap
    for _ in range(24):
        mid = (lo + hi)/2
        if survives(mid):
            lo = mid
        else:
            hi = mid
    return lo


def sweep_solid(poly, cs, pose, displacement):
    """Exact union of translated prisms, preserving holes and concavities."""
    delta = np.linalg.solve(pose[:3, :3], displacement)
    if np.linalg.norm(delta[:2]) < 1e-10:
        return solid(cs, 2 + abs(delta[2]), -1 + min(0, delta[2])).transform(pose[:3])
    if abs(delta[2]) < 1e-10:
        # Each edge sweeps a parallelogram. Union with the starting profile.
        strips = [poly]
        for ring in [poly.exterior, *poly.interiors]:
            pts = np.asarray(ring.coords)
            for a, b in zip(pts, pts[1:]):
                strip = sh.Polygon([a, b, b+delta[:2], a+delta[:2]])
                if strip.area > 1e-12:
                    strips.append(strip)
        swept = sh.union_all(strips)
        require(swept.is_valid and swept.geom_type == 'Polygon', 'invalid planar sweep')
        swept = sh.orient_polygons(swept)
        section = mf.CrossSection([np.array(r.coords)[:-1] for r in [swept.exterior, *swept.interiors]])
        return solid(section).transform(pose[:3])
    fragments = []
    for triangle in sh.constrained_delaunay_triangles(poly).geoms:
        xy = np.array(triangle.exterior.coords)[:-1]
        ends = np.vstack([np.c_[xy, np.full(3, z)] for z in [-1, 1]])
        fragments.append(mf.Manifold.hull_points(np.vstack([ends, ends+delta])))
    require(fragments, 'empty sweep')
    return mf.Manifold.batch_boolean(fragments, mf.OpType.Add).transform(pose[:3])


def check_insertions(cycle, profiles, sections, rest):
    """Bound the instantaneous maximum by the intersection of each swept interval.

    An envelope hit alone is not a collision verdict. Subdivide until a witness
    exceeds the volume limit or all interval upper bounds are safe. Unresolved
    intervals fail closed.
    """
    hits, unresolved = [], []
    checks = 0
    largest = 0.
    bounds = np.array([s.bounding_box() for s in rest])
    for slot, i in cycle.players.items():
        p = cycle.parts[i]
        ins = p['insert']
        pre = nx.ancestors(cycle.slots, slot)
        offset = -vector(ins['axis'], 3, unit=True) * number(ins['travel'])
        pose = matrix(p['M'])
        low = bounds[i, :3] + np.minimum(0, offset)
        high = bounds[i, 3:] + np.maximum(0, offset)
        candidates = np.where(np.all((bounds[:, :3] < high) & (bounds[:, 3:] > low), axis=1))[0]

        @lru_cache(maxsize=128)
        def envelope(width):
            return sweep_solid(profiles[i], sections[i], pose, offset*width)

        for j in candidates:
            other = cycle.parts[j]
            if other['role'] == 'player' and other['playerSlot'] not in pre:
                continue
            if not set(many(other.get('requiresSlot'))) <= pre:
                continue
            stack = [(0., 1., 0)]
            attempts = 0
            while stack:
                a, b, depth = stack.pop()
                upper = intersection(envelope(b-a).translate(offset*a), rest[j])
                checks += 1
                if upper <= LIMIT:
                    continue
                attempts += 1
                mid = (a+b)/2
                vol = intersection(rest[i].translate(offset*mid), rest[j])
                largest = max(largest, vol)
                if vol > LIMIT:
                    hits.append(dict(slot=slot, obstacle=other['name'], at_mm_from_seat=mid*ins['travel'],
                                     witness_mm3=vol))
                    break
                if depth >= 30 or attempts >= 8192:
                    unresolved.append([slot, other['name']])
                    break
                stack.extend([(a, mid, depth+1), (mid, b, depth+1)])
    return dict(passed=not hits and not unresolved, envelope_checks=checks,
                max_witness_mm3=largest, interference_count=len(hits), hits=hits, unresolved=unresolved)


def svg_rings(shape):
    path = svg.Path(shape)
    path.reify()
    for subpath in path.as_subpaths():
        points = []
        for cmd in subpath:
            if isinstance(cmd, (svg.Move, svg.Line, svg.Close)):
                points.append(tuple(cmd.end))
            else:
                # Curves are flattened after applying the full SVG transform.
                count = max(32, math.ceil(cmd.length(error=1e-6)/.05))
                require(count <= 200000, 'excessively long SVG curve')
                points.extend(tuple(cmd.point(i/count)) for i in range(1, count+1))
        require(len(points) >= 4 and math.dist(points[0], points[-1]) < 1e-6,
                f'open cut contour {shape.id}')
        points[-1] = points[0]
        poly = sh.Polygon(points)
        require(poly.is_valid and poly.area > 0, f'invalid SVG contour {shape.id}')
        yield poly


def inspect_svg(path, part_count):
    document = svg.SVG.parse(str(path), ppi=25.4, on_error='raise')
    cuts, labels = [], []
    for shape in document.elements():
        if not isinstance(shape, svg.Shape):
            continue
        if re.search(r'engrave|etch|score', str(shape.id), re.I):
            continue
        rings = sorted(svg_rings(shape), key=lambda p: -p.area)
        require(rings, 'empty SVG shape')
        # Even-depth subpaths are stock islands, odd-depth subpaths are holes.
        # Never XOR intersecting contours: that would erase the overlap evidence.
        parents = []
        for i, ring in enumerate(rings):
            parents.append(next((j for j in reversed(range(i))
                                 if rings[j].contains_properly(ring)), None))
        depths = []
        for i, ring in enumerate(rings):
            depths.append(0 if parents[i] is None else depths[parents[i]] + 1)
            if depths[i] % 2:
                continue
            piece = sh.Polygon(ring.exterior, [r.exterior for j, r in enumerate(rings) if parents[j] == i])
            require(piece.is_valid, 'crossing SVG holes')
            cuts.append(piece)
            labels.append(shape.id or str(len(cuts)))
    overlaps = []
    tree = sh.STRtree(cuts)
    for i, piece in enumerate(cuts):
        for j in tree.query(piece, predicate='intersects'):
            if j > i:
                area = piece.intersection(cuts[j]).area
                if area > 1e-9:
                    overlaps.append(dict(pair=[labels[i], labels[j]], area_mm2=area))
    return dict(passed=bool(cuts) and not overlaps and len(cuts) == part_count,
                cut_count=len(cuts), expected_count=part_count,
                svg_overlap_count=len(overlaps), overlaps=overlaps[:20])


def inventory(folder, names):
    sizes, errors = {}, {}
    for name in names:
        path = folder / (name+'.png')
        try:
            sizes[name] = read_png(path)
        except Exception as exc:
            errors[name] = 'missing' if not path.exists() else str(exc)
    return dict(passed=not errors, dimensions_px=sizes, errors=errors)


def failed(exc):
    return dict(passed=False, error=f'{type(exc).__name__}: {exc}')


def audit(root, key):
    folder = root/'public'/'puzzles'/key
    qa = root/'qa'/key/'round3'
    laser = root/'output'/'laser_sheets'/(key+'.svg')
    result = dict(id=key, passed=False, part_count=0, schema=dict(passed=False, errors=[]),
                  F5=inventory(qa, OVERLAYS), F6=inventory(qa, ANGLES))
    errors = result['schema']['errors']
    dimensions = None
    try:
        dimensions = read_png(folder/'contact.png')
        result['atlas_px'] = dimensions
    except Exception as exc:
        errors.append(f'contact.png: {exc}')
    parts = []
    try:
        raw = (folder/'blueprint.json').read_bytes()
        result['size_kb'] = len(raw)/1024
        bp = json.loads(raw, object_pairs_hook=unique_fields,
                        parse_constant=lambda s: number(float(s)))
        require(isinstance(bp['parts'], list) and bp['parts'], 'no parts')
        parts = bp['parts']
        result['part_count'] = len(parts)
        check_header(bp, key, dimensions, len(raw))
    except Exception as exc:
        errors.append(f'blueprint.json: {exc}')
    try:
        nesting = inspect_svg(laser, len(parts))
    except Exception as exc:
        nesting = failed(exc)

    profiles, names = [], set()
    for i, p in enumerate(parts):
        try:
            profiles.append(profile(p))
            check_part(p, bp['kinematics']['drivers'], dimensions)
            require(p['name'] not in names, f"duplicate name {p['name']}")
            names.add(p['name'])
        except Exception as exc:
            errors.append(f'part {i}: {exc}')
    cycle = None
    try:
        require(parts and len(profiles) == len(parts), 'invalid or missing profiles')
        cycle = Cycle(bp)
        sections = [mf.CrossSection([np.asarray(r)[:-1] for r in p['loops']]) for p in parts]
        rest = [solid(cs).transform(matrix(p['M'])[:3]) for p, cs in zip(parts, sections)]
        for s, poly in zip(rest, profiles):
            require(s.status() == mf.Error.NoError and math.isclose(
                s.volume(), poly.area*2, rel_tol=2e-5, abs_tol=1e-6), 'solid volume mismatch')
    except Exception as exc:
        errors.append(f'geometry/kinematics: {exc}')
        cycle = None
    result['schema']['passed'] = not errors
    try:
        require(cycle, 'invalid or missing geometry/kinematics')
        result['F1'], result['F2'], graphs, anchor = inspect_cycle(cycle, rest)
        result['F3'] = perturb(cycle, graphs, anchor)
    except Exception as exc:
        for code in ('F1', 'F2', 'F3'):
            result.setdefault(code, failed(exc))
    try:
        require(cycle, 'invalid or missing geometry/kinematics')
        insertion = check_insertions(cycle, profiles, sections, rest)
    except Exception as exc:
        insertion = failed(exc)
    try:
        require(parts and len(profiles) == len(parts), 'invalid or missing profiles')
        widths = [wall_bound(p) for p in profiles]
        wall = dict(passed=min(widths) >= WALL-1e-8, min_wall_mm=min(widths),
                    bound_capped_at_mm=WALL, thin_parts=[
                        dict(name=p['name'], width_mm=w) for p, w in zip(parts, widths) if w < WALL-1e-8])
    except Exception as exc:
        wall = failed(exc)
    stock_ok = bool(parts and bp.get('stockMm') == 2 and bp.get('units') == 'mm'
                    and all(isinstance(p, dict) and p.get('thickness') == 2 for p in parts))
    result['F4'] = dict(passed=all(d['passed'] for d in (wall, insertion, nesting)) and stock_ok,
                        stock_ok=stock_ok, wall=wall, insertion=insertion, svg=nesting)
    result['passed'] = all(result[k]['passed'] for k in GATES)
    return result


GATES = ['schema', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6']


def report(root, results):
    destination = root/'qa'
    destination.mkdir(parents=True, exist_ok=True)
    count = sum(r['passed'] for r in results)
    payload = dict(puzzles=results, total=len(results), passed=count, failed=len(results)-count,
                   thresholds=dict(phases=PHASES, max_vol_mm3=LIMIT, gap_mm=GAP, wall_mm=WALL),
                   inventory_only=['F5', 'F6'])
    (destination/'TOURNAMENT_AUDIT.json').write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, allow_nan=False)+'\n', encoding='utf-8')
    lines = ['# Birch tournament audit', '',
             f'**{count} of {len(results)} cartridges passed.** [Machine-readable results](TOURNAMENT_AUDIT.json)',
             '', '| Cartridge | Parts | KiB | Schema | F1 | F2 | F3 | F4 | F5 inventory | F6 inventory |',
             '|---|---:|---:|---|---|---|---|---|---|---|']
    for r in results:
        status = ' | '.join('PASS' if r[k]['passed'] else 'FAIL' for k in GATES)
        lines.append(f"| [{r['id']}](../public/puzzles/{quote(r['id'])}/blueprint.json) | "
                     f"{r['part_count']} | {r.get('size_kb', 0):.3f} | {status} |")
    lines.extend(['', 'F1 tests 72 phases at ≤ 0.00008 mm³. F2 requires a path to the root at ≤ 0.12 mm in every phase. '
                  'F3 measures gated or contact-dependent motion loss, without simulating forces. '
                  'F4 reports a wall lower bound capped at 1.5 mm and checks continuous insertion and sheet nesting.',
                  '', 'F5 and F6 verify PNG decoding and dimensions only. Visual fidelity, physical laser cutting, '
                  'glue strength and friction remain untested.'])
    for r in results:
        key = quote(r['id'])
        f1, f2, f3, f4 = (r[k] for k in ('F1', 'F2', 'F3', 'F4'))
        lines.extend(['', f"## {r['id']}", '',
                      f'[Blueprint](../public/puzzles/{key}/blueprint.json) · '
                      f'[Contact atlas](../public/puzzles/{key}/contact.png) · '
                      f'[Laser sheet](../output/laser_sheets/{key}.svg)', ''])
        for err in r['schema']['errors']:
            lines.append(f'- Schema — {err}')
        for label, gate in zip(('F1', 'F2', 'F3', 'Wall', 'Insertion', 'SVG'),
                               (f1, f2, f3, f4['wall'], f4['insertion'], f4['svg'])):
            if 'error' in gate:
                lines.append(f"- {label} — {gate['error']}")
        if 'max_vol_mm3' in f1:
            lines.append(f"- F1 — {f1['collision_pairs']} colliding pairs, peak {f1['max_vol_mm3']:.9g} mm³")
            for ex in f1['examples'][:3]:
                lines.append(f"  - {' / '.join(ex['pair'])} at phase {ex['phase']}")
            lines.append(f"- F2 — {f2['unseated_count']} unseated parts, {f2['unseated_components']} disconnected components")
            if f2['unseated']:
                lines.append("  - " + ', '.join(f2['unseated'][:10]))
        if 'tests' in f3:
            lines.append(f"- F3 — {f3['passed_slots']}/{f3['players']} slots changed output or support")
            for test in f3['tests']:
                if not test['passed']:
                    lines.append(f"  - Slot {test['slot']} failed")
        if not f4['stock_ok']:
            lines.append('- F4 — missing or invalid 2 mm stock')
        if 'min_wall_mm' in f4['wall']:
            wall = f4['wall']
            lines.append(f"- F4 — {wall['min_wall_mm']:.6g} mm wall bound, {len(wall['thin_parts'])} thin parts")
            for item in wall['thin_parts'][:5]:
                lines.append(f"  - {item['name']} ({item['width_mm']:.6g} mm)")
        if 'hits' in f4['insertion']:
            ins = f4['insertion']
            lines.append(f"- Insertion — {len(ins['hits'])} obstructions, {len(ins['unresolved'])} unresolved intervals")
            for hit in ins['hits'][:5]:
                lines.append(f"  - Slot {hit['slot']} / {hit['obstacle']} at "
                             f"{hit['at_mm_from_seat']:.6g} mm from seat ({hit['witness_mm3']:.6g} mm³)")
        if 'cut_count' in f4['svg']:
            sheet = f4['svg']
            lines.append(f"- SVG — {sheet['cut_count']}/{r['part_count']} cuts, {sheet['svg_overlap_count']} overlaps")
        for gate in ['F5', 'F6']:
            images = r[gate]
            links = [f'[{name}]({key}/round3/{name}.png) {w}×{h}' for name, (w, h) in images['dimensions_px'].items()]
            links.extend(f'{name} ({err})' for name, err in images['errors'].items())
            lines.append(f"- {gate} — " + ' · '.join(links))
    (destination/'TOURNAMENT_REPORT.md').write_text('\n'.join(lines)+'\n', encoding='utf-8')


def summary(r):
    f4 = r['F4']
    print(r['id'], 'PASS' if r['passed'] else 'FAIL', 'parts', r['part_count'],
          'failures', [k for k in GATES if not r[k]['passed']],
          'peak_mm3', r['F1'].get('max_vol_mm3'), 'floating', r['F2'].get('unseated_count'),
          'slots', r['F3'].get('passed_slots'), '/', r['F3'].get('players'),
          'wall_mm', f4['wall'].get('min_wall_mm'), 'sweep_hits', f4['insertion'].get('interference_count'),
          'svg_overlaps', f4['svg'].get('svg_overlap_count'),
          'pngs', sum(len(r[g]['dimensions_px']) for g in ['F5', 'F6']), flush=True)


def bench():
    import runpy
    suite = runpy.run_path(str(BENCH/'fixtures.py'))
    results = []
    for key in ['pass_fixture', 'rigged_fail_fixture']:
        root = BENCH/key
        suite['generate'](root, key)
        r = audit(root, key)
        summary(r)
        results.append(r)
        (root/'audit.json').write_text(json.dumps(r, indent=2, allow_nan=False)+'\n', encoding='utf-8')
    suite['verify'](*results, globals())
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bench-only', action='store_true', help='generate and test isolated synthetic cartridges')
    if parser.parse_args().bench_only:
        return bench()
    results = []
    for path in sorted((ROOT/'public'/'puzzles').glob('*/blueprint.json')):
        r = audit(ROOT, path.parent.name)
        summary(r)
        results.append(r)
    report(ROOT, results)
    print(f"{sum(r['passed'] for r in results)}/{len(results)} passed")
    return 0 if results and all(r['passed'] for r in results) else 1


if __name__ == '__main__':
    sys.exit(main())
