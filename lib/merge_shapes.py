"""Read an SVG with overlapping shapes merged, as input for vpype.

A design tool shows overlapping shapes of one colour as a single surface, but
the plotter would cut every outline, right through the middle of that surface.
This merges them into the outline that is actually visible.

Run by `vpype script`, inside vpype's own Python. That is why this file, unlike
the others in lib/, may use shapely. The SVG is named in PLOT_INPUT.
"""
from __future__ import annotations

import io
import os
import xml.etree.ElementTree as ET

import numpy as np
import vpype as vp
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union

PX_PER_MM = 96 / 25.4
QUANTIZATION = 0.1 * PX_PER_MM    # the default of vpype's own read command
CLOSED_TOLERANCE = 0.1 * PX_PER_MM
# Slivers where outlines nearly coincide. No blade can cut these.
MIN_AREA = 0.01 * PX_PER_MM ** 2

SHAPE_ID = "data-plot-shape"


def read_shapes(path: str):
    """Yield the fill, the fill rule and the lines of every shape in the SVG."""
    tree = ET.parse(path)
    # vpype groups geometry by attribute, so a unique one keeps shapes apart.
    for number, element in enumerate(tree.iter()):
        element.set(SHAPE_ID, str(number))
    svg = io.StringIO(ET.tostring(tree.getroot(), encoding="unicode"))
    document = vp.read_svg_by_attributes(svg, [SHAPE_ID], QUANTIZATION)
    for layer in document.layers.values():
        # Whatever equals the value of the whole document is only listed there.
        style = {**document.metadata, **layer.metadata}
        yield (str(style.get("svg_fill", "black")).strip().lower(),
               str(style.get("svg_fill-rule", "nonzero")).strip().lower(),
               list(layer))


def winding(ring: np.ndarray, x: float, y: float) -> int:
    """How often the closed ring runs around the point."""
    a, b = ring[:-1], ring[1:]
    side = (b.real - a.real) * (y - a.imag) - (x - a.real) * (b.imag - a.imag)
    up = (a.imag <= y) & (b.imag > y) & (side > 0)
    down = (a.imag > y) & (b.imag <= y) & (side < 0)
    return int(up.sum()) - int(down.sum())


def surface(rings: list[np.ndarray], fill_rule: str):
    """The area a browser would fill for these rings."""
    edges = unary_union([LineString(np.column_stack((r.real, r.imag))) for r in rings])
    faces = []
    for face in polygonize(edges):
        point = face.representative_point()
        turns = [winding(ring, point.x, point.y) for ring in rings]
        filled = sum(map(abs, turns)) % 2 if fill_rule == "evenodd" else sum(turns)
        if filled:
            faces.append(face)
    return unary_union(faces)


def polygons(area) -> list[Polygon]:
    parts = getattr(area, "geoms", [area])
    return [p for p in parts if isinstance(p, Polygon) and p.area >= MIN_AREA]


def to_complex(ring) -> np.ndarray:
    """vpype's own notation for a line: x + iy."""
    points = np.array(ring.coords)
    return points[:, 0] + 1j * points[:, 1]


def merge(shapes: list[tuple[str, object]]) -> list[np.ndarray]:
    """Outlines of the merged shapes, given as (fill, area)."""
    # A shape lying completely on one of another colour is visible as its own
    # shape, like a white dot on a red star. The same goes for plain outlines.
    def is_on_top(index: int) -> bool:
        fill, area = shapes[index]
        return any(
            (fill != other_fill or fill == "none")
            and other.area > area.area and other.contains(area)
            for other_fill, other in shapes)

    on_top = [is_on_top(i) for i in range(len(shapes))]
    outlines = []
    for polygon in polygons(unary_union(
            [area for (_, area), top in zip(shapes, on_top) if not top])):
        holes = [r for r in polygon.interiors if Polygon(r).area >= MIN_AREA]
        outlines += [to_complex(ring) for ring in (*holes, polygon.exterior)]
    inner = [shape for shape, top in zip(shapes, on_top) if top]
    return outlines + (merge(inner) if inner else [])


def generate() -> list[np.ndarray]:
    lines: list[np.ndarray] = []
    shapes = []
    for fill, fill_rule, paths in read_shapes(os.environ["PLOT_INPUT"]):
        rings = []
        for path in paths:
            if len(path) > 3 and abs(path[0] - path[-1]) <= CLOSED_TOLERANCE:
                rings.append(np.append(path[:-1], path[0]))
            else:
                lines.append(path)
        area = surface(rings, fill_rule) if rings else None
        if area is not None and not area.is_empty:
            shapes.append((fill, area))
    return lines + (merge(shapes) if shapes else [])
