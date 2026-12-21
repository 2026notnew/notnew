# Undo: posters by subject (12/20/26)

Batch: `posters-subject-parents-2026-12-20`
Backup taken right before apply: `~/notnew-server/backups/notnew-pre-posters-20261220-190538.dump`

## Full restore (loses anything written after 19:05 on 12/20)

    pg_restore --clean --if-exists -d "$DATABASE_URL" ~/notnew-server/backups/notnew-pre-posters-20261220-190538.dump

## Targeted revert

`moves.tsv` lists every move and every secondary listing added.

1. `find` / `queue` rows: set `category` back to `from` on "Find" / "QueueItem".
2. `DELETE FROM "FindMove" WHERE batch = 'posters-subject-parents-2026-12-20'`
3. `DELETE FROM "FindCategory" WHERE rule LIKE 'posters-subject-parents-2026-12-20:%'`
4. `queue-also` rows: `array_remove("alsoIn", <to>)` on those QueueItems.
5. `DELETE FROM "CategoryRedirect" WHERE batch = 'posters-subject-parents-2026-12-20'`
6. Categories: POSTERS_ADVERTISING_AUTOMOTIVE back to label "Motor Racing", slug `motor-racing`; POSTERS_ADVERTISING_AVIATION back to "Aviation", slug `aviation`; delete POSTERS_RAIL_TRAVEL once empty.
7. Racing chip: `DELETE FROM "CategoryModel" WHERE "categoryKey" = 'POSTERS_ADVERTISING_AUTOMOTIVE' AND slug = 'racing'`, then `npx tsx scripts/models.ts --assign`.

## Finder (not in git)

findgen.py's poster-lock branch now checks rules by category instead of `R[:4]` (the 12/20 toy rules had shifted
that slice) and sends railway posters to POSTERS_RAIL_TRAVEL. The pre-12/20 original is in
`~/notnew-server/finder/findgen/.bak-automobilia-20261220/findgen.py`.
