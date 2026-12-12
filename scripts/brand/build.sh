#!/usr/bin/env bash
# Rebuild the GymOn orange-mascot artwork and website download kit.
# Requires Python 3, Node dependencies from the repository root, ImageMagick, and resvg-js.
set -euo pipefail
cd "$(dirname "$0")/../.."
python3 scripts/brand/build-assets.py
