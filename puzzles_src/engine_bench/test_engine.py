"""Regression checks for geometry failures that must remain observable."""
import json
from pathlib import Path
import unittest
from math import pi
import numpy as np
from shapely.affinity import rotate, translate
from cad_engine import gear, internal_gear, pose, rect, rings
from cad_engine.notch import solid, machine
from cad_engine.motion import driver_fn, Motion
from cad_engine.falsifier import survey, swept, web, visual
from cad_engine.compiler import normalize


class EngineTests(unittest.TestCase):
    def test_internal_mesh(self):
        a = internal_gear(40, 2)
        b = gear(16, 2, 2)
        for phase in range(72):
            ring = rotate(a, phase*5*16/40, origin=(0, 0))
            pinion = translate(rotate(b, phase*5, origin=(0, 0)), 24, 0)
            self.assertEqual(ring.intersection(pinion).area, 0)

    def test_crossing_and_locked(self):
        bp = normalize(dict(id='test', parts=[
            dict(name='gear', poly=rect(30, 8)),
            dict(name='pivot', poly=rect(30, 8), M=pose(angle=pi/2, axis=(0, 1, 0)))]))
        self.assertTrue(machine(bp)['unresolved'])
        self.assertEqual(survey(bp, Motion(bp))[0]['unresolved_pairs'], 1)
        for p, name in zip(bp['parts'], ['a', 'b']):
            p['name'] = name
        self.assertEqual(machine(bp)['cuts'][0]['method'], 'opposing')
        self.assertEqual(survey(bp, Motion(bp))[0]['max_vol_mm3'], 0)
        bp['parts'][1]['M'] = pose(x=80)
        self.assertEqual(survey(bp, Motion(bp))[1]['unseated_count'], 1)

    def test_slide(self):
        p = dict(loops=rings(rect(5, 5)), M=pose())
        block = solid(p).translate((4, 0, 4))
        self.assertEqual((block ^ solid(p)).volume(), 0)
        self.assertGreater((block ^ swept(p, np.array([8, 0, 8]))).volume(), 0)
        self.assertLess(web(rect(21, 10)-rect(19, 6)), 1.5)

    def test_rest_pose(self):
        for d in [dict(type='fixed'), dict(type='rotate', origin=[3, 4, 5]),
                  dict(type='oscillate', phase=.6, amplitude=.3),
                  dict(type='keyframes', frames=[pose(3, 4, 0), pose(5, 4, 0, .3)])]:
            f = driver_fn(d)
            self.assertTrue(np.allclose(f(0), np.eye(4)))
            self.assertTrue(np.allclose(f(1), np.eye(4)))

    def test_stale_review(self):
        qa = Path('qa/engine_bench/round3')
        bp = json.loads((qa/'blueprint.json').read_bytes())
        self.assertTrue(visual(qa, bp)[1]['pass'])
        bp['parts'][0]['M'][0][3] += 10
        self.assertFalse(visual(qa, bp)[1]['pass'])


if __name__ == '__main__':
    unittest.main()
