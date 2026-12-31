# Cutting Plotter on macOS, without SignMaster

Drive a USB vinyl cutting plotter from your Mac with free, open-source tools.
**No SignMaster, no driver, no kext.**

![The app shows a design at its real size on the material, below the plotter](docs/app.jpg)

Open an SVG, see how it will lie on the vinyl, cut. As a Mac app or on the
command line. Verified on a **VEVOR SK-720L** (600 mm / 23.6" cutting width);
[other HPGL cutters](#supported-machines) are likely to work.

> **These plotters are not serial devices**, even though the USB chip says
> otherwise. A CH340 driver and a baud rate will never work here.
> [See why](docs/troubleshooting.md#why-a-serial-driver-does-not-help).

## Install

You need macOS 14.5 or later on Apple Silicon for the app. The command line also
runs on other Macs.

### Homebrew

```bash
brew tap codebrauer/plotter https://github.com/CodeBrauer/cutting-plotter-macos
brew install --cask codebrauer/plotter/cutting-plotter    # app
brew install codebrauer/plotter/cutting-plotter-cli       # command line
```

- **App:** continue with step 2 [below](#app). macOS blocks it again after every
  update
- **Command line:** connect the plotter and run `plot-setup`. Use `plot` and
  `plot-setup` wherever this documentation says `./plot` and `./setup.sh`

### App

1. Download the `.dmg` from the
   [releases page](https://github.com/CodeBrauer/cutting-plotter-macos/releases)
   and drag **Cutting Plotter** into **Applications**
2. Open it. macOS blocks it the first time, because the app is not notarised:
   close the message with **Done**, then click **Open Anyway** in
   **System Settings → Privacy & Security**
3. The app shows what is still missing on your Mac, with one command to copy into
   Terminal. Connect the plotter before you run it

On macOS 14, Control-click the app and choose **Open** instead of step 2.

Or skip step 2 on any version by removing the download flag in Terminal. This turns
off the macOS check for this app only, so do it only with a `.dmg` from the releases page:

```bash
xattr -dr com.apple.quarantine "/Applications/Cutting Plotter.app"
```

### Command line

```bash
git clone https://github.com/CodeBrauer/cutting-plotter-macos.git
cd cutting-plotter-macos
./setup.sh
```

`setup.sh` is the same command the app offers. It installs
[vpype](https://github.com/abey79/vpype), which converts the designs, and creates
a print queue. It asks before it installs anything, skips what is already there
and can be run again at any time.

## Before the first cut

Check the plotter without wasting material. In the app, choose **Cut… → Area
test**: it traces the outline of the job with the blade up. Then cut
[`tests/mirror-test-f.svg`](tests/mirror-test-f.svg) from scrap vinyl. The F must
read correctly and measure 30 × 50 mm.

On the command line:

```bash
./plot -a tests/mirror-test-f.svg    # area test, blade up
./plot tests/mirror-test-f.svg       # cut
```

Blade pressure is set on the plotter, blade depth on the blade holder.

## Prepare your design

- Export as **plain SVG**, no wider than the cutting width. The length is only
  limited by the roll
- **Convert text to curves.** Only paths are cut, fills are ignored
- Overlapping shapes are cut along every outline. **Unite shapes** in the app, or
  `-u`, merges them
- Affinity Designer and others can export without a physical size. If the design
  comes out far too large, set the width in the app or with `-w`

## Command line

```bash
./plot design.svg          # convert, align and cut
./plot -n -p design.svg    # send nothing, write a preview SVG
./plot -w 480 design.svg   # scale to 480 mm across the roll
./plot -m design.svg       # mirrored, for heat transfer vinyl
```

Jobs that are too wide are refused before anything is sent.
[All options and details](docs/command-line.md)

## Supported machines

| Machine | Cutting width | Status |
|---|---|---|
| [VEVOR SK-720L](devices/vevor-sk720l) | 600 mm / 23.6" | Verified on hardware |
| VEVOR SK-870L | 750 mm | Same manual and firmware, untested |

The same cutter is sold under many names (SK-720, KH-720, KI-720, D-720 and
others). Roland-compatible machines such as Redsail, Saga, Creation or PCUT use
the same commands. If yours shows up as a USB printer and speaks HPGL, it needs
little more than a profile: see [CONTRIBUTING.md](CONTRIBUTING.md). Models that
only speak DMPL are not supported.

## Help

- [Troubleshooting](docs/troubleshooting.md): nothing happens, end-stop errors,
  wrong size
- [Report an issue](https://github.com/CodeBrauer/cutting-plotter-macos/issues)

## Licence

[MIT](LICENSE). The included manufacturer manual is VEVOR's own document,
redistributed for convenience.

---

Built with Claude and humans 🤖🤝🧑‍💻
