#!/bin/sh
# Ships the site to brach and restarts it. The database lives outside the synced folder.
set -eu
cd "$(dirname "$0")/.."
# The CLI ships from brach too, so the command people paste runs exactly what is deployed here.
npm pack --silent --pack-destination site >/dev/null && mv site/claudewrapped-*.tgz site/cli.tgz
rsync -a --delete story.html roast.mjs stats.mjs site brach:airecap/
ssh brach 'systemctl --user restart airecap && sleep 1 && curl -fsS -o /dev/null -w "brach says %{http_code}\n" http://127.0.0.1:8630/'
