#!/usr/bin/env bash
# Watches the opening of each scene-bearing beat on the built snapshot and writes a contact sheet per beat.
# Usage: test/story/tour.sh <base url> <seconds> chapter:lead:beat ...
set -u
base=$1; secs=$2; shift 2
cd "$(dirname "$0")/../.."
for spec in "$@"; do
  IFS=: read -r ch lead beat <<<"$spec"
  tag="_${lead}_b${beat}"
  rm -f out/story/watch-${ch}${tag}-*.png
  timeout $((secs + 60)) node test/story/run.mjs --base "$base" --only none --chapter "$ch" --lead "$lead" --beat "$beat" --watch --seconds "$secs" --every 2.5 --tag="$tag" > "out/story/tour-${ch}${tag}.log" 2>&1
  echo "$spec $(grep -c '^still' out/story/tour-${ch}${tag}.log) stills, $(grep -c 'FAIL' out/story/tour-${ch}${tag}.log) fails"
  python3 -I test/story/sheet.py "out/story/sheet-${ch}${tag}.png" 4 $(ls out/story/watch-${ch}${tag}-*.png | head -24)
done
