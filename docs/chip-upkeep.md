# How model chips get picked up

- **New find from the importer** (`scripts/import-finds.ts`): chips are matched from the title with the chips in the database at that moment, stored on the queue item, and copied to the find on Approve.
- **Finds made by hand** (admin form) and category moves (`category-actions.ts`) also match on save.
- **Saved-search sourcing** (`src/lib/sourcing/run.ts`) does not match; those items get chips at the next `models.ts --assign`.
- **A new chip** exists only after `npx tsx scripts/models.ts --add config/<file>.json --assign`. Editing the config alone changes nothing live.
- **A find whose name has no chip** just has no chip. It is still listed under "All Music".
- **Proposals:** `npx tsx scripts/propose-chips.ts [CATEGORY_KEY]` lists names that appear in 2+ titles and match no chip (read only). The night run writes it to `logs/chip-proposals-<date>.txt`; Chris says which become chips.

Night run steps (deploy/night-process.sh, before the Claude step):

    step "assign chips" "${TSX[@]}" scripts/models.ts --assign
    step "chip proposals" bash -c '"${0}" "${@}" > "$ROOT/logs/chip-proposals-$(date +%F).txt"' "${TSX[@]}" scripts/propose-chips.ts
