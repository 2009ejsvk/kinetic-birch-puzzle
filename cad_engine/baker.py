"""Directional contact, edge distance and warm cavity light in a top-left atlas."""
import math
import cv2
import numpy as np
from PIL import Image


def bake(spec, path, pitch=.4, cell=.75):
    charts = []
    for part in spec['parts']:
        step = part.get('chartPitch', pitch)
        xy = np.asarray(part['loops'][0])
        lo = np.floor(xy.min(0)-step*2)
        w, h = np.ceil((xy.max(0)+step*2-lo)/step).astype(int)+1
        charts.append((int(w), int(h), lo, step, part))
    area = sum((2*w+2)*h for w, h, *_ in charts)
    width = max(max(2*w+2 for w, *_ in charts), min(8192, 256*math.ceil(math.sqrt(area)/256)))
    x = y = row = 0
    points = []
    for w, h, lo, step, part in sorted(charts, key=lambda c: -c[1]):
        if x+2*w+2 > width:
            x, y, row = 0, y+row, 0
        part['uvChart'] = [x, y, w, h, lo.tolist(), step]
        x += 2*w+2
        row = max(row, h)
        M = np.asarray(part['M'])
        for side in [-1, 1]:
            points.append(np.asarray(part['loops'][0]) @ M[:3, :2].T+M[:3, 3]+side*M[:3, 2])
    atlas = np.zeros((y+row, width, 3), np.uint8)
    pts = np.concatenate(points)
    origin = pts.min(0)-26
    shape = np.ceil((pts.max(0)+26-origin)/cell).astype(int)
    vol = np.zeros(shape, dtype=np.uint8)
    def samples(part):
        _, _, w, h, lo, pitch = part['uvChart']
        mask = np.zeros((h, w), np.uint8)
        cv2.fillPoly(mask, [np.rint((np.array(loop)-lo)/pitch).astype(np.int32) for loop in part['loops']], 1)
        j, i = np.nonzero(mask)
        m = np.asarray(part['M'], np.float32)
        world = (np.c_[i, j]*pitch+lo) @ m[:3, :2].T + m[:3, 3]
        return mask, j, i, m, world.astype(np.float32)
    for part in spec['parts']:
        _, _, _, m, p = samples(part)
        for d in np.linspace(-.96, .96, 1+math.ceil(2/cell)):
            idx = np.rint((p+d*m[:3, 2]-origin)/cell).astype(np.int32)
            vol[tuple(idx.T)] = 1
    strides = np.asarray(vol.strides)
    volume = vol.ravel()
    lights = spec.get('theme', {}).get('lanternLights', [])
    for part in spec['parts']:
        x, y, w, h, _, step = part['uvChart']
        mask, j, i, m, p = samples(part)
        dist = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
        edge = np.clip((dist-.55)*step/.8, 0, 1)
        for face, sign in enumerate([-1, 1]):
            tile = atlas[y:y+h, x+face*(w+2):x+face*(w+2)+w]
            n = m[:, 2][:3]*sign
            base = np.rint((p+n*(1+cell*.86)-origin)/cell).astype(np.int32) @ strides
            occlusion = np.zeros(len(i), np.float32)
            for ray in range(16):
                a = math.pi*(3-math.sqrt(5))*ray
                z = math.sqrt((ray+.5)/16)
                r = math.sqrt(1-z*z)
                direction = m[:3, :3] @ [r*math.cos(a), r*math.sin(a), z*sign]
                occ = np.zeros(len(i), np.float32)
                for d, weight in [(1., 1.), (2.3, .97), (4., .84), (6.5, .69), (10., .54), (15., .38), (21., .2)]:
                    offset = np.rint(direction*d/cell).astype(int) @ strides
                    np.maximum(occ, volume[base+offset]*np.float32(weight), out=occ)
                occlusion += occ/16
            warm = np.zeros(len(i))
            for light in lights:
                delta = light['pos']-p-n
                distance = np.linalg.norm(delta, axis=1)
                cosine = np.clip(delta @ n/(distance+.01), 0, 1)
                falloff = np.clip(1-distance/light.get('distance', 100), 0, 1)**2
                warm += (.21+.79*cosine)*light.get('intensity', 1)*.55*falloff*(1-.43*occlusion)
            if part['material'] == 'emissive_lantern':
                warm[:] = 1
            tile[j, i, 0] = np.rint(255*(1-.76*occlusion))
            tile[:, :, 1] = np.rint(255*edge)
            tile[j, i, 2] = np.rint(255*np.minimum(warm, 1))
            for ch in (0, 2):
                channel = tile[:, :, ch]
                channel[mask == 0] = cv2.dilate(channel, np.ones((3, 3), np.uint8))[mask == 0]
    Image.fromarray(atlas).save(path)
    spec['atlas'] = dict(image=path.name, size=[width, atlas.shape[0]], pitch=pitch)
    return spec['atlas']
