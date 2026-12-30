#!/usr/bin/env bash
# setup.sh -- install what is missing and create the print queue for the plotter.
#
#   ./setup.sh                  set up the only machine in devices/
#   ./setup.sh -d vevor-sk720l  set up a specific one
#   ./setup.sh -l               just list USB devices CUPS can see
#
# Asks before it installs anything, and skips what is already there. No driver,
# kext or system extension is involved: these plotters present themselves as USB
# printer-class devices, which macOS supports natively.
set -euo pipefail

DEVICE="${PLOTTER_DEVICE:-}"
LIST_ONLY=0
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# uv and pipx install to ~/.local/bin, which a fresh shell may not know yet.
export PATH="$HOME/.local/bin:$PATH:/usr/sbin"

while getopts ":d:lh" opt; do
  case "$opt" in
    d) DEVICE="$OPTARG" ;;
    l) LIST_ONLY=1 ;;
    h) sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    \?) echo "Unknown option: -$OPTARG" >&2; exit 1 ;;
  esac
done

usb_devices() { lpinfo -v 2>/dev/null | grep '^direct usb://' || true; }

if [ "$LIST_ONLY" -eq 1 ]; then
  USB_LIST="$(usb_devices)"
  echo "${USB_LIST:-No USB printers or plotters visible to CUPS.}"
  exit 0
fi

# Pick the machine profile.
if [ -z "$DEVICE" ]; then
  FOUND=()
  while IFS= read -r d; do
    FOUND[${#FOUND[@]}]="$d"
  done < <(find "$DIR/devices" -mindepth 1 -maxdepth 1 -type d -exec basename {} \; | sort)
  if [ "${#FOUND[@]}" -eq 1 ]; then
    DEVICE="${FOUND[0]}"
  else
    echo "Error: several machines available, choose one with -d:" >&2
    printf '  %s\n' "${FOUND[@]}" >&2
    exit 1
  fi
fi

PROFILE="$DIR/devices/$DEVICE/profile.env"
[ -f "$PROFILE" ] || { echo "Error: no profile at $PROFILE" >&2; exit 1; }
# shellcheck source=/dev/null
source "$PROFILE"

# Python. /usr/bin/python3 always exists, but only works with Apple's tools.
if [ "$(command -v python3)" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then
  echo "Python is missing. It comes with Apple's command line tools."
  xcode-select --install
  echo "Confirm the installation in the window that opened, then run this setup again."
  exit 1
fi
echo "✓ Python"

# vpype
vpype_install_command() {
  if command -v uv >/dev/null; then
    echo "uv tool install vpype"
  elif command -v pipx >/dev/null; then
    echo "pipx install vpype"
  elif command -v brew >/dev/null; then
    echo "brew install uv && uv tool install vpype"
  else
    echo "curl -LsSf https://astral.sh/uv/install.sh | sh && uv tool install vpype"
  fi
}

if ! command -v vpype >/dev/null; then
  INSTALL="$(vpype_install_command)"
  echo "vpype is missing. It converts the designs. This installs it:"
  echo "  $INSTALL"
  ANSWER=n
  read -r -p "Run it now? [Y/n] " ANSWER || ANSWER=n
  case "$ANSWER" in
    ""|[yY]*) bash -o pipefail -c "$INSTALL" ;;
    *) echo "Nothing installed. Run this setup again when you are ready."; exit 1 ;;
  esac
  hash -r
  command -v vpype >/dev/null || { echo "Error: vpype is still missing." >&2; exit 1; }
fi
echo "✓ vpype"

# Print queue
create_queue() {
  # A raw queue passes HPGL through untouched. No PPD, no driver.
  lpadmin -p "$CUPS_QUEUE" -E -v "$URI" \
    -D "$DEVICE_NAME (HPGL raw)" \
    -o printer-is-shared=false
}

# Prints the URI of the device the user picks from USB_LIST, or nothing.
choose_device() {
  echo "The $DEVICE_NAME is not connected. Switch it on, plug in the USB cable and" >&2
  echo "run this setup again." >&2
  [ -n "$USB_LIST" ] || return 0
  echo "Other USB devices found, in case yours reports a different name:" >&2
  local uri uris=() answer=""
  while read -r _ uri; do
    uris[${#uris[@]}]="$uri"
    # %20 and the like become readable.
    printf '  %d) %b\n' "${#uris[@]}" "${uri//%/\\x}" >&2
  done <<< "$USB_LIST"
  read -r -p "Number of the plotter, or Enter to stop: " answer || true
  # Only a number from the list, and no leading zero, which bash reads as octal.
  case "$answer" in
    ""|0*|*[!0-9]*) return 0 ;;
  esac
  [ "${#answer}" -gt 3 ] || [ "$answer" -gt "${#uris[@]}" ] || echo "${uris[$((answer - 1))]}"
}

USB_LIST="$(usb_devices)"
URI="$(echo "$USB_LIST" | grep -i "$USB_URI_MATCH" | head -1 | awk '{print $2}' || true)"
if [ -n "$URI" ]; then
  create_queue
elif ! lpstat -p "$CUPS_QUEUE" >/dev/null 2>&1; then
  URI="$(choose_device)"
  [ -n "$URI" ] || exit 1
  create_queue
fi
echo "✓ Print queue $CUPS_QUEUE"

echo
echo "All set."
if [ -d "$DIR/tests" ]; then
  echo "Check the axes before cutting anything. Both tests keep the blade up:"
  echo "  ./plot tests/axis-y-crossfeed.hpgl   # carriage moves 100 mm across"
  echo "  ./plot tests/axis-x-feed.hpgl        # rollers feed 100 mm"
fi
