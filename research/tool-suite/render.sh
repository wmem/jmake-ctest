#!/bin/sh
# Mirror just the edoc sources. Build statuses and all tool caches stay outside work.
set -eu
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
mkdir -p "$d/docs"
cp -R docs/guide docs/spec docs/plan docs/development docs/index.mdoc docs/edoc.config.js "$d/docs/"
(
  cd "$d"
  export EDOC_WORKERS=2
  edoc validate --format text
  edoc outline --depth 2 --format text
  edoc build --format html --workers 2
)
cp "$d/docs/jmake-review.html" docs/jmake-review.html
