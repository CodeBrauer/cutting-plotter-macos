#!/usr/bin/env bash
# run.sh -- compare the HPGL built by ./plot with the reference fixtures.
#
# Nothing is ever sent to a plotter or installed: builds use -o, and stand-ins
# replace the commands of CUPS and the installers.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
export PATH="$HOME/.local/bin:$PATH"

DEVICE="vevor-sk720l"
FIXTURES="tests/fixtures"
FIXTURE_VPYPE="1.15.0"

# fixture name | design | plot options
CASES="calibration|calibration-100x50mm.svg|
f-default|mirror-test-f.svg|
f-rotate-0|mirror-test-f.svg|-r 0
f-rotate-180|mirror-test-f.svg|-r 180
f-rotate-270|mirror-test-f.svg|-r 270
f-mirror|mirror-test-f.svg|-m
f-width-60mm|mirror-test-f.svg|-w 60
f-source-300dpi|mirror-test-f.svg|-D 300
f-speed-no-precut|mirror-test-f.svg|-v 30 -P
f-frame-5mm|mirror-test-f.svg|-f 5
f-frame-mirror-60mm|mirror-test-f.svg|-f 5 -m -w 60
f-area-test|mirror-test-f.svg|-f 5 -a
f-frame-line|mirror-test-f.svg|-f 5 -x middle
rows-gaps|text-rows.svg|-r 270 -f 5 -x gaps
rows-gaps-rotate-0-mirror|text-rows.svg|-r 0 -m -f 5 -x gaps
rows-custom|text-rows.svg|-r 270 -f 5 -x 20,75
rows-custom-rotate-90|text-rows.svg|-r 90 -f 5 -x 20,75
f-offsets|mirror-test-f.svg|-f 5 -R 10 -F 20.5
f-offsets-area-test|mirror-test-f.svg|-f 5 -R 10 -F 20.5 -a
merged-shapes|overlapping-shapes.svg|-u
merged-frame-line|overlapping-shapes.svg|-u -f 5 -x middle"

TMP="$(mktemp -d -t plottest)"
trap 'rm -rf "$TMP"' EXIT

while IFS='|' read -r name design opts; do
  # shellcheck disable=SC2086
  ./plot -d "$DEVICE" $opts -o "$TMP/$name.hpgl" "tests/$design" \
    >"$TMP/$name.log" 2>&1 </dev/null &
done <<< "$CASES"
wait

FAILED=0
while IFS='|' read -r name design opts; do
  if [ ! -f "$TMP/$name.hpgl" ]; then
    echo "FAIL $name: plot built no output"
    sed 's/^/     /' "$TMP/$name.log"
    FAILED=1
  elif ! cmp -s "$FIXTURES/$name.hpgl" "$TMP/$name.hpgl"; then
    echo "FAIL $name: output differs from $FIXTURES/$name.hpgl"
    diff "$FIXTURES/$name.hpgl" "$TMP/$name.hpgl" | sed 's/^/     /' || true
    FAILED=1
  else
    echo "ok   $name"
  fi
done <<< "$CASES"

# Finished HPGL, as other software might write it.
echo "IN;PU0,0;PD100,24000;PU;" > "$TMP/fits.hpgl"
echo "IN;PU0,0;PD100,24001;PU;" > "$TMP/wide.hpgl"
echo "IN;PU;PA100,24001;PD;PA0,0;PU;" > "$TMP/wide-pa.hpgl"
echo "IN;PU0,-10000;PD100,20000;PU;" > "$TMP/wide-negative.hpgl"
F="tests/mirror-test-f.svg"
echo '<svg xmlns="http://www.w3.org/2000/svg"><text y="20">Hi</text></svg>' > "$TMP/text.svg"

# name | expected exit code | output file expected | input | plot options
# The queue does not exist, so a broken check cannot reach a plotter.
LIMITS="fits exactly with frame|0|yes|$F|-w 590 -f 5
frame makes it too wide|1|no|$F|-w 595 -f 5
too wide is refused|1|no|$F|-w 700
too wide is written with -O|3|yes|$F|-w 700 -O
frame of 0 mm is refused|2|no|$F|-f 0
frame line without a frame is refused|2|no|$F|-x middle
frame line outside the frame is refused|2|no|$F|-f 5 -x 50,100
unknown frame line is refused|2|no|$F|-f 5 -x diagonal
merging a design without paths|4|no|$TMP/text.svg|-u
finished HPGL that fits|0|yes|$TMP/fits.hpgl|
finished HPGL too wide|1|no|$TMP/wide.hpgl|
finished HPGL too wide via PA|1|no|$TMP/wide-pa.hpgl|
finished HPGL too wide via negative Y|1|no|$TMP/wide-negative.hpgl|
finished HPGL too wide with -O|3|yes|$TMP/wide.hpgl|-O
fits the material|0|yes|$F|-w 300 -W 300
wider than the material|1|no|$F|-w 301 -W 300
finished HPGL wider than the material|1|no|$TMP/fits.hpgl|-W 300
material width cannot extend the machine|1|no|$F|-w 700 -W 900
material of 0 mm is refused|2|no|$F|-W 0
fits next to the free edge|0|yes|$F|-w 280 -W 300 -R 20
free edge makes it too wide|1|no|$F|-w 281 -W 300 -R 20
free edge wider than the material|1|no|$F|-W 300 -R 400
negative distance is refused|2|no|$F|-R -5
fits the sheet|0|yes|$F|-r 270 -L 50
longer than the sheet|1|no|$F|-r 270 -L 49.9
longer than the sheet is written with -O|3|yes|$F|-r 270 -L 49.9 -O
distance makes it longer than the sheet|1|no|$F|-r 270 -L 60 -F 11
sheet of 0 mm is refused|2|no|$F|-L 0
finished HPGL longer than the sheet|1|no|$TMP/fits.hpgl|-L 2
area test of a job that is too wide|1|no|$F|-w 700 -a
design without paths|4|no|$TMP/text.svg|
axis test Y|0|yes|tests/axis-y-crossfeed.hpgl|
axis test X|0|yes|tests/axis-x-feed.hpgl|"

# Runs one case in the background. Every case has its own files.
run_limit() {
  local id="$1" input="$2" opts="$3" code=0
  # shellcheck disable=SC2086
  ./plot -d "$DEVICE" -q no-such-queue $opts -o "$TMP/limit-$id.hpgl" "$input" \
    >"$TMP/limit-$id.log" 2>&1 </dev/null || code=$?
  echo "$code" > "$TMP/limit-$id.code"
}

ID=0
while IFS='|' read -r name want_code want_file input opts; do
  ID=$((ID + 1))
  run_limit "$ID" "$input" "$opts" &
done <<< "$LIMITS"
wait

ID=0
while IFS='|' read -r name want_code want_file input opts; do
  ID=$((ID + 1))
  code="$(cat "$TMP/limit-$ID.code")"
  file=no
  [ -f "$TMP/limit-$ID.hpgl" ] && file=yes
  if [ "$code" = "$want_code" ] && [ "$file" = "$want_file" ]; then
    echo "ok   $name"
  else
    echo "FAIL $name: exit $code, file $file (expected exit $want_code, file $want_file)"
    FAILED=1
  fi
done <<< "$LIMITS"

if REFUSED="$(./plot -d "$DEVICE" -q no-such-queue -O tests/mirror-test-f.svg 2>&1)" \
   || [[ "$REFUSED" != *"-O only works together with -o"* ]]; then
  echo "FAIL -O without -o must be refused: $REFUSED"
  FAILED=1
else
  echo "ok   -O without -o is refused"
fi

# Sending, with stand-ins for the CUPS commands that only record the job.
STUB="$TMP/stub"
mkdir "$STUB"
cat > "$STUB/lp" <<EOF
#!/bin/sh
for file; do :; done
cp "\$file" "\$SENT"
echo "request id is no-such-queue-1 (1 file(s))"
EOF
cat > "$STUB/lpoptions" <<EOF
#!/bin/sh
echo "printer-state=\$STATE printer-state-reasons=none"
EOF
printf '#!/bin/sh\n' > "$STUB/lpstat"
chmod +x "$STUB"/*

# name | queue state (IPP) | expected exit code | file expected at the plotter | input | plot options
SENDS="sends finished HPGL unchanged|3|0|$TMP/fits.hpgl|$TMP/fits.hpgl|
sends the converted design|3|0|$FIXTURES/f-default.hpgl|$F|
sends the area test only|3|0|$FIXTURES/f-area-test.hpgl|$F|-f 5 -a
sends nothing when too wide|3|1||$TMP/wide.hpgl|
sends nothing to a stopped queue|5|1||$TMP/fits.hpgl|
sends nothing with -o|3|0||$TMP/fits.hpgl|-o $TMP/unused.hpgl"

run_send() {
  local id="$1" state="$2" input="$3" opts="$4" code=0
  # shellcheck disable=SC2086
  PATH="$STUB:$PATH" SENT="$TMP/sent-$id.hpgl" STATE="$state" \
    ./plot -d "$DEVICE" -q no-such-queue $opts "$input" \
    >"$TMP/send-$id.log" 2>&1 </dev/null || code=$?
  echo "$code" > "$TMP/send-$id.code"
}

BEFORE="$(cksum "$F" "$TMP/fits.hpgl" "$TMP/wide.hpgl")"
ID=0
while IFS='|' read -r name state want_code want_file input opts; do
  ID=$((ID + 1))
  run_send "$ID" "$state" "$input" "$opts" &
done <<< "$SENDS"
wait

ID=0
while IFS='|' read -r name state want_code want_file input opts; do
  ID=$((ID + 1))
  code="$(cat "$TMP/send-$ID.code")"
  sent="$TMP/sent-$ID.hpgl"
  if [ "$code" != "$want_code" ]; then
    echo "FAIL $name: exit $code (expected $want_code)"
    sed 's/^/     /' "$TMP/send-$ID.log"
    FAILED=1
  elif [ -z "$want_file" ] && [ -f "$sent" ]; then
    echo "FAIL $name: a job was sent"
    FAILED=1
  elif [ -n "$want_file" ] && ! cmp -s "$want_file" "$sent"; then
    echo "FAIL $name: the plotter would not get $want_file"
    FAILED=1
  else
    echo "ok   $name"
  fi
done <<< "$SENDS"

if [ "$BEFORE" = "$(cksum "$F" "$TMP/fits.hpgl" "$TMP/wide.hpgl")" ]; then
  echo "ok   input files are left alone"
else
  echo "FAIL input files were changed"
  FAILED=1
fi

# Setup, with stand-ins for everything it could install or change.
# name | expected exit code | expected calls | answer | installed | plotter
SETUPS="setup creates only the queue when the rest is there|0|lpadmin|n|vpype uv|usb
setup installs vpype with uv|0|uv lpadmin|y|uv|usb
setup prefers an installed pipx over Homebrew|0|pipx lpadmin|y|pipx brew|usb
setup gets uv from Homebrew|0|brew uv lpadmin|y|brew|usb
setup falls back to the uv installer|0|curl uv lpadmin|y||usb
setup installs nothing without a yes|1||n|uv|usb
setup asks for a missing plotter|1||n|vpype|
setup accepts an existing queue without the plotter|0||n|vpype|queue
setup lets the user pick a device it does not know|0|lpadmin usb://acme/Cutter%202?serial=7|2|vpype|other
setup creates no queue without a pick|1|||vpype|other
setup refuses a number that is not in the list|1||3|vpype|other
setup keeps an existing queue when it knows no device|0||2|vpype|queue other
setup opens the installer of the command line tools|1|xcode-select|n|vpype no-tools|usb"

run_setup() { # id, answer, installed, plotter
  local id="$1" answer="$2" installed="$3" plotter="$4"
  local bin="$TMP/setup-$id" code=0
  mkdir -p "$bin" "$bin/home"
  # Each stand-in notes its call. Installers leave behind what they install.
  cat > "$bin/stub" <<'STUB'
#!/bin/bash
name="$(basename "$0")"
add() { ln -s "$BIN/stub" "$BIN/$1"; }
case "$name $*" in
  "xcode-select -p") [ ! -e "$BIN/no-tools" ]; exit ;;
  "lpinfo "*)
    case "$PLOTTER" in
      usb) echo "direct usb://wch.cn/USB2.0%20To%20Serial%20Port" ;;
      *other) printf 'direct usb://acme/%s\n' "Label%20Printer" "Cutter%202?serial=7" ;;
    esac
    exit ;;
  "lpstat "*) case "$PLOTTER" in queue*) exit 0 ;; *) exit 1 ;; esac ;;
  # The device was picked, so note which one: -p queue -E -v uri
  "lpadmin "*) [ "$PLOTTER" = usb ] || name="lpadmin $5" ;;
esac
echo "$name" >> "$BIN/calls"
case "$name" in
  uv|pipx) add vpype ;;
  brew) add uv ;;
  curl) echo "ln -s '$BIN/stub' '$BIN/uv'" ;;
esac
STUB
  chmod +x "$bin/stub"
  for command in lpadmin lpinfo lpstat xcode-select curl $installed; do
    ln -s "$bin/stub" "$bin/$command"
  done
  echo "$answer" | env -i HOME="$bin/home" BIN="$bin" PLOTTER="$plotter" \
    PATH="$bin:/usr/bin:/bin" ./setup.sh >"$bin/log" 2>&1 || code=$?
  echo "$code" > "$bin/code"
}

ID=0
while IFS='|' read -r name want_code want_calls answer installed plotter; do
  ID=$((ID + 1))
  run_setup "$ID" "$answer" "$installed" "$plotter" &
done <<< "$SETUPS"
wait

ID=0
while IFS='|' read -r name want_code want_calls answer installed plotter; do
  ID=$((ID + 1))
  bin="$TMP/setup-$ID"
  code="$(cat "$bin/code")"
  calls="$( (cat "$bin/calls" 2>/dev/null || true) | xargs)"
  if [ "$code" = "$want_code" ] && [ "$calls" = "$want_calls" ]; then
    echo "ok   $name"
  else
    echo "FAIL $name: exit $code (expected $want_code), called '$calls' (expected '$want_calls')"
    sed 's/^/     /' "$bin/log"
    FAILED=1
  fi
done <<< "$SETUPS"

if [ "$FAILED" -ne 0 ]; then
  echo "Fixtures were built with vpype $FIXTURE_VPYPE, installed: $(vpype --version 2>/dev/null || echo none)"
fi
exit "$FAILED"
