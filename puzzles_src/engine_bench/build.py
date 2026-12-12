"""The Astrarium. Two 20T spur wheels, a slotted escapement and a pierced vault."""
from math import pi, tau, sin, cos, atan2
import cv2
import numpy as np
from shapely import LineString, Polygon, box
from shapely.affinity import translate, rotate
from cad_engine import circle, gear, pose, rect, rounded_tab, vectorize


def star(x, y, r, n=6):
    return Polygon([(x+cos(t)*d, y+sin(t)*d) for j in range(n*2)
                    for t, d in [(j*pi/n+pi/2, r*(.48 if j%2 else 1))]])


def trace_star():
    # Independent high resolution rosette artwork, mapped at 40 pixels/mm.
    im = np.zeros((1001, 1001), np.uint8)
    pts = np.array(star(0, 0, 11, 8).exterior.coords)
    cv2.fillPoly(im, [np.rint(pts*[40, -40]+500).astype('int32')], 255)
    return vectorize(im, .025, (500, 500), tolerance=.1)[0]


def arch(r, y=4):
    return (box(-r, y, r, 72) | circle(r, 0, 72, 128)).simplify(.035)


def arc(r, x=0, y=0, a=0, b=tau, steps=48):
    return [[round(x+r*cos(t), 2), round(y+r*sin(t), 2)] for t in np.linspace(a, b, steps+1)]


def build(round_no=3):
    parts = []
    def add(name, poly, x=0, y=0, z=0, mat='birch', *, angle=0, axis=(0, 0, 1),
            driver='fixed', slot=None, owner=None, ink=None, **kwargs):
        p = dict(name=name, poly=poly, M=pose(x, y, z, angle, axis), driver=driver, material=mat,
                 engrave=ink or [], **kwargs)
        if slot:
            p.update(playerSlot=slot, insert=dict(axis=[0, 0, -1], travel=36,
                     dependsOn=list(range(1, slot)), causesDriver=driver, targetFocus=[x, y, z]))
        if owner:
            p['requiresSlot'] = owner
        parts.append(p)
    def pedestal(name, w, h, depth, mat):
        add(name, rounded_tab(w, depth, depth*.42), 0, h, 0, mat, angle=-pi/2, axis=(1, 0, 0))
    pedestal('plinth', 151, 1, 59, 'walnut')
    pedestal('step', 145, 3, 54, 'birch')
    front = arch(65) - translate(trace_star(), 0, 101)
    for s in (-1, 1):
        for y in (20, 40, 60):
            front -= star(51*s, y, 4)
    if round_no >= 2:
        for j in range(13):
            a = pi*(j+1)/14
            front -= star(55*cos(a), 72+55*sin(a), 4.1, 5)
        for s in (-1, 1):
            front -= circle(7, 38*s, 79)
        for x in (-27, 27):
            front -= circle(19, x, 39)-circle(6, x, 39)-rect(4, 39, x, 39)-rect(39, 4, x, 39)
    add('pierced vault', front, ink=[arc(60, 0, 72, 0, pi, 80)] if round_no >= 2 else [])
    for s in (-1, 1):
        cheek = box(-21, 4, 21, 69) | circle(21, 0, 69)
        if round_no >= 2:
            for a in (-12, 12):
                for y in (18, 37, 56, 72):
                    cheek -= star(a, y, 5, 5)
        add('cross brace '+str(s), cheek, 60*s, 0, 0, angle=pi/2, axis=(0, 1, 0))
    # A lantern sandwiched between pierced masks and edged with a walnut bezel.
    add('opal', circle(14), 0, 101, -2, 'emissive_lantern')
    add('rear lens', circle(17)-trace_star(), 0, 101, -4)
    for side in (-1, 1):
        add('bezel '+str(side), circle(17)-circle(14.06), 0, 101, 2*side, 'walnut')
    if round_no >= 2:
        for side in (-1, 1):
            for level, radius, mat in [(2, 65, 'walnut'), (4, 64, 'birch'), (6, 62, 'walnut')]:
                crown = (circle(radius, 0, 72, 128)-circle(radius-2.8, 0, 72, 128)) & box(-70, 91, 70, 145)
                add(f'archivolt {side} {level}', crown, z=side*level, mat=mat)
        for s in (-1, 1):
            for z in (-2, 2):
                add(f'lancet {s} {z}', circle(9)-circle(6), 38*s, 79, z, 'walnut')
    if round_no >= 3:
        for s in (-1, 1):
            for z in (-2, 2):
                for x in (45, 56):
                    add(f'pilaster {s} {z} {x}', rounded_tab(3, 64), s*x, 36, z, 'walnut')
                add(f'capital {s} {z}', rounded_tab(16, 4), s*50.5, 70, z)
            for z in (-10, 10):
                q = box(-9, 4, 9, 48) | circle(9, 0, 48)
                q -= rounded_tab(10, 24, 4, 0, 24)
                q -= star(0, 47, 5, 5)
                add(f'buttress {s} {z}', q, s*62, 0, z, angle=pi/2, axis=(0, 1, 0))
        for j in range(7):
            a = pi*(j+1)/8
            for s in (-1, 1):
                rosette = circle(4.6, n=28)-star(0, 0, 2.6, 5)
                add(f'keystone {s} {j}', rosette, 62*cos(a), 72+62*sin(a), s*8)
    # Laminate axle journals. The circular caps seat on the ends of the posts.
    for j, (x, y, top) in enumerate([(-27, 39, 8), (27, 39, 8), (27, 87, 12)]):
        for z in range(2, top+1, 2):
            rad = 3.1 if z == top else 5.7 if z == 2 else 4.2
            add(f'journal {j}-{z}', circle(rad, n=32), x, y, z, 'walnut')
        add(f'keeper {j}', circle(5, n=40), x, y, top+2, 'walnut', owner=j+1,
            ink=[arc(3.4), *([list(star(0, 0, 2.6).exterior.coords)] if round_no == 3 else [])])
    for slot, x, dr in [(1, -27, 'drive'), (2, 27, 'escape')]:
        wheel = gear(20, 2.7, 3.18, phase=0 if slot == 1 else pi/20, backlash=.14,
                     web=8 if round_no > 1 else 0, hub=7.4, rim=3.4, width=4, samples=7)
        add(dr+' wheel', wheel, x, 39, 8, driver=dr, slot=slot, critical=True,
            ink=[arc(21.95), arc(6)] if round_no >= 2 else [])
    for z in (10, 12):
        add(f'cam pin {z}', circle(1.93, n=36), 27, 48, z, 'walnut', driver='escape', owner=2)
    rocker = LineString([(0, -58), (0, 13)]).buffer(5.1) | circle(8, 0, 14)
    rocker -= circle(3.18)
    rocker -= LineString([(0, -57.4), (0, -38.6)]).buffer(2.02)
    rocker -= star(0, 14, 5.4)
    if round_no >= 2:
        rocker -= rounded_tab(4.6, 23, 2, 0, -20.8)
    add('escapement', rocker, 27, 87, 12, driver='rocker', slot=3,
        ink=[arc(6.5, 0, 14)] if round_no == 3 else [])
    frames = []
    for t in np.arange(144)*tau/144:
        a = atan2(9*sin(t), 48-9*cos(t))
        frames.append(np.round(pose(27, 87, 0, a) @ pose(-27, -87, 0), 7))
    drivers = dict(fixed=dict(type='fixed'),
                   drive=dict(type='rotate', origin=[-27, 39, 8], ratio=1, requiresSlot=1),
                   escape=dict(type='rotate', origin=[27, 39, 8], ratio=-1, requiresSlot=2, requiresDriver='drive'),
                   rocker=dict(type='keyframes', frames=frames, requiresSlot=3, requiresDriver='escape'))
    return dict(id='engine_bench', title='Astrarium', parts=parts,
                camera=dict(focus=[0, 68, 0], view=169, height=161, yaw=.34, elev=.19,
                            detail=dict(focus=[8, 47, 10], width=63, height=63, yaw=-.36, elev=.35)),
                theme=dict(bgTop='#dfc6ae', bgBottom='#c59e7c',
                           lanternLights=[dict(pos=[0, 101, 4], color='#ff9a32', intensity=2.2, distance=58)]),
                kinematics=dict(drivers=drivers, outputs=['rocker']))


def concepts(qa):
    # Dimensioned design elevations, independent of the compiled meshes.
    views = {}
    for name in ('front', 'side', 'hero'):
        im = np.full((1050, 1120, 3), 252, np.uint8)
        def px(x, y):
            return int(round(560+6*x)), int(round(960-6*y))
        def block(x, y, X, Y):
            cv2.rectangle(im, px(x, y), px(X, Y), (86, 102, 134), -1)
        def disk(x, y, r):
            cv2.circle(im, px(x, y), round(6*r), (86, 102, 134), -1)
        side = name == 'side'
        w = 29.5 if side else 75.5
        block(-w, 0, w, 4)
        if side:
            block(-21, 4, 21, 69)
            disk(0, 69, 21)
            block(-8, 69, 8, 137)
            block(-15, 35, -8, 107)
            block(-10, 9, -8, 68)
        else:
            r = 65 if name == 'front' else 62
            block(-r, 4, r, 72)
            disk(0, 72, r)
            cv2.polylines(im, [np.array([px(x, y) for x, y in arc(55, 0, 72, 0, pi)])], False, (215, 215, 215), 3)
            for x in [-27, 27]:
                cv2.circle(im, px(x, 39), 162, (220, 220, 220), 3)
            cv2.fillPoly(im, [np.array([px(x, y) for x, y in star(0, 101, 11, 8).exterior.coords])], (40, 165, 239))
        path = qa/f'design_{name}.png'
        cv2.imwrite(str(path), im)
        a = {'front':0, 'side':pi/2, 'hero':.34}[name]
        views[name] = dict(path=path, basis=[[cos(a), 0, -sin(a)], [0, 1, 0]], origin=[560, 960],
                           mm_per_px=1/6, threshold=241, source='dimensioned benchmark study, no approved pack')
    return views



