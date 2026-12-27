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
f-speed-no-precut|mirror-test-f.svg|-v 30 -P"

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

if [ "$FAILED" -ne 0 ]; then
  echo "Fixtures were built with vpype $FIXTURE_VPYPE, installed: $(vpype --version 2>/dev/null || echo none)"
fi
exit "$FAILED"
