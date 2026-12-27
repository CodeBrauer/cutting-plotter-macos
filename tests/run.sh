#!/usr/bin/env bash
# run.sh -- compare the HPGL built by ./plot with the reference fixtures.
#
# Always builds with -o, so nothing is ever sent to a plotter.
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
f-frame-mirror-60mm|mirror-test-f.svg|-f 5 -m -w 60"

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

# name | expected exit code | output file expected | plot options
# The queue does not exist, so a broken check cannot reach a plotter.
LIMITS="fits exactly with frame|0|yes|-w 620 -f 5
frame makes it too wide|1|no|-w 625 -f 5
too wide is refused|1|no|-w 700
too wide is written with -O|3|yes|-w 700 -O
frame of 0 mm is refused|2|no|-f 0"

check_limit() {
  local name="$1" want_code="$2" want_file="$3" opts="$4"
  local out="$TMP/limit.hpgl" code=0 file=no
  rm -f "$out"
  # shellcheck disable=SC2086
  ./plot -d "$DEVICE" -q no-such-queue $opts -o "$out" tests/mirror-test-f.svg \
    >"$TMP/limit.log" 2>&1 </dev/null || code=$?
  [ -f "$out" ] && file=yes
  if [ "$code" = "$want_code" ] && [ "$file" = "$want_file" ]; then
    echo "ok   $name"
  else
    echo "FAIL $name: exit $code, file $file (expected exit $want_code, file $want_file)"
    FAILED=1
  fi
}

while IFS='|' read -r name code file opts; do
  check_limit "$name" "$code" "$file" "$opts"
done <<< "$LIMITS"

if REFUSED="$(./plot -d "$DEVICE" -q no-such-queue -O tests/mirror-test-f.svg 2>&1)" \
   || [[ "$REFUSED" != *"-O only works together with -o"* ]]; then
  echo "FAIL -O without -o must be refused: $REFUSED"
  FAILED=1
else
  echo "ok   -O without -o is refused"
fi

if [ "$FAILED" -ne 0 ]; then
  echo "Fixtures were built with vpype $FIXTURE_VPYPE, installed: $(vpype --version 2>/dev/null || echo none)"
fi
exit "$FAILED"
