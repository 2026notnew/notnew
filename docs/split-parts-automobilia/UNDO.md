# Undo: Parts & Automobilia split (12/20/26)

Batch: `split-parts-automobilia-2026-12-20`
Backup taken before apply: `~/notnew-server/backups/notnew-pre-automobilia-split-20261220-111232.dump`

## Full restore (loses anything written after 11:12 on 12/20)

    pg_restore --clean --if-exists -d "$DATABASE_URL" ~/notnew-server/backups/notnew-pre-automobilia-split-20261220-111232.dump

## Targeted revert

`moves.tsv` lists every find and queue item moved (kind, id, from, to). To put them back:

1. For each `find` row: `UPDATE "Find" SET category = <from> WHERE id = <id>`; delete its `FindMove` rows where `batch = 'split-parts-automobilia-2026-12-20'`.
2. For each `queue` row: `UPDATE "QueueItem" SET category = <from> WHERE id = <id>`.
3. `DELETE FROM "CategoryRedirect" WHERE batch = 'split-parts-automobilia-2026-12-20'`; set the `parts` redirect back to `AUTOMOTIVE_AUTOMOBILIA`.
4. Delete the new categories once empty (AUTOMOBILIA_*, CARS_PARTS*, MOTORCYCLES_PARTS) and set AUTOMOTIVE_AUTOMOBILIA back to label "Parts & Automobilia", slug `parts-automobilia`.
5. SavedSearch rows cmx0xec32000iqtudbc2fmby0 and cmx0xec32000jqtudgcowbf1x: category back to MOTORCYCLES.

## Finder files (not in git)

Originals of findgen.py, overrides.py, shops.json and batches/2026-12-20/m/selm.py are in
`~/notnew-server/finder/findgen/.bak-automobilia-20261220/`. Copy them back to undo.
