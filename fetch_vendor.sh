#!/bin/sh
# Télécharge Chart.js 4.4.0 et MapLibre 4.7.1 dans user/vendor/ (une fois, avec internet). Nécessite Node/npm.
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$ROOT/user/vendor"
T="$(mktemp -d)"; cd "$T"
npm pack chart.js@4.4.0 maplibre-gl@4.7.1 --silent
for f in *.tgz; do mkdir "x-$f" && tar xzf "$f" -C "x-$f"; done
cp x-chart.js-*/package/dist/chart.umd.js "$ROOT/user/vendor/chart.umd.min.js"
cp x-maplibre-gl-*/package/dist/maplibre-gl.js x-maplibre-gl-*/package/dist/maplibre-gl.css "$ROOT/user/vendor/"
ls -l "$ROOT/user/vendor"
