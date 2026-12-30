# VEVOR SK-720L

28" / 720 mm roll-fed vinyl cutting plotter, 600 mm cutting width. Sold with
SignMaster (Windows only). The SK-870L shares the same manual and firmware.

- [Product page (EN/EU)](https://eur.vevor.com/vinyl-cutter-c_11151/vevor-vinyl-cutter-machine-cutting-plotter-28in-bluetooth-signmaster-kit-bundle-p_010958201479)
- [Produktseite (DE)](https://www.vevor.de/schneideplotter-c_11151/vevor-schneideplotter-plottermaschine-630mm-folienschneider-signmaster-software-p_010958201479)
- [Manufacturer's manual, SK-720L to SK-1350L](manual/vevor-sk720l-sk870l-sk1350l-manual-en.pdf)
  (English, 20 pages): technical data, panel menus, blade holder
- [Manufacturer's manual, SK-720L and SK-870L](manual/vevor-sk720l-sk870l-manual-en.pdf)
  (English section, 20 pages)

The manuals disagree on the cutting width: 600 mm in the first, 630 mm in the
second. The blade does not reach 630 mm, so the profile uses 600 mm.

## USB identity

```
idVendor 0x0483 (STMicroelectronics) · idProduct 0x5750 · vendor name "wch.cn" · e.g. serial WCH454545TS2
IOUSBHostInterface@0 · bInterfaceClass 7 · SubClass 1 · Protocol 2
```

Class 7 is the **USB printer class**, not a serial port. There is no
`/dev/cu.wchusbserial*` and no CH340 driver will create one. VEVOR's spec sheet
lists the control mode as "USB & COM", which is where the confusion originates.

The CH341 driver bundled with the vendor software covers `VID_1A86`, the vendor
ID of WCH. This machine calls itself `wch.cn` but reports `VID_0483`, so the driver
does not match it. Even the manufacturer's own serial driver does not apply to it as
shipped.

## Coordinate system (measured, not assumed)

| | |
|---|---|
| Origin | carriage fully to the right; set on the machine |
| **X** | material feed |
| **Y** | carriage across the roll, 0 = right, growing **to the left**, max 24000 = 600 mm |
| Scale | 1016 dpi = **40 units/mm**, 1 unit = 0.025 mm |

## Quirk: `PR;` is ignored

The machine does not honour `PR;` (relative coordinates). It reads the following
values as absolute positions instead, which produces negative coordinates and
drives the carriage into the end stop (`On-line right error >>>`).

All output must be absolute (`PA`). `plot` passes `--absolute` to vpype for this
reason. Confirmed by experiment: identical geometry crashes with `PR` and runs
cleanly with `PA`.

## Verification log

Measured on the machine, 2026-09-18:

| Check | Result |
|---|---|
| `tests/axis-y-crossfeed.hpgl` | carriage moved ~100 mm across ✓ |
| `tests/axis-x-feed.hpgl` | rollers fed ~100 mm ✓ |
| Long edge of calibration rectangle | 100 mm ✓ |
| Short edge (feed direction) | 50 mm ✓ |
| Inner square position | 85–95 mm from origin, matching the HPGL ✓ |
| `tests/mirror-test-f.svg` | F reads correctly, not mirrored ✓ |

### Handedness

The two coordinate frames have **opposite handedness**:

| Frame | horizontal | vertical | determinant |
|---|---|---|---|
| SVG on screen | x to the right | y **downwards** | −1 |
| Vinyl seen from above | Y to the **left** | X feed | +1 |

A rotation alone therefore yields a mirror image, however correct the rotation
itself is. One axis is flipped to compensate — `flip` in `hpgl_align.py`. `-m`
cancels that flip, which is what heat transfer vinyl needs.

A mirrored F and a rotated F look alike at a glance, so check orientation with
`./plot -n -p` rather than on the machine.

With `DEFAULT_ROTATE=90` the result sits rotated 180° as seen from the
operator's seat, because material is cut towards the back. Set
`DEFAULT_ROTATE=270` in `profile.env` to have it read upright from where you
sit — verified with the preview.

## Machine-side settings

Blade pressure (20–500 g) is set on the machine's control panel. There is no HPGL
command for it, so software cannot change it. How far the blade sticks out is set
on the blade holder: it should cut the vinyl but not the backing paper.

The manual describes no setting for the drag-knife offset, the distance between the
blade tip and its axis, and `plot` does not compensate for it. `PointX` and
`PointY` in the menu are the X and Y offsets of the two blade holders. Their values
are far too large for a drag-knife offset, so leave them alone.

Speed (20–600 mm/s, or up to 800 mm/s in the other manual) can be set from software
with `VS`, which `plot -v N` emits. The unit `VS` expects is not documented for
this machine — set a value and compare against the panel before relying on it.

Each job starts with `PU0,0;PD1,1;PU0,0;`, a hairline cut at the origin that
turns the drag knife into the direction of travel before real cutting starts.
`plot -P` skips it.
