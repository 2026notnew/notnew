# Undo: watch brands (2026-12-20)

Backup taken first: `~/notnew-server/backups/notnew-pre-watchbrands-20261220-125346.dump`.

Script undo (keeps anything changed since, puts back what the batch moved):

    node ../deploy/with-env.mjs . npx tsx scripts/watch-brands.ts --undo

It moves the batch's finds (FindMove batch `watch-brands-2026-12-20`) and queue items (CategoryLog APPLY_TREE detail) back,
sends anything that reached a new maker since to Wristwatches, deletes the 13 maker categories and their Theme rows,
re-opens the suggestions it marked created, and puts the Genève slugs back.

Code undo: revert the PR. The old slugOf() dropped accented letters, so with it reverted the next accepted
"Genève" suggestion would get a gen-ve slug again.
