# Command line

How to use `./plot`. For installation see the [README](../README.md#install).

## Everyday calls

```bash
./plot design.svg          # convert, align and cut
./plot -n design.svg       # dry run: show dimensions and HPGL, send nothing
./plot -o job.hpgl in.svg  # build job.hpgl, send nothing
./plot -m design.svg       # mirrored, for heat transfer / iron-on vinyl
./plot -r 270 design.svg   # rotate: 0, 90 (default), 180, 270
./plot -a design.svg       # area test: trace the outline with the blade up
./plot ready.hpgl          # send existing HPGL untouched, unless it is too wide
```

## Options

| Option | Meaning |
|---|---|
| `-n` | Dry run. Convert, print the dimensions and the HPGL, send nothing |
| `-o FILE` | Write the finished HPGL to `FILE`, send nothing |
| `-O` | With `-o`: write the file even if the job does not fit the material, and exit with 3. For previews only — do not send that file |
| `-m` | Mirror the output — for heat transfer and iron-on vinyl, which is applied face down |
| `-p` | Also write `<name>-preview.svg` showing what will end up on the vinyl |
| `-s TOL` | Path simplification tolerance, default `0.05mm`. `-s 0` keeps every point |
| `-v N` | Cutting speed, sent as `VS`. The unit is machine specific — compare against your panel |
| `-f MM` | Cut a weeding frame this far around the design. It comes on top of the `-w` size and counts towards the cutting width |
| `-x WHERE` | With `-f`: also divide the frame, so the excess vinyl comes off in pieces. The lines leave out the design. `middle` cuts one line along the longer side, `gaps` cuts between the rows of a text (or like `middle` if there is no gap), `33,66` cuts at these percentages from the top of the design |
| `-u` | Unite overlapping shapes into the outline you see, [see below](#overlapping-shapes) |
| `-W MM` | Width of the loaded material. Refuses jobs wider than that instead of only checking the machine's cutting width |
| `-L MM` | Length of the loaded material, if it is a sheet. Refuses jobs that would run over its end |
| `-R MM` | Start this far from the right edge, counted from the origin set at the machine. Counts towards the width |
| `-F MM` | Start this far from the front, to skip vinyl that is already used. Counts towards the length |
| `-a` | Area test: trace the outline of the job with the blade up, cut nothing |
| `-P` | Skip the blade-alignment cut at the origin |
| `-c MM` | Overcut: cut this far past the start of every closed shape, so no bridge remains there, [see below](#closed-shapes). Off by default |
| `-r 0\|90\|180\|270` | Rotation, in the SVG sense. Defaults to the machine profile's `DEFAULT_ROTATE` |
| `-w MM` | Scale proportionally to this width across the roll |
| `-D DPI` | Read the SVG's units at this DPI instead of 96, [see below](#if-your-design-comes-out-far-too-large) |
| `-d NAME` | Which machine in `devices/` to use. Only needed once you have more than one |
| `-q NAME` | Use a different CUPS queue than the profile's |
| `-h` | Show usage |

Options combine, so `./plot -n -m -r 180 design.svg` previews a mirrored,
half-turned job without sending it.

## Overlapping shapes

A design tool shows overlapping shapes of one colour as a single surface. The
plotter cuts every outline, right through that surface. Script fonts and logos
built from several parts are the usual victims. Either add the shapes in your
design tool, or let `-u` do it:

- Overlapping shapes become one outline. Holes stay.
- A shape lying completely on one of another colour stays, like a white dot on a
  red star. One of the same colour is invisible in the design and disappears.
- Open lines and shapes without a fill keep being cut as they are, unless a
  shape overlaps another one.

Text still has to be converted to curves first.

## Closed shapes

The tip of a drag knife trails behind its axis, so a closed shape can keep a
tiny bridge where its cut starts and ends. `-c 1` lets the blade go on along the
same outline for 1 mm:

```bash
./plot -c 1 design.svg
```

This applies to every closed outline, the weeding frame included. A path whose
ends are up to 0.2 mm apart counts as closed, and the gap is cut too. A shape
with an outline shorter than the overcut is cut twice at most. Open lines stay
as they are, and so does the size of the job. The distance is what the vinyl
gets, whatever `-w` or `-D` scale the design by.

## Check the orientation before cutting

```bash
./plot -n -p design.svg
```

`-p` writes an SVG showing the job as it will sit on the material, seen from
above. Open it and confirm the orientation there rather than on the machine —
a mirrored design and a rotated one look alike at a glance, and the difference
only becomes obvious once the vinyl is weeded.

If the result is upside down for your seating position, `-r 270` turns it
around; the design's own orientation is unaffected.

**Input handling:** anything ending in `.hpgl` is sent **unchanged**: no
rotation, no alignment, no distance to the edges. Only the size is checked. That
keeps hand-written test files meaningful. Everything else goes through vpype and
`hpgl_align.py`.

`-r` rotates but never mirrors, so a design cannot come out backwards by
accident. Mirroring only ever happens when you ask for it with `-m`.

Every job reports its real size first:

```
-> Crossfeed (Y): 100.0 mm   Feed (X): 50.0 mm
-> HPGL: 109 bytes, 2x blade down
```

Anything wider than the cutting width **aborts before sending**. A crash into the
end stop should fail on your computer, not in your material.

`-n` costs nothing and catches scaling mistakes before they become waste.

## Only one axis is limited

This is a roll-fed machine, so the **600 mm is the carriage travel, not a page
size**. In the feed direction you are limited by the roll, not the plotter —
two-metre banners are ordinary work. The length is only checked if you give one
with `-L`.

## If your design comes out far too large

Affinity Designer (and others) can export SVG without any physical size:

```xml
<svg width="100%" height="100%" viewBox="0 0 7087 4134">
```

There is no millimetre anywhere, so the units are read as pixels at 96 dpi, and
a 600 mm document arrives as 1874 mm. Exporting "at 300 dpi" does not change
this — SVG is a vector format with no inherent DPI, and that setting only
affects rasterised effects. The file comes out byte for byte identical.

Two ways around it, both reliable:

```bash
./plot -D 300 design.svg     # the document was authored at 300 dpi
./plot -w 480 design.svg     # or simply state the width you want, in mm
```

`-D` reproduces the original size; `-w` sets the size you want regardless of
what the file claims. For a cutter you usually have a specific measurement in
mind anyway, which makes `-w` the more direct answer.

To fix it at the source, export with a preset that writes physical units
(`width="600mm"`) rather than percentages.
