#!/bin/bash
# Run on Minimalist AT the cutover (after Chris approves moving moderation to the live site):
# stops the nightly Minimalist -> live catalog push. Its scripts stay in deploy/catalog-sync/.
set -euo pipefail
P=~/Library/LaunchAgents/com.notnew.catalog-sync.plist
launchctl bootout "gui/$(id -u)/com.notnew.catalog-sync" 2>/dev/null || true
[[ -f $P ]] && mv "$P" "$P.retired-$(date +%Y%m%d)"
echo "catalog sync retired. Undo: mv the .retired file back and launchctl bootstrap gui/$(id -u) $P"
