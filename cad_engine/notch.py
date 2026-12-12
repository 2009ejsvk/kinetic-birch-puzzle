"""Planar mortises from projected, world-space Boolean intersections."""
import re
import manifold3d as mf
import numpy as np
from shapely import Polygon
from .motion import Motion
from .primitives import rings

TOL = .00008
PHASES = 72


def solid(part):
    depth = part.get('thickness', 2.)
    return mf.CrossSection(part['loops'], mf.FillRule.EvenOdd).extrude(depth).translate((0, 0, -depth/2))


def pairs(bounds, margin=0):
    b = np.asarray(bounds)
    order = np.argsort(b[:, 0])
    for idx, i in enumerate(order):
        for j in order[idx+1:]:
            if b[j, 0] > b[i, 3]+margin:
                break
            if all(b[i, k] <= b[j, k+3]+margin and b[j, k] <= b[i, k+3]+margin for k in (1, 2)):
                yield min(i, j), max(i, j)


def protected(p):
    return p.get('critical') or p.get('locked') or p['driver'] != 'fixed' or p.get('role') == 'player' or re.search(
        'gear|wheel|shaft|pinion|tooth|pivot|journal|bearing|spindle|ratchet|axle|annulus|sprocket', p['name'], re.I)


def subtract(p, M, shared, gap):
    local = shared.transform(np.linalg.inv(M)[:3]).project()
    profile = Polygon()
    for contour in local.to_polygons():
        if len(contour) >= 3:
            profile ^= Polygon(contour).buffer(0)
    candidate = p-profile.buffer(gap, quad_segs=2)
    if (candidate.geom_type == 'Polygon' and candidate.is_valid and
            p.area*.55 < candidate.area < p.area and candidate.buffer(-.749).geom_type == 'Polygon'
            and not candidate.buffer(-.749).is_empty):
        return candidate


def machine(spec, gap=.035):
    parts = spec['parts']
    drive = Motion(spec)
    cuts, unresolved = [], set()
    solids = [solid(p) for p in parts]
    polys = [Polygon(p['loops'][0], p['loops'][1:]) for p in parts]
    for phase in range(PHASES):
        M = drive.poses(phase/PHASES)
        mesh = [s.transform(m[:3]) for s, m in zip(solids, M)]
        for i, j in pairs([s.bounding_box() for s in mesh], -1e-9):
            if phase and parts[i]['driver'] == parts[j]['driver']:
                continue
            shared = mesh[i] ^ mesh[j]
            if shared.volume() <= TOL:
                continue
            movable = [k for k in (i, j) if not protected(parts[k])]
            normal = np.cross(M[i][:3, 2], M[j][:3, 2])
            options = []
            if len(movable) == 2 and np.linalg.norm(normal) > .01:
                normal /= np.linalg.norm(normal)
                dot = shared.to_mesh64().vert_properties[:, :3] @ normal
                halves = shared.split_by_plane(normal, (min(dot)+max(dot))/2)
                for a, b in (halves, halves[::-1]):
                    options.append([(i, a), (j, b)])
            options.extend([(k, shared)] for k in movable)
            possible = []
            for option in options:
                changes = [(k, subtract(polys[k], M[k], hit, gap)) for k, hit in option]
                if all(q is not None for k, q in changes):
                    possible.append((len(changes), sum(1-q.area/polys[k].area for k, q in changes), changes))
            if not possible:
                unresolved.add((parts[i]['name'], parts[j]['name']))
                continue
            count, _, selected = min(possible, key=lambda x: (-x[0], x[1]))
            for k, q in selected:
                parts[k]['loops'] = rings(q)
                polys[k] = Polygon(parts[k]['loops'][0], parts[k]['loops'][1:])
                solids[k] = solid(parts[k])
                mesh[k] = solids[k].transform(M[k][:3])
            cuts.append(dict(phase=phase, pair=[parts[i]['name'], parts[j]['name']],
                             method='opposing' if count == 2 else 'through'))
    return dict(phases=PHASES, cuts=cuts, unresolved=sorted(unresolved))

