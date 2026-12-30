# Troubleshooting

**`plot` reports the job was sent, but the plotter does nothing**

CUPS has two independent states: a queue can keep **accepting** jobs while
being **stopped** for processing them. `lp` reports success either way and the
job just waits, which looks exactly like the machine ignoring you. CUPS stops a
queue by itself whenever a transfer fails.

`plot` checks for this before and after sending, and refuses to pretend a job
went out when it did not. If you hit it anyway:

```bash
lpstat -p VEVOR_SK720L      # queue status
lpstat -o VEVOR_SK720L      # pending jobs
cancel -a VEVOR_SK720L && cupsenable VEVOR_SK720L
```

**Clear the queue before re-enabling.** Everything you sent while it was stopped
is still queued, and starts cutting the moment the queue comes back.

The usual cause is an oversized job stalling the USB transfer. Design tools
export curves far finer than a blade can follow: a 480 mm design can easily
carry 26 000 segments and reach 600 KB. `plot` simplifies to `0.05mm` by
default, below the machine's accuracy, which brings a job that size down to
roughly 18 KB with no visible difference. If you turned it off with `-s 0`,
turn it back on first.

**`On-line right error >>>` or similar end-stop error.** The job tried to leave
the cutting area. Reset the machine, set the origin again, **and clear the CUPS
queue** — otherwise the rest of the old job continues. If you sent hand-written
HPGL, check it uses `PA` (absolute), not `PR`.

**Plotter not listed by `./setup.sh -l`.** Confirm macOS sees the hardware at all:

```bash
ioreg -rc IOUSBHostDevice -w0 | grep -i "USB Product Name"
```

If it does not appear, it is a cable, hub or power issue — not a driver issue.
Try a direct port rather than a hub.

**The app says "Plotter not connected".** The app looks for the USB device the print
queue points to, by vendor name, product name and serial number. If the plotter is
switched on and connected, click **Choose plotter…** and pick it from the list. This
points the queue to that device. It is not possible while jobs are waiting, because
they would start on the new device at once.

**Cut dimensions are wrong.** Re-run `tests/calibration-100x50mm.svg` and measure
both axes. If both are off by the same factor, adjust `UNITS_PER_MM` in the
machine's `profile.env`.

**Corners rounded.** The tip of a drag knife trails behind its axis, and `plot` does
not compensate for that. Check that the blade is sharp, turns freely in its holder
and does not stick out too far, and try a lower speed.

**Cut too deep or too shallow.** Blade pressure is set **on the machine**; there
is no HPGL command for it on this family of cutters. How far the blade sticks out is
set on the blade holder.
Start low on new material and increase until the vinyl is cut through but the
backing paper is untouched.

Speed is the exception: `-v N` emits a `VS` command. The unit is not consistent
between machines, so set a value, cut the calibration pattern and compare
against what the panel reports before relying on it.

## Why a serial driver does not help

Search for "VEVOR plotter macOS" and you will be told to install a CH340 serial
driver, find `/dev/cu.wchusbserial*` and set a baud rate. On this hardware that
can never work. Here is what the machine actually reports:

```
idVendor 0x0483 (STMicroelectronics) · idProduct 0x5750
IOUSBHostInterface@0 · bInterfaceClass 7 · SubClass 1 · Protocol 2
```

**Interface class 7 is the USB printer class.** The device calls itself
"USB2.0 To Serial Port" by "wch.cn", which is why everyone assumes it is
a serial port — but it never enumerates as one. A CH340 driver binds to
vendor-class interfaces (class 255), not to class 7. There will never be a
`/dev/cu.*` entry, and baud rate is meaningless.

Check your own machine:

```bash
ioreg -rc IOUSBHostDevice -w0 | grep -i "USB Product Name"
ioreg -w0 -l -r -n "<name from above>" | grep bInterfaceClass
```

The good news: the USB printer class needs **no driver at all** on macOS.

**Second finding:** the SK-720L **ignores `PR;`** (relative HPGL coordinates). It
then reads those values as absolute positions, ends up with negative coordinates
and drives the carriage into the end stop — the display shows
`On-line right error >>>`. All output here is therefore absolute (`PA`).
