# Undo: brand ads and dealer signs (12/21/26)

Batch: `brand-ads-2026-12-21`
Backup taken before apply: `~/notnew-server/backups/notnew-pre-brand-ads-20261220-191631.dump`
Source: `~/Claude/notnew-brand-ads-preview.tsv`, applied by `apply.py` here with Chris's check-row defaults (see OVERRIDE in the script). `applied.tsv` lists every row: from, to, cross-lists actually added.

Result: 5 new categories, 50 finds moved (FindMove rows), 72 FindCategory cross-lists (rule `brand-ads-2026-12-21: <kind>`).

## Full restore (loses anything written after 19:16 PT on 12/20)

    pg_restore --clean --if-exists -d "$DATABASE_URL" ~/notnew-server/backups/notnew-pre-brand-ads-20261220-191631.dump

## Targeted revert (one transaction)

    BEGIN;
    UPDATE "Find" f SET category = m."fromKey" FROM "FindMove" m
      WHERE m.batch = 'brand-ads-2026-12-21' AND m."findId" = f.id AND f.category = m."toKey";
    DELETE FROM "FindMove" WHERE batch = 'brand-ads-2026-12-21';
    DELETE FROM "FindCategory" WHERE rule LIKE 'brand-ads-2026-12-21:%';
    DELETE FROM "Category" WHERE key IN ('ADVERTISING_WATCHES_ROLEX','ADVERTISING_WATCHES_OMEGA',
      'ADVERTISING_WATCHES_TAG_HEUER','ADVERTISING_WATCHES','ADVERTISING_CAMERAS');
    COMMIT;

The Category delete fails if anything else was filed into the new categories since; move those first.
Moves cleared `subcategories` on the moved finds (only Posters uses it, and no poster moved).

## Not in git

Nothing in the repo tree changed. Category rows live only in the DB, like watch-brands and tools-garage.
