#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Undo category-map-v2.py without losing what happened since: put the old tree back from a
copy of the pre-apply backup, keep every find, edit and favorite added after it.

1. Restore the backup taken before the apply into a side database:
     createdb notnew_pre_catmap
     pg_restore -d notnew_pre_catmap --no-owner ../backups/notnew-<stamp>-pre-category-map-v2.dump
2. Dry run, then apply (from the app folder, env loaded):
     uv run --script scripts/category-map-v2-undo.py --pre notnew_pre_catmap
     uv run --script scripts/category-map-v2-undo.py --pre notnew_pre_catmap --apply
3. dropdb notnew_pre_catmap

Finds the apply moved go back to their old category unless someone has moved them since
(those are listed and left alone). Finds, favorites and queue items that landed in a v2-only
category after the apply go to its nearest old ancestor (a new Collectibles find goes to
Curiosities). One transaction; logged in CategoryLog.
"""
import argparse, json, os

import psycopg

BATCH = "category-map-v2-2026-12-19"
# v2-only parents and where their finds go when the old tree comes back.
NEW_PARENT_HOME = {
    "COLLECTIBLES": "CURIOSITIES", "WATCHES_CLOCKS": "WATCHES", "PHOTOGRAPHY": "CAMERAS",
    "ELECTRONICS": "MUSIC_HIFI",
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pre", required=True, help="database restored from the pre-apply backup")
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    url = os.environ["DATABASE_URL"].split("?")[0]
    pre = psycopg.connect(url.rsplit("/", 1)[0] + "/" + a.pre).cursor()
    conn = psycopg.connect(url, autocommit=True)  # so conn.transaction() below is the real, committed transaction
    cur = conn.cursor()

    applied = cur.execute('SELECT min("createdAt") FROM "FindMove" WHERE batch = %s', (BATCH,)).fetchone()[0]
    if not applied:
        raise SystemExit(f"no FindMove rows for {BATCH}: nothing to undo here")
    old = {r[0]: r for r in pre.execute('SELECT key, slug, label, blurb, "parentKey", theme, "sortOrder", "createdAt", "createdByName", "childAxis" FROM "Category"')}
    live_parent = dict(cur.execute('SELECT key, "parentKey" FROM "Category"').fetchall())
    live_slug = dict(cur.execute('SELECT key, slug FROM "Category"').fetchall())

    def home(k):
        """Nearest category of the old tree for a v2-only key."""
        while k not in old:
            k = NEW_PARENT_HOME.get(k) or live_parent[k]
        return k

    new_only = [k for k in live_parent if k not in old]
    back = cur.execute('SELECT m."findId", m."fromKey", m."toKey", f.category FROM "FindMove" m JOIN "Find" f ON f.id = m."findId" WHERE m.batch = %s', (BATCH,)).fetchall()
    stay = [r for r in back if r[3] != r[2]]
    atomic_had = {r[0] for r in pre.execute("SELECT id FROM \"Find\" WHERE 'atomic-age' = ANY(styles)")}
    atomic = [r[0] for r in back if r[1] == "ATOMIC_AGE" and r[0] not in atomic_had]
    later = cur.execute('SELECT count(*) FROM "Find" WHERE category = ANY(%s)', (new_only,)).fetchone()[0] - sum(1 for r in back if r[3] == r[2] and r[2] in new_only)
    print(json.dumps({
        "applied_at": str(applied), "categories_now": len(live_parent), "categories_restored": len(old),
        "v2_only_removed": len(new_only), "finds_moved_back": len(back) - len(stay),
        "finds_moved_since_left_alone": len(stay), "finds_added_since_in_v2_only": later,
        "atomic_style_removed": len(atomic),
    }, indent=1))
    for r in stay[:50]:
        print(f"  left alone (moved since): {r[0]} now {r[3]}, v2 had put it in {r[2]}")
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return

    with conn.transaction():
        cur.execute('UPDATE "Category" SET slug = %s || key, theme = NULL', ("tmp-",))
        for k, slug, label, blurb, _, theme, order, created, by, axis in old.values():
            cur.execute('''INSERT INTO "Category" (key, slug, label, blurb, "parentKey", theme, "sortOrder", "createdAt", "createdByName", "childAxis")
                           VALUES (%s, %s, %s, %s, NULL, %s, %s, %s, %s, %s)
                           ON CONFLICT (key) DO UPDATE SET slug = EXCLUDED.slug, label = EXCLUDED.label, blurb = EXCLUDED.blurb, "parentKey" = NULL,
                             theme = EXCLUDED.theme, "sortOrder" = EXCLUDED."sortOrder", "childAxis" = EXCLUDED."childAxis"''',
                        (k, slug, label, blurb, theme, order, created, by, axis))
        for k, r in old.items():
            if r[4]:
                cur.execute('UPDATE "Category" SET "parentKey" = %s WHERE key = %s', (r[4], k))
        cur.execute('UPDATE "Find" f SET category = m."fromKey" FROM "FindMove" m WHERE m.batch = %s AND m."findId" = f.id AND f.category = m."toKey"', (BATCH,))
        for fid in atomic:
            cur.execute("UPDATE \"Find\" SET styles = array_remove(styles, 'atomic-age') WHERE id = %s", (fid,))
        for qid, cat in pre.execute('SELECT id, category FROM "QueueItem"'):
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE id = %s AND category IS DISTINCT FROM %s', (cat, qid, cat))
        for sid, cat in pre.execute('SELECT id, category FROM "SavedSearch"'):
            cur.execute('UPDATE "SavedSearch" SET category = %s WHERE id = %s', (cat, sid))
        for sid, ck, pk in pre.execute('SELECT id, "categoryKey", "parentKey" FROM "CategorySuggestion"'):
            cur.execute('UPDATE "CategorySuggestion" SET "categoryKey" = %s, "parentKey" = %s WHERE id = %s', (ck, pk, sid))
        for sid, tk, pk in pre.execute('SELECT id, "targetKey", "parentKey" FROM "UserCategorySuggestion"'):
            cur.execute('UPDATE "UserCategorySuggestion" SET "targetKey" = %s, "parentKey" = %s WHERE id = %s', (tk, pk, sid))
        for t in ("FavoriteCategory", "MutedCategory"):
            for uid, ck, created in pre.execute(f'SELECT "userId", "categoryKey", "createdAt" FROM "{t}"'):
                cur.execute(f'INSERT INTO "{t}" ("userId", "categoryKey", "createdAt") VALUES (%s, %s, %s) ON CONFLICT DO NOTHING', (uid, ck, created))
        cur.execute('DELETE FROM "FindCategory" WHERE rule = %s', (BATCH,))
        for fid, ck, origin, rule, created in pre.execute('SELECT "findId", "categoryKey", origin, rule, "createdAt" FROM "FindCategory"'):
            cur.execute('INSERT INTO "FindCategory" ("findId", "categoryKey", origin, rule, "createdAt") SELECT %s, %s, %s, %s, %s WHERE EXISTS (SELECT 1 FROM "Find" WHERE id = %s) ON CONFLICT DO NOTHING',
                        (fid, ck, origin, rule, created, fid))
        for ck, slug, label, kws, pos, src, created in pre.execute('SELECT "categoryKey", slug, label, keywords, position, source, "createdAt" FROM "CategoryModel"'):
            cur.execute('INSERT INTO "CategoryModel" ("categoryKey", slug, label, keywords, position, source, "createdAt") VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING',
                        (ck, slug, label, kws, pos, src, created))
        pre_models = {(r[0], r[1]) for r in pre.execute('SELECT "categoryKey", slug FROM "CategoryModel"')}
        for ck, slug in cur.execute('SELECT "categoryKey", slug FROM "CategoryModel" WHERE "createdAt" <= %s', (applied,)).fetchall():
            if (ck, slug) not in pre_models:
                cur.execute('DELETE FROM "CategoryModel" WHERE "categoryKey" = %s AND slug = %s', (ck, slug))
        # Anything added since into a v2-only category goes to the nearest old one, then those go.
        for k in new_only:
            to = home(k)
            cur.execute('UPDATE "Find" SET category = %s WHERE category = %s', (to, k))
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE category = %s', (to, k))
            cur.execute('UPDATE "SavedSearch" SET category = %s WHERE category = %s', (to, k))
            for t in ("FavoriteCategory", "MutedCategory"):
                cur.execute(f'INSERT INTO "{t}" ("userId", "categoryKey") SELECT "userId", %s FROM "{t}" WHERE "categoryKey" = %s ON CONFLICT DO NOTHING', (to, k))
                cur.execute(f'DELETE FROM "{t}" WHERE "categoryKey" = %s', (k,))
            cur.execute('INSERT INTO "FindCategory" ("findId", "categoryKey", origin, rule) SELECT "findId", %s, origin, rule FROM "FindCategory" WHERE "categoryKey" = %s ON CONFLICT DO NOTHING', (to, k))
            cur.execute('DELETE FROM "FindCategory" WHERE "categoryKey" = %s', (k,))
            cur.execute('DELETE FROM "CategoryModel" WHERE "categoryKey" = %s', (k,))
            cur.execute('UPDATE "CategorySuggestion" SET "categoryKey" = %s WHERE "categoryKey" = %s', (to, k))
            cur.execute('UPDATE "CategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (to, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "targetKey" = %s WHERE "targetKey" = %s', (to, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (to, k))
            cur.execute('UPDATE "CategoryRedirect" SET "toKey" = %s WHERE "toKey" = %s', (to, k))
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
        cur.execute('DELETE FROM "CategoryRedirect" WHERE batch = %s', (BATCH,))
        for slug, fk, tk, batch, created in pre.execute('SELECT "fromSlug", "fromKey", "toKey", batch, "createdAt" FROM "CategoryRedirect"'):
            cur.execute('''INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch, "createdAt") VALUES (%s, %s, %s, %s, %s)
                           ON CONFLICT ("fromSlug") DO UPDATE SET "toKey" = EXCLUDED."toKey", batch = EXCLUDED.batch''', (slug, fk, tk, batch, created))
        # A v2 slug someone may have bookmarked since sends them to the old category.
        for k in new_only:
            slug = live_slug[k]
            if not cur.execute('SELECT 1 FROM "Category" WHERE slug = %s', (slug,)).fetchone():
                cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO NOTHING',
                            (slug, k, home(k), BATCH + "-undo"))
        cur.execute('UPDATE "Category" SET "parentKey" = NULL WHERE key = ANY(%s)', (new_only,))
        cur.execute('DELETE FROM "Category" WHERE key = ANY(%s)', (new_only,))
        cur.execute('DELETE FROM "CategoryRedirect" r USING "Category" c WHERE r."fromSlug" = c.slug')
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', NULL, %s, \'category-map-v2-undo.py\')',
                    (json.dumps({"undo": BATCH, "left_alone": [r[0] for r in stay]}),))
    print("undone")


if __name__ == "__main__":
    main()
