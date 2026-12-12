"""Orthographic CAD overlays on externally supplied, calibrated reference views."""
import json
import cv2
import numpy as np
from PIL import Image


def project(bp, view, shape):
    """view.basis = world directions of screen right and up. origin is in pixels."""
    basis = np.array(view['basis'], float)
    origin = view['origin']
    mask = np.zeros(shape, 'uint8')
    for part in bp['parts']:
        m = np.asarray(part['M'])
        a = basis @ m[:3]/view['mm_per_px']
        def pixels(loop, z):
            p = np.array(loop) @ a[:, :2].T + a[:, 2]*z + a[:, 3]
            return np.rint(origin+p*[1, -1]).astype('int32')
        sides = [[pixels(loop, z) for loop in part['loops']] for z in (-1, 1)]
        for contours in sides:
            cv2.fillPoly(mask, contours, 255)
        for back, front in zip(*sides):
            for i in range(len(back)-1):
                cv2.fillConvexPoly(mask, np.array([back[i], back[i+1], front[i+1], front[i]]), 255)
    return mask


def overlay(bp, concepts, qa):
    if callable(concepts):
        concepts = concepts(qa)
    summary = {}
    for name, view in concepts.items():
        ref = Image.open(view['path']).convert('RGB')
        mask = project(bp, view, (ref.height, ref.width)) > 0
        cad = np.full((ref.height, ref.width, 3), 255, np.uint8)
        cad[mask] = (16, 133, 162)
        Image.blend(ref, Image.fromarray(cad), .5).save(qa/f'overlay_{name}.png')
        item = dict(reference=str(view['path']), opacity=.5, cad_pixels=int(mask.sum()),
                    source=view.get('source', 'external'))
        if 'threshold' in view:
            target = np.asarray(ref.convert('L')) < view['threshold']
            item['silhouette_iou'] = float((target & mask).sum()/(target | mask).sum())
        summary[name] = item
    (qa/'alignment.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
    return summary

