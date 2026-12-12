"""Millimetre stock profiles. Angles in radians, rigid poses in Y-up world space."""
from math import acos, atan2, cos, pi, sin, sqrt, tan, tau
import cv2
import numpy as np
from scipy.spatial.transform import Rotation
from shapely import Polygon, Point, LineString, box, unary_union, orient_polygons
from shapely.affinity import rotate, translate


def pose(x=0, y=0, z=0, angle=0, axis=(0, 0, 1)):
    m = np.eye(4)
    m[:3, :3] = Rotation.from_rotvec(angle*np.asarray(axis)/np.linalg.norm(axis)).as_matrix()
    m[:3, 3] = x, y, z
    return m


def rings(poly, decimals=4):
    if not isinstance(poly, Polygon) or poly.is_empty or not poly.is_valid:
        raise ValueError("Expected one valid connected plate")
    p = orient_polygons(poly)
    return [np.round(r.coords, decimals).tolist() for r in [p.exterior, *p.interiors]]


def circle(r, x=0, y=0, n=64):
    return Point(x, y).buffer(r, quad_segs=max(3, n//4))


def rect(w, h, x=0, y=0):
    return box(x-w/2, y-h/2, x+w/2, y+h/2)


def rounded_tab(w, h, radius=.7, x=0, y=0):
    radius = min(radius, min(w, h)/2-1e-5)
    return rect(w-2*radius, h-2*radius, x, y).buffer(radius, quad_segs=5)


def mortise(w, h, x=0, y=0, clearance=.06):
    return rect(w+2*clearance, h+2*clearance, x, y)


def shaft(size, square=False):
    return rect(size, size) if square else circle(size/2)


def keyhole(radius, width, depth):
    return circle(radius) | rect(width, radius+depth, 0, (radius+depth)/2)


def fingers(length, count, depth=2., clearance=.04, complement=False):
    """Alternate tenons on [0, length], baseline y=0. Union with panel."""
    p = length/count
    return unary_union([box(i*p+clearance, 0, (i+1)*p-clearance, depth)
                        for i in range(int(complement), count, 2)])


def linkage(length, width, bore):
    return LineString([(0, 0), (0, length)]).buffer(width/2) - circle(bore) - circle(bore, 0, length)


def airfoil(chord, thickness=.15, camber=.025, samples=64):
    """Closed trailing edge NACA-style rib with cosine-spaced stations."""
    x = (1-np.cos(np.linspace(0, pi, samples)))/2
    h = 5*thickness*(.2969*np.sqrt(x)-.126*x-.3516*x**2+.2843*x**3-.1036*x**4)
    y = 4*camber*x*(1-x)
    return Polygon(chord*np.vstack([np.c_[x, y+h], np.c_[x, y-h][-2:0:-1]]))


def vectorize(image, mm_per_px, origin=(0, 0), threshold=127, tolerance=.1, invert=False):
    """Extract all islands and holes, with pixel origin mapped to local (0,0)."""
    a = image if isinstance(image, np.ndarray) else cv2.imread(str(image), 0)
    if a is None:
        raise FileNotFoundError(str(image))
    if a.ndim == 3:
        a = cv2.cvtColor(a, cv2.COLOR_BGR2GRAY)
    mask = cv2.threshold(a, threshold, 255, cv2.THRESH_BINARY_INV if invert else cv2.THRESH_BINARY)[1]
    contours, tree = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    def path(i):
        return (contours[i][:, 0].astype(float)-origin)*[mm_per_px, -mm_per_px]
    result = []
    if tree is not None:
        for i, parent in enumerate(tree[0, :, 3]):
            if parent == -1 and len(contours[i]) >= 3:
                holes = [path(j) for j in np.where(tree[0, :, 3] == i)[0] if len(contours[j]) >= 3]
                p = Polygon(path(i), holes).buffer(0).simplify(tolerance)
                result.extend(p.geoms if hasattr(p, 'geoms') else [p])
    return sorted(result, key=lambda p: -p.area)


def pitch_radius(z, m):
    return m*z/2


def spokes(radius, hub, count=6, width=3):
    web = [circle(hub)]
    for a in np.arange(count)*tau/count:
        web.append(LineString([(0, 0), (radius*cos(a), radius*sin(a))]).buffer(width/2))
    return unary_union(web) & circle(radius, n=128)


def gear(z, m, bore=0, *, phase=0, pressure=20, backlash=.12, kerf=0,
         internal=False, rim=3, web=0, hub=6, width=3, samples=7):
    """Involute on the base circle, radial dedendum below it. Pressure in degrees.
    Backlash is total tangential play across two wheels. Kerf offsets laser centreline.
    For an annulus construct the conjugate tooth SPACE and subtract it from a blank.
    """
    alpha = pressure*pi/180
    r = pitch_radius(z, m)
    base = r*cos(alpha)
    root, tip = (r-m, r+1.25*m) if internal else (r-1.25*m, r+m)
    if z < 6 or m <= 0 or root <= 0:
        raise ValueError("Invalid gear dimensions")
    def half(rad):
        t = sqrt(max(0, (rad/base)**2-1))
        return pi/(2*z)+(1 if internal else -1)*backlash/(4*r)+tan(alpha)-alpha-(t-atan2(t, 1))
    if half(tip) <= 0 or half(root) >= pi/z:
        raise ValueError("Tooth crosses adjacent flank")
    def polar(rad, a):
        return rad*cos(a), rad*sin(a)
    radii = np.linspace(max(base, root), tip, samples)
    if base > root:
        radii = np.r_[root, radii]
    pts = []
    for a in phase+np.arange(z)*tau/z:
        pts.extend(polar(v, a-half(v)) for v in radii)
        pts.append(polar(tip, a))
        pts.extend(polar(v, a+half(v)) for v in radii[::-1])
        pts.append(polar(root, a+pi/z))
    p = Polygon(pts)
    if internal:
        p = circle(tip+rim, n=4*z*2)-p
    else:
        if web:
            rad = root-rim
            p -= circle(rad, n=128)-spokes(rad, hub, web, width)
        if bore:
            p -= bore if isinstance(bore, Polygon) else circle(bore)
    if not p.is_valid or not isinstance(p, Polygon):
        raise ValueError("Invalid gear web or bore")
    return p.buffer(kerf/2, join_style='mitre') if kerf else p


def internal_gear(z, m, **kwargs):
    return gear(z, m, internal=True, **kwargs)

