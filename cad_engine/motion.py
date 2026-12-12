"""Driver transforms are world-space displacements from the assembled rest pose."""
from functools import lru_cache
from math import sin, tau
import numpy as np
from scipy.spatial.transform import Rotation, Slerp
from .primitives import pose


def as_list(x):
    return [] if x is None else x if isinstance(x, list) else [x]


def gates(spec):
    g = {k: set(as_list(v.get('requiresSlot'))) for k, v in spec['kinematics']['drivers'].items()}
    for part in spec['parts']:
        if part.get('role') == 'player':
            for driver in as_list(part['insert'].get('causesDriver')):
                g[driver].add(part['playerSlot'])
    return g


def driver_fn(d):
    kind = d['type']
    if kind == 'fixed':
        return lambda p: np.eye(4)
    if kind == 'keyframes':
        frames = d.get('frames', d.get('keyframes'))
        t, matrices = zip(*[(f.get('p', f.get('t', i/len(frames))), f['M'])
                             if isinstance(f, dict) else (i/len(frames), f)
                             for i, f in enumerate(frames)])
        a = np.asarray(matrices, float).reshape(-1, 4, 4)
        if t[0] != 0 or t[-1] > 1 or (t[-1] == 1 and not np.allclose(a[-1], a[0])):
            raise ValueError("Cyclic keyframes require matching endpoints and phase zero")
        if t[-1] < 1:
            t = (*t, 1.)
            a = np.concatenate((a, a[:1]))
        rot = Slerp(t, Rotation.from_matrix(a[:, :3, :3]))
        inv = np.linalg.inv(a[0])
        def sample(p):
            p %= 1
            m = np.eye(4)
            m[:3, :3] = rot(p).as_matrix()
            m[:3, 3] = [np.interp(p, t, c) for c in a[:, :3, 3].T]
            return m @ inv
        return sample
    if kind not in ('oscillate', 'rotate'):
        raise ValueError(kind)
    origin = np.asarray(d.get('origin', [0, 0, 0]))
    axis = d.get('axis', [0, 0, 1])
    def sample(p):
        angle = tau*p*d.get('ratio', d.get('frequency', 1))
        if kind == 'oscillate':
            phase = d.get('phase', 0)
            angle = d.get('amplitude', d.get('amp', 1))*(sin(angle+phase)-sin(phase))
        return pose(*origin, angle, axis) @ pose(*-origin)
    return sample


class Motion:
    def __init__(self, spec):
        self.parts = spec['parts']
        self.defs = spec['kinematics']['drivers']
        self.fn = {k: driver_fn(v) for k, v in self.defs.items()}
        self.required = gates(spec)
        self.period = spec['kinematics'].get('period', 1)
        self.deps = {p['playerSlot']: p['insert'].get('dependsOn', []) for p in self.parts if p.get('role') == 'player'}

    def at(self, phase, missing=None):
        @lru_cache(None)
        def seated(k):
            return k != missing and all(seated(j) for j in self.deps[k])
        @lru_cache(None)
        def active(k):
            d = self.defs[k]
            return all(seated(j) for j in self.required[k]) and all(
                active(j) for j in as_list(d.get('requiresDriver', d.get('parent'))))
        @lru_cache(None)
        def matrix(k):
            if not active(k):
                return np.eye(4)
            d = self.defs[k]
            m = self.fn[k](phase*self.period)
            return matrix(d['parent']) @ m if d.get('parent') else m
        return {k: matrix(k) for k in self.defs}

    def poses(self, phase):
        transforms = self.at(phase)
        return [transforms[p['driver']] @ p['M'] for p in self.parts]

