#!/bin/sh
# Ships the site to brach and restarts it. The database lives outside the synced folder.
set -eu
cd "$(dirname "$0")/.."
rsync -a --delete story.html roast.mjs stats.mjs site brach:airecap/
ssh brach 'systemctl --user restart airecap && sleep 1 && curl -fsS -o /dev/null -w "brach says %{http_code}\n" http://127.0.0.1:8630/'
