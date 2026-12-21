# Undo: Footwear > Sneakers (12/20/26)

Batch: `sneakers-category-2026-12-20`
Backup taken right before apply: `~/notnew-server/backups/notnew-pre-sneakers-20261220-191115.dump`

1. `moves.tsv` `queue` rows: set "QueueItem".category back to `from`.
2. `queue-also` rows: `UPDATE "QueueItem" SET "alsoIn" = array_remove("alsoIn", 'CLOTHING_FOOTWEAR_SNEAKERS')`.
3. `DELETE FROM "FindCategory" WHERE rule LIKE 'sneakers-category-2026-12-20:%'`
4. `DELETE FROM "SavedSearch" WHERE category = 'CLOTHING_FOOTWEAR_SNEAKERS'` (the six eBay searches).
5. `DELETE FROM "CategoryModel" WHERE "categoryKey" = 'CLOTHING_FOOTWEAR_SNEAKERS'`, then delete the categories
   CLOTHING_FOOTWEAR_SNEAKERS and CLOTHING_FOOTWEAR once empty.
6. Code: revert the commit. Eco Depot's skipTitle goes back to `\b(199[5-9]|20[0-2]\d)\b`.
