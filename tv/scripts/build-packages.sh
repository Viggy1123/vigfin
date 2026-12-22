#!/usr/bin/env bash
# Builds the installable TV packages into tv/out/. The Android app is built with Gradle (see .github/workflows/tv-apps.yml).
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf out && mkdir -p out/lg out/samsung

cp shared/index.html shared/launcher.js lg/* out/lg/
npx --yes -p @webos-tools/cli@3.2.6 ares-package --no-minify out/lg -o out
mv out/com.vigfin.tv_*.ipk out/vigfin-lg.ipk

# Unsigned: a Samsung TV only accepts packages signed with your own Samsung certificate, which the installer tools do.
cp shared/index.html shared/launcher.js samsung/* out/samsung/
(cd out/samsung && zip -qr ../vigfin-samsung.wgt .)

(cd roku && zip -qr ../out/vigfin-roku.zip manifest source components images)

rm -r out/lg out/samsung
ls -l out
