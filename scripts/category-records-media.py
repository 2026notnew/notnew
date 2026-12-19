#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Records becomes Records & Media (2026-12-19): one parent for every recorded-media
format, by format first. The record genres (Rock, Jazz, Soul & Funk...) move under
Vinyl; tapes, CDs, VHS and laserdisc/film prints get their own subs; Music
Memorabilia stays. Movie genre is a filter, not a sub. Players and decks stay in
Electronics (a title naming a player, deck, recorder or Walkman is never media).

The key stays MUSIC_RECORDS. The old slug (records) redirects to the new one, and
paths under it keep working: the genre subs keep their keys and slugs, only their
parent changes. A format sub is created only when a find lands in it (the site shows
an empty category as a dead end); the others wait in FORMATS for their first find.

Dry run by default: prints what would change and writes docs/records-media/.
--apply: one transaction, logged as FindMove batch records-media-2026-12-19.
--undo: puts Records back as it was before --apply, keeping anything added since
(see docs/records-media/UNDO.md).

Usage (from the app folder, env loaded): uv run --script scripts/category-records-media.py [--apply | --undo]
"""
import argparse, collections, json, os, re
from pathlib import Path

import psycopg

BATCH = "records-media-2026-12-19"
PARENT = "MUSIC_RECORDS"
OLD = {"label": "Records", "slug": "records", "blurb": "Records by genre, and music memorabilia.", "childAxis": "genre"}
NEW = {"label": "Records & Media", "slug": "records-media", "childAxis": "format",
       "blurb": "Vinyl by genre, tapes, CDs, VHS, laserdisc and film, and music memorabilia."}
VINYL = ("RECORDS_VINYL", "Vinyl", "vinyl")
GENRES = ["MUSIC_RECORDS_ROCK_POP", "MUSIC_RECORDS_JAZZ", "MUSIC_RECORDS_SOUL_FUNK_R_B", "RECORDS_BLUES",
          "RECORDS_COUNTRY_FOLK", "MUSIC_RECORDS_ELECTRONIC_DANCE", "RECORDS_CLASSICAL", "RECORDS_SOUNDTRACKS",
          "MUSIC_RECORDS_REGGAE_SKA"]
MEMORABILIA = "RECORDS_MEMORABILIA"


def W(*words):
    return re.compile(r"(?<![a-z0-9])(" + "|".join(words) + r")(?![a-z0-9])", re.I)


# Tried in order; the first match decides. Vinyl is everything else.
FORMATS = [
    ("RECORDS_TAPES", "Tapes", "tapes", W(r"cassettes?", r"8-track", r"8 track", r"eight[- ]track", r"reel[- ]to[- ]reel tape", r"pre-?recorded tape", r"tape")),
    ("RECORDS_CDS", "CDs", "cds", W(r"cds?", r"compact discs?", r"cd single", r"minidisc")),
    ("RECORDS_VHS", "VHS", "vhs", W(r"vhs", r"betamax", r"videocassette", r"video tape")),
    ("RECORDS_LASERDISC_FILM", "Laserdisc & Film", "laserdisc-film",
     W(r"laser ?discs?", r"\bld\b", r"(8|16|35) ?mm (film|print|reel)", r"super ?8 (film|reel)", r"film (print|reel)s?")),
]
PLAYER = W(r"players?", r"decks?", r"recorders?", r"walkman", r"discman", r"changer", r"receiver", r"machine", r"projector", r"camera", r"echo", r"delay")


def fmt(title):
    if PLAYER.search(title):
        return None
    for key, _, _, rx in FORMATS:
        if rx.search(title):
            return key
    return None


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--apply", action="store_true")
    g.add_argument("--undo", action="store_true")
    ap.add_argument("--report", default="docs/records-media")
    a = ap.parse_args()
    conn = psycopg.connect(os.environ["DATABASE_URL"].split("?")[0], autocommit=True)  # so conn.transaction() below is the real, committed transaction
    cur = conn.cursor()
    if a.undo:
        return undo(conn, cur)

    parent = cur.execute('SELECT label, slug FROM "Category" WHERE key = %s', (PARENT,)).fetchone()
    if parent != (OLD["label"], OLD["slug"]):
        raise SystemExit(f"Records is already {parent}: applied before, or changed by hand. Nothing done.")
    tree_keys = [PARENT, MEMORABILIA] + GENRES
    finds = cur.execute('SELECT id, category, title, status FROM "Find" WHERE category = ANY(%s) AND status <> \'REJECTED\'', (tree_keys,)).fetchall()
    queued = cur.execute('SELECT id, category, title FROM "QueueItem" WHERE category = ANY(%s) AND status = \'QUEUED\'', (tree_keys,)).fetchall()
    # Media-looking finds elsewhere are listed for a look, never moved: so far they are all players.
    outside = [r for r in cur.execute('SELECT id, category, title FROM "Find" WHERE NOT (category = ANY(%s)) AND status <> \'REJECTED\'', (tree_keys,)).fetchall()
               if fmt(r[2]) and r[1] not in ("VIDEO_GAMES",)]

    def place(old, title):
        if old == MEMORABILIA:
            return old, "memorabilia stays"
        f = fmt(title)
        if f:
            return f, "format"
        return (VINYL[0], "vinyl (no other format named)") if old == PARENT else (old, "vinyl genre, now under Vinyl")

    placed = {fid: place(old, t) for fid, old, t, _ in finds}
    qplaced = {qid: place(old, t) for qid, old, t in queued}
    used = collections.Counter(k for k, _ in list(placed.values()) + list(qplaced.values()))
    formats = [(k, l, s) for k, l, s, _ in FORMATS if used[k]]
    waiting = [l for k, l, _, _ in FORMATS if not used[k]]
    approved = {fid for fid, _, _, st in finds if st == "APPROVED"}
    count = collections.Counter(placed[f][0] for f in approved)
    labels = dict(cur.execute('SELECT key, label FROM "Category" WHERE key = ANY(%s)', (tree_keys,)).fetchall())
    labels.update({VINYL[0]: VINYL[1], **{k: l for k, l, _ in formats}})
    moved = [(fid, old, placed[fid][0], placed[fid][1], t) for fid, old, t, _ in finds if placed[fid][0] != old]

    rep = Path(a.report)
    rep.mkdir(parents=True, exist_ok=True)
    vinyl_total = count[VINYL[0]] + sum(count[g] for g in GENRES)
    kids = [("Vinyl", f"  - Vinyl — {vinyl_total}" + (f" ({count[VINYL[0]]} directly)" if count[VINYL[0]] else "")
             + "".join(f"\n    - {labels[g]} — {count[g]}" for g in sorted(GENRES, key=lambda g: labels[g].lower())))]
    kids += [(l, f"  - {l} — {count[k]}") for k, l, _ in formats] + [(labels[MEMORABILIA], f"  - {labels[MEMORABILIA]} — {count[MEMORABILIA]}")]
    lines = [f"- {NEW['label']} — {sum(count.values())}"] + [x for _, x in sorted(kids, key=lambda kv: kv[0].lower())]
    with open(rep / "tree.md", "w") as fh:
        fh.write("# Records & Media: dry run\n\nApproved finds per category after the change, alphabetical as the site shows them.\n\n" + "\n".join(lines) + "\n")
    with open(rep / "moves.tsv", "w") as fh:
        fh.write("id\tfrom\tto\trule\ttitle\n" + "".join(f"{r[0]}\t{r[1]}\t{r[2]}\t{r[3]}\t{r[4]}\n" for r in moved))
    with open(rep / "outside.tsv", "w") as fh:
        fh.write("id\tcategory\tformat it named\ttitle (listed only, not moved)\n" + "".join(f"{r[0]}\t{r[1]}\t{fmt(r[2])}\t{r[2]}\n" for r in outside))
    summary = {"finds_in_records": len(finds), "approved": len(approved), "queued": len(queued), "moved": len(moved),
               "moved_by_rule": dict(collections.Counter(r[3] for r in moved)), "formats_created": [l for _, l, _ in formats],
               "formats_waiting_for_a_find": waiting, "media_finds_outside_records": len(outside), "tree": lines}
    json.dump(summary, open(rep / "summary.json", "w"), indent=1, ensure_ascii=False)
    print(json.dumps(summary, indent=1, ensure_ascii=False))
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return

    with conn.transaction():
        cur.execute('UPDATE "Category" SET label = %s, slug = %s, blurb = %s, "childAxis" = %s WHERE key = %s',
                    (NEW["label"], NEW["slug"], NEW["blurb"], NEW["childAxis"], PARENT))
        cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO UPDATE SET "toKey" = EXCLUDED."toKey", batch = EXCLUDED.batch',
                    (OLD["slug"], PARENT, PARENT, BATCH))
        for k, label, slug in [VINYL] + formats:
            cur.execute('INSERT INTO "Category" (key, slug, label, blurb, "parentKey", "sortOrder", "childAxis", "createdByName") VALUES (%s, %s, %s, \'\', %s, 0, %s, %s)',
                        (k, slug, label, PARENT, "genre" if k == VINYL[0] else None, "category-records-media.py"))
        cur.execute('UPDATE "Category" SET "parentKey" = %s WHERE key = ANY(%s)', (VINYL[0], GENRES))
        for fid, old, to, why, _ in moved:
            cur.execute('UPDATE "Find" SET category = %s WHERE id = %s AND category = %s', (to, fid, old))
            cur.execute('INSERT INTO "FindMove" (id, "findId", "fromKey", "toKey", "alsoIn", rule, batch) VALUES (gen_random_uuid()::text, %s, %s, %s, %s, %s, %s)',
                        (fid, old, to, [], why, BATCH))
        for qid, (to, _) in qplaced.items():
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE id = %s', (to, qid))
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'category-records-media.py\')',
                    (PARENT, json.dumps({**summary, "batch": BATCH, "queued_moves": {q: v[0] for q, v in qplaced.items()}}, ensure_ascii=False)))
    print("applied")


def undo(conn, cur):
    made = [VINYL[0]] + [k for k, _, _, _ in FORMATS]
    live = [k for (k,) in cur.execute('SELECT key FROM "Category" WHERE key = ANY(%s)', (made,)).fetchall()]
    if not live:
        raise SystemExit("Records & Media isn't applied here: nothing to undo.")
    back = cur.execute('SELECT m."findId", m."fromKey", m."toKey", f.category FROM "FindMove" m JOIN "Find" f ON f.id = m."findId" WHERE m.batch = %s', (BATCH,)).fetchall()
    stay = [r for r in back if r[3] != r[2]]
    print(json.dumps({"finds_moved_back": len(back) - len(stay), "finds_moved_since_left_alone": len(stay),
                      "categories_removed": live}, indent=1))
    with conn.transaction():
        cur.execute('UPDATE "Find" f SET category = m."fromKey" FROM "FindMove" m WHERE m.batch = %s AND m."findId" = f.id AND f.category = m."toKey"', (BATCH,))
        # Whatever reached Vinyl or a format sub since goes to the parent, as before the change.
        for k in live:
            cur.execute('UPDATE "Find" SET category = %s WHERE category = %s', (PARENT, k))
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE category = %s', (PARENT, k))
            cur.execute('UPDATE "SavedSearch" SET category = %s WHERE category = %s', (PARENT, k))
            for t in ("FavoriteCategory", "MutedCategory"):
                cur.execute(f'INSERT INTO "{t}" ("userId", "categoryKey") SELECT "userId", %s FROM "{t}" WHERE "categoryKey" = %s ON CONFLICT DO NOTHING', (PARENT, k))
                cur.execute(f'DELETE FROM "{t}" WHERE "categoryKey" = %s', (k,))
            cur.execute('INSERT INTO "FindCategory" ("findId", "categoryKey", origin, rule) SELECT "findId", %s, origin, rule FROM "FindCategory" WHERE "categoryKey" = %s ON CONFLICT DO NOTHING', (PARENT, k))
            cur.execute('DELETE FROM "FindCategory" WHERE "categoryKey" = %s', (k,))
            cur.execute('DELETE FROM "CategoryModel" WHERE "categoryKey" = %s', (k,))
            cur.execute('UPDATE "CategorySuggestion" SET "categoryKey" = %s WHERE "categoryKey" = %s', (PARENT, k))
            cur.execute('UPDATE "CategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (PARENT, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "targetKey" = %s WHERE "targetKey" = %s', (PARENT, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (PARENT, k))
            cur.execute('UPDATE "CategoryRedirect" SET "toKey" = %s WHERE "toKey" = %s', (PARENT, k))
        cur.execute('UPDATE "Category" SET "parentKey" = %s WHERE key = ANY(%s)', (PARENT, GENRES))
        # Bookmarks of the new slugs land on Records.
        for k, slug in cur.execute('SELECT key, slug FROM "Category" WHERE key = ANY(%s)', (live,)).fetchall():
            cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO NOTHING', (slug, k, PARENT, BATCH + "-undo"))
        cur.execute('DELETE FROM "Category" WHERE key = ANY(%s)', (live,))
        cur.execute('DELETE FROM "CategoryRedirect" WHERE batch = %s', (BATCH,))
        cur.execute('UPDATE "Category" SET label = %s, slug = %s, blurb = %s, "childAxis" = %s WHERE key = %s', (OLD["label"], OLD["slug"], OLD["blurb"], OLD["childAxis"], PARENT))
        cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO NOTHING', (NEW["slug"], PARENT, PARENT, BATCH + "-undo"))
        cur.execute('DELETE FROM "CategoryRedirect" r USING "Category" c WHERE r."fromSlug" = c.slug')
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'category-records-media.py\')',
                    (PARENT, json.dumps({"undo": BATCH, "left_alone": [r[0] for r in stay]})))
    print("undone")


if __name__ == "__main__":
    main()
