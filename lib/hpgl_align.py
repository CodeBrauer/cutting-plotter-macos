#!/usr/bin/env python3
"""Rotate, align and range-check HPGL for a roll-fed cutting plotter.

vpype emits HPGL in SVG orientation: X to the right, Y downwards. Roll-fed
cutters think differently -- X is the material feed, Y is the carriage axis,
which starts at zero on one side and grows towards the other.

This script rotates the geometry accordingly, moves it to the origin (so the
cut starts wherever the head currently sits) and verifies that nothing exceeds
the machine's cutting width. A crash into the end stop should fail on the
computer, not in the material.
"""
from __future__ import annotations

import argparse
import math
import re
import sys

DEFAULT_UNITS_PER_MM = 40.0   # 1016 dpi
DEFAULT_MAX_CROSSFEED = 24000  # 600 mm at 40 units/mm
SVG_USER_UNIT_DPI = 96.0      # what an SVG without physical units implies

# A drag knife trails behind the carriage and points wherever the last cut left
# it. One hairline cut at the origin turns the blade into the travel direction
# before the real job starts, so the first centimetre comes out clean. This is
# the same header the vendor software emits.
PRECUT = "PU0,0;PD1,1;PU0,0;"

# Exit code for a job written although it does not fit the material.
EXIT_OVERSIZE = 3

# The line through a weeding frame keeps this distance to the design. The vinyl
# in between tears easily, and the design itself is never nicked.
LINE_GAP_MM = 0.5
MIN_LINE_MM = 1.0
CLOSED_TOLERANCE_MM = 0.2

# Where the lines through a weeding frame go, besides positions in percent.
LINE_MIDDLE = "middle"
LINE_GAPS = "gaps"
MIN_STRIP_MM = 2.0
MIN_STRIP_SHARE = 1 / 3   # of the widest strip

# Commands that end a job. The weeding frame goes in front of them.
TRAILER = re.compile(r"(?:PU;|SP0;|IN;|\s)*$")

# A PU/PD command with its (possibly empty) coordinate list.
CMD = re.compile(r"(PU|PD)([0-9,\s.-]*)", re.IGNORECASE)

# Every absolute move. Unlike vpype, other software also puts coordinates in PA.
MOVE = re.compile(r"(?:PU|PD|PA)([0-9,\s.-]*)", re.IGNORECASE)


def rotate(x: float, y: float, deg: int) -> tuple[float, float]:
    """Rotate in SVG sense (x right, y down). A true rotation, never a mirror."""
    if deg == 0:
        return x, y
    if deg == 90:
        return y, -x
    if deg == 180:
        return -x, -y
    if deg == 270:
        return -y, x
    raise ValueError(f"rotation must be 0/90/180/270, got {deg}")


def parse_points(body: str) -> list[tuple[float, float]]:
    nums = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", body)]
    if len(nums) % 2:
        raise ValueError(f"odd number of coordinates in '{body[:40]}'")
    return list(zip(nums[::2], nums[1::2]))


def transform(text: str, deg: int, mirror: bool,
              scale: float = 1.0, margin: int = 0) -> tuple[str, dict]:
    """Align to the origin, leaving `margin` units free on every side."""
    # First pass: collect every point so we know the rotation and the offset.
    points: list[tuple[float, float]] = []
    for _, body in CMD.findall(text):
        points.extend(parse_points(body))
    if not points:
        raise SystemExit("No PU/PD coordinates found -- is this really HPGL?")

    # The SVG frame (x right, y down) and the machine frame (x feed, y growing
    # towards the left) have OPPOSITE handedness. Rotating alone therefore
    # always yields a mirror image, however correct the rotation itself is.
    # One axis must be flipped to compensate; -m cancels that flip, which is
    # exactly what heat transfer vinyl needs.
    flip = 1 if mirror else -1

    moved = [rotate(x, y, deg) for x, y in points]
    moved = [(x, flip * y) for x, y in moved]
    if scale != 1.0:
        moved = [(x * scale, y * scale) for x, y in moved]

    min_x = min(p[0] for p in moved)
    min_y = min(p[1] for p in moved)

    def fix(x: float, y: float) -> tuple[int, int]:
        nx, ny = rotate(x, y, deg)
        ny = flip * ny
        if scale != 1.0:
            nx, ny = nx * scale, ny * scale
        return round(nx - min_x) + margin, round(ny - min_y) + margin

    # Second pass: rewrite the commands in place.
    def repl(m: re.Match) -> str:
        cmd, body = m.group(1).upper(), m.group(2)
        pts = parse_points(body)
        if not pts:
            return cmd
        return cmd + ",".join(f"{a},{b}" for a, b in (fix(x, y) for x, y in pts))

    out = CMD.sub(repl, text)

    fixed = [fix(x, y) for x, y in points]
    stats = {
        "x_max": max(p[0] for p in fixed) + margin,
        "y_max": max(p[1] for p in fixed) + margin,
        "x_min": min(p[0] for p in fixed),
        "y_min": min(p[1] for p in fixed),
    }
    return out, stats


def cut_paths(text: str) -> list[tuple[list[tuple[float, float]], int]]:
    """Every connected blade-down path, including the point it starts from, and
    where its last coordinate ends in the text."""
    paths: list[tuple[list[tuple[float, float]], int]] = []
    position = (0.0, 0.0)
    cutting = False
    for match in CMD.finditer(text):
        command, body = match.groups()
        points = parse_points(body)
        if command.upper() == "PU":
            cutting = False
        elif points:
            path = paths.pop()[0] if cutting else [position]
            paths.append((path + points, match.end()))
            cutting = True
        if points:
            position = points[-1]
    return paths


def overcut_points(path: list[tuple[float, float]], length: float,
                   tolerance: float) -> list[tuple[float, float]]:
    """Where the blade goes on after a closed outline: `length` units along it
    from its start, once around at most. Nothing for an open path."""
    # Two points are a line, however short.
    if len(path) < 3 or math.dist(path[0], path[-1]) > tolerance:
        return []
    ring = path if path[0] == path[-1] else path + path[:1]
    points = ring[len(path):]   # closes the gap, which is not part of the length
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        step = math.dist((x1, y1), (x2, y2))
        if step > length:
            share = length / step
            points.append((x1 + (x2 - x1) * share, y1 + (y2 - y1) * share))
            break
        points.append((x2, y2))
        length -= step
        if length <= 0:
            break
    return points


def add_overcut(text: str, length: float, tolerance: float) -> str:
    """Cut past the start of every closed outline. The tip of a drag knife
    trails behind its axis, which would otherwise leave a bridge there."""
    # Back to front, so the positions found before stay valid.
    for path, end in reversed(cut_paths(text)):
        extra = "".join(f",{x:.0f},{y:.0f}"
                        for x, y in overcut_points(path, length, tolerance))
        text = text[:end] + extra + text[end:]
    return text


def blocked_ranges(path: list[tuple[float, float]], level: float,
                   gap: float, tolerance: float) -> list[tuple[float, float]]:
    """Where a line at y = level would touch the path or the area inside it."""
    ranges = []
    crossings = []
    closed = math.dist(path[0], path[-1]) <= tolerance
    ends = path[1:] + (path[:1] if closed else [])
    for (x1, y1), (x2, y2) in zip(path, ends):
        low, high = level - gap, level + gap
        if max(y1, y2) >= low and min(y1, y2) <= high:
            # The part of this edge that comes closer than the gap.
            if y1 != y2:
                at = [x1 + (min(max(y, low), high) - y1) * (x2 - x1) / (y2 - y1)
                      for y in (y1, y2)]
            else:
                at = [x1, x2]
            ranges.append((min(at) - gap, max(at) + gap))
        if (y1 <= level) != (y2 <= level):
            x = x1 + (level - y1) * (x2 - x1) / (y2 - y1)
            crossings.append((x, 1 if y2 > y1 else -1))
    if closed:
        # Counting turns instead of crossings also covers overlapping loops.
        turns = 0
        crossings.sort()
        for (x, direction), following in zip(crossings, crossings[1:]):
            turns += direction
            if turns:
                ranges.append((x, following[0]))
    return ranges


def free_strips(spans: list[tuple[float, float]], upm: float) -> list[float]:
    """The middle of every strip that crosses the design without touching it."""
    strips = []
    reached = None
    for start, end in sorted(spans):
        if reached is not None and start > reached:
            strips.append((start - reached, (start + reached) / 2))
        reached = end if reached is None else max(reached, end)
    widest = max((width for width, _ in strips), default=0)
    # Dots and accents leave a narrow strip of their own above the letters.
    limit = max(MIN_STRIP_MM * upm, widest * MIN_STRIP_SHARE)
    return [middle for width, middle in strips if width >= limit]


def weeding_lines(text: str, x_max: int, y_max: int, upm: float,
                  lines: str | list[float], top: tuple[float, float]) -> str:
    """Divide the frame for weeding, without cutting into the design.

    `lines` is LINE_MIDDLE, LINE_GAPS or a list of positions in percent, counted
    from the top of the design. `top` is the direction in which that top points.
    """
    paths = [path for path, _ in cut_paths(text)]
    # Rows of text run at right angles to the direction of their top.
    along_feed = top[0] == 0
    levels: list[float] = []
    if lines == LINE_GAPS:
        axis = 1 if along_feed else 0
        levels = free_strips([(min(p[axis] for p in path), max(p[axis] for p in path))
                              for path in paths], upm)
        if not levels:
            print("-> No free strip across the design, the line goes through the "
                  "middle", file=sys.stderr)
    elif lines != LINE_MIDDLE:
        height = y_max if along_feed else x_max
        from_top = top[0] + top[1] > 0
        levels = [height * (1 - share / 100 if from_top else share / 100)
                  for share in lines]
    if not levels:
        along_feed = x_max >= y_max
        levels = [(y_max if along_feed else x_max) / 2]

    if not along_feed:
        paths = [[(y, x) for x, y in path] for path in paths]
    length = x_max if along_feed else y_max
    return "".join(cut_line(paths, level, length, along_feed, upm)
                   for level in sorted(set(levels)))


def cut_line(paths: list[list[tuple[float, float]]], level: float, length: int,
             along_feed: bool, upm: float) -> str:
    """One line across the frame, interrupted wherever the design is."""
    blocked = []
    for path in paths:
        blocked += blocked_ranges(path, level, LINE_GAP_MM * upm,
                                  CLOSED_TOLERANCE_MM * upm)
    pieces = []
    free_from = 0.0
    for start, end in sorted(blocked) + [(length, length)]:
        if start - free_from >= MIN_LINE_MM * upm:
            pieces.append((round(free_from), round(start)))
        free_from = max(free_from, end)

    at = round(level)
    if along_feed:
        return "".join(f"PU{a},{at};PD{b},{at};" for a, b in pieces)
    return "".join(f"PU{at},{a};PD{at},{b};" for a, b in pieces)


def parse_lines(value: str) -> str | list[float]:
    if value in (LINE_MIDDLE, LINE_GAPS):
        return value
    try:
        shares = [float(part) for part in value.split(",")]
    except ValueError:
        shares = []
    if not shares or not all(0 < share < 100 for share in shares):
        raise argparse.ArgumentTypeError(
            f"'{value}' is neither {LINE_MIDDLE}, {LINE_GAPS} nor a list of "
            "percentages between 0 and 100, like 33,66")
    return shares


def add_frame(text: str, x_max: int, y_max: int, lines: str = "") -> str:
    """Append a rectangle around the job. Cut last, so the vinyl stays put."""
    frame = f"{lines}PU0,0;PD{x_max},0,{x_max},{y_max},0,{y_max},0,0;"
    end = TRAILER.search(text).start()
    return text[:end] + frame + text[end:]


def shift(text: str, dx: int, dy: int) -> str:
    """Move the whole job away from the origin."""
    def repl(m: re.Match) -> str:
        points = parse_points(m.group(2))
        return m.group(1) + ",".join(f"{x + dx:.0f},{y + dy:.0f}" for x, y in points)

    return CMD.sub(repl, text)


def check_size(path: str, max_crossfeed: int, max_feed: float, upm: float,
               allow_oversize: bool) -> int:
    """Range-check finished HPGL without changing it."""
    # Files from other software may carry text in any encoding.
    with open(path, errors="replace") as fh:
        text = fh.read()
    try:
        points = [p for body in MOVE.findall(text) for p in parse_points(body)]
    except ValueError as err:
        print(f"x Cannot check the size of this HPGL: {err}.", file=sys.stderr)
        return 2

    # The carriage starts at 0, so that position counts as travel too.
    along, across = (max(values) - min(values)
                     for values in zip((0, 0), *points))
    if across <= max_crossfeed and along <= max_feed:
        return 0
    label = "ABORTED"
    if across > max_crossfeed:
        label = "TOO WIDE" if allow_oversize else label
        print(f"x {label}: this HPGL moves {across / upm:.1f} mm across the roll, the "
              f"cutting width is {max_crossfeed / upm:.0f} mm.", file=sys.stderr)
    else:
        label = "TOO LONG" if allow_oversize else label
        print(f"x {label}: this HPGL moves {along / upm:.1f} mm along the material, "
              f"which is {max_feed / upm:.0f} mm long.", file=sys.stderr)
    print("  Rebuild it from the design at a smaller size.", file=sys.stderr)
    return EXIT_OVERSIZE if allow_oversize else 1


def outline(infile: str, outfile: str | None) -> int:
    """Turn a finished job into a trip around its bounding box, blade up."""
    with open(infile, errors="replace") as fh:
        points = [p for body in MOVE.findall(fh.read()) for p in parse_points(body)]
    if not points:
        print("x No coordinates found, nothing to outline.", file=sys.stderr)
        return 2
    x1, x2 = (round(f(p[0] for p in points)) for f in (min, max))
    y1, y2 = (round(f(p[1] for p in points)) for f in (min, max))
    corners = [(x1, y1), (x2, y1), (x2, y2), (x1, y2), (x1, y1), (0, 0)]
    moves = "".join(f"PU{x},{y};" for x, y in corners)
    result = f"IN;SP1;PA;{moves}SP0;"
    if outfile:
        with open(outfile, "w") as fh:
            fh.write(result)
    else:
        sys.stdout.write(result)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("infile")
    ap.add_argument("-o", "--out", help="output file (default: stdout)")
    ap.add_argument("-r", "--rotate", type=int, default=90, choices=[0, 90, 180, 270],
                    help="rotation in SVG sense (default: 90)")
    ap.add_argument("-m", "--mirror", action="store_true",
                    help="mirror as well, e.g. for heat transfer vinyl")
    ap.add_argument("--units-per-mm", type=float, default=DEFAULT_UNITS_PER_MM,
                    help=f"plotter units per mm (default: {DEFAULT_UNITS_PER_MM:g})")
    ap.add_argument("--max-crossfeed", type=int, default=DEFAULT_MAX_CROSSFEED,
                    help="cutting width in plotter units "
                         f"(default: {DEFAULT_MAX_CROSSFEED})")
    ap.add_argument("--material-width", type=float, metavar="MM",
                    help="width of the loaded material, if it is narrower than "
                         "the cutting width")
    ap.add_argument("--material-length", type=float, metavar="MM",
                    help="length of the loaded material, if it is a sheet")
    ap.add_argument("--from-right", type=float, default=0, metavar="MM",
                    help="start this many mm to the left of the origin")
    ap.add_argument("--from-front", type=float, default=0, metavar="MM",
                    help="start this many mm behind the origin, towards the "
                         "machine")
    ap.add_argument("-w", "--fit-width", type=float, metavar="MM",
                    help="scale proportionally so the design measures this many "
                         "mm across the roll")
    ap.add_argument("-f", "--frame", type=float, metavar="MM",
                    help="cut a weeding frame this many mm around the design. "
                         "It adds to the size set by --fit-width")
    ap.add_argument("--frame-lines", type=parse_lines, metavar="WHERE",
                    help="also divide the weeding frame by lines that leave out "
                         f"the design. '{LINE_MIDDLE}': one through the middle. "
                         f"'{LINE_GAPS}': between the rows of the design. Or "
                         "positions in percent from the top of the design, "
                         "like 33,66")
    ap.add_argument("--check", action="store_true",
                    help="only check that finished HPGL fits the cutting "
                         "width and the material, write nothing")
    ap.add_argument("--outline", action="store_true",
                    help="replace finished HPGL by a trip around its bounding "
                         "box with the blade up")
    ap.add_argument("--allow-oversize", action="store_true",
                    help="write the output even if it does not fit the "
                         f"material, and exit with {EXIT_OVERSIZE}. For "
                         "previews only, never send such a file")
    ap.add_argument("-c", "--overcut", type=float, default=0, metavar="MM",
                    help="cut this many mm past the start of every closed "
                         "outline, so no bridge remains there")
    ap.add_argument("--no-precut", action="store_true",
                    help="skip the blade-alignment cut at the origin")
    ap.add_argument("-v", "--velocity", type=float, metavar="N",
                    help="emit a VS command to set cutting speed. The unit is "
                         "machine specific -- check against your panel")
    ap.add_argument("-D", "--source-dpi", type=float, metavar="DPI",
                    help="DPI the design was authored at. Use this when the SVG "
                         "carries no physical size (width=\"100%%\"), so its "
                         "units would otherwise be read as "
                         f"{SVG_USER_UNIT_DPI:g} dpi and come out too large")
    args = ap.parse_args()

    if args.material_width is not None:
        if not 0 < args.material_width < math.inf:
            print("x --material-width must be above 0 mm.", file=sys.stderr)
            return 2
        args.max_crossfeed = min(args.max_crossfeed,
                                 round(args.material_width * args.units_per_mm))

    max_feed = math.inf   # a roll has no limit in this direction
    if args.material_length is not None:
        if not 0 < args.material_length < math.inf:
            print("x --material-length must be above 0 mm.", file=sys.stderr)
            return 2
        max_feed = round(args.material_length * args.units_per_mm)

    if not all(0 <= mm < math.inf for mm in (args.from_right, args.from_front)):
        print("x --from-right and --from-front cannot be negative.", file=sys.stderr)
        return 2

    if not 0 <= args.overcut < math.inf:
        print("x --overcut cannot be negative.", file=sys.stderr)
        return 2

    if args.outline:
        return outline(args.infile, args.out)

    if args.check:
        return check_size(args.infile, args.max_crossfeed, max_feed,
                          args.units_per_mm, args.allow_oversize)

    if args.fit_width and args.source_dpi:
        print("x Use either --fit-width or --source-dpi, not both: they both "
              "set the scale.", file=sys.stderr)
        return 2

    if args.frame is not None and not 0 < args.frame < math.inf:
        print("x --frame needs a distance above 0 mm.", file=sys.stderr)
        return 2

    if args.frame_lines and args.frame is None:
        print("x --frame-lines needs a weeding frame, set one with --frame.",
              file=sys.stderr)
        return 2

    with open(args.infile) as fh:
        text = fh.read()

    upm = args.units_per_mm
    factor = 1.0
    out, st = transform(text, args.rotate, args.mirror)

    # An SVG without physical units is read as 96 dpi. If it was authored at a
    # different resolution, everything comes out scaled by that ratio.
    if args.source_dpi:
        factor = SVG_USER_UNIT_DPI / args.source_dpi
        out, st = transform(text, args.rotate, args.mirror, factor)
        print(f"-> Interpreted as {args.source_dpi:g} dpi "
              f"(x{factor:.4g} versus the {SVG_USER_UNIT_DPI:g} dpi default)",
              file=sys.stderr)

    # Scaling to a target width needs the unscaled size first.
    if args.fit_width:
        if st["y_max"] <= 0:
            print("x Cannot scale: the design has no width.", file=sys.stderr)
            return 2
        factor = (args.fit_width * upm) / st["y_max"]
        out, st = transform(text, args.rotate, args.mirror, factor)
        print(f"-> Scaled to {factor * 100:.1f}% of the exported size",
              file=sys.stderr)

    margin = 0
    if args.frame:
        margin = round(args.frame * upm)
        out, st = transform(text, args.rotate, args.mirror, factor, margin)
        lines = ""
        if args.frame_lines:
            top_x, top_y = rotate(0, -1, args.rotate)
            top = (top_x, top_y if args.mirror else -top_y)
            lines = weeding_lines(out, st["x_max"], st["y_max"], upm,
                                  args.frame_lines, top)
        out = add_frame(out, st["x_max"], st["y_max"], lines)
        print(f"-> Weeding frame {args.frame:g} mm around the design, "
              "included in the size below", file=sys.stderr)

    width_mm = st["y_max"] / upm    # across the roll = Y
    length_mm = st["x_max"] / upm   # along the roll  = X
    print(f"-> Crossfeed (Y): {width_mm:.1f} mm   Feed (X): {length_mm:.1f} mm",
          file=sys.stderr)

    if st["x_min"] < 0 or st["y_min"] < 0:
        print("x Negative coordinates after alignment -- this is a bug, "
              "please report it.", file=sys.stderr)
        return 2

    right, front = (round(mm * upm) for mm in (args.from_right, args.from_front))
    if right or front:
        print(f"-> Starts {args.from_right:g} mm from the right and "
              f"{args.from_front:g} mm from the front", file=sys.stderr)

    # What is left for the job once the distances to the edges are taken off.
    room_across = args.max_crossfeed - right
    room_along = max_feed - front
    too_wide = st["y_max"] > room_across
    oversize = too_wide or st["x_max"] > room_along
    if oversize:
        if too_wide:
            label, size_mm, room, direction = "TOO WIDE", width_mm, room_across, "across"
        else:
            label, size_mm, room, direction = "TOO LONG", length_mm, room_along, "along"
        if not args.allow_oversize:
            label = "ABORTED"
        print(f"x {label}: {size_mm:.1f} mm {direction} the material exceeds the "
              f"{max(room, 0) / upm:.0f} mm available.", file=sys.stderr)
        # Only suggest what actually helps, or people go round in circles.
        # The frame keeps its distance when the design is scaled.
        frame = 2 * margin
        share = min((room_across - frame) / (st["y_max"] - frame)
                    if st["y_max"] > frame else math.inf,
                    (room_along - frame) / (st["x_max"] - frame)
                    if st["x_max"] > frame else math.inf)
        # --fit-width sets the width again after turning, so that would not help.
        if (not args.fit_width and st["x_max"] <= room_across
                and st["y_max"] <= room_along):
            print(f"  Turning it would fit. Try -r {(args.rotate + 90) % 360}.",
                  file=sys.stderr)
        elif share > 0:
            fit_mm = share * (st["y_max"] - frame) / upm
            print(f"  Scale it down to at most {math.floor(share * 100)}% "
                  f"(-w {math.floor(fit_mm)}), or resize it in your design tool.",
                  file=sys.stderr)
        if not args.allow_oversize:
            return 1

    # Before the blade-alignment cut is added, which is not an outline.
    if args.overcut:
        out = add_overcut(out, args.overcut * upm, CLOSED_TOLERANCE_MM * upm)

    extra = ""
    if not args.no_precut:
        extra += PRECUT
    if args.velocity is not None:
        # Force has no equivalent: this family of machines takes blade pressure
        # from the front panel only, so there is deliberately no counterpart.
        extra += f"VS{args.velocity:.0f};"

    if extra:
        # Must land AFTER the initialisation. IN and DF reset the plotter to
        # its defaults, so anything emitted before them is discarded.
        init = re.match(r"(?:IN;|DF;|SP\d+;|PA;|PU;)+", out)
        if init:
            out = out[:init.end()] + extra + out[init.end():]
        else:
            out = extra + out

    if right or front:
        out = shift(out, front, right)

    if args.out:
        with open(args.out, "w") as fh:
            fh.write(out)
    else:
        sys.stdout.write(out)
    return EXIT_OVERSIZE if oversize else 0


if __name__ == "__main__":
    raise SystemExit(main())
