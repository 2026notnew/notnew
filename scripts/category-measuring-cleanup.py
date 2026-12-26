#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Measuring & Layout cleanup (2026-12-26). The old keyword rules ("square", "level", "gauge",
"caliper", "rule") pulled skillets, glasses, fishing reels, model trains and bike brakes into
TOOLS_MEASURING. This moves the ones that are plainly something else to the category they
belong in, by (source, title) rules, and gives Measuring & Layout its own description.
Real surveying instruments (theodolites, transits, slide rules) stay: they fit the theme.

Only finds currently in TOOLS_MEASURING move. A rule whose target category can't be found
(by slug, first candidate that exists) is skipped and reported, never guessed.

Dry run by default: writes docs/measuring-fix/moves.tsv. --apply: one transaction, FindMove
batch measuring-cleanup-2026-12-26. --undo: moves them back (finds moved since are left alone).

Usage (from the app folder, env loaded; take a pg_dump first):
  uv run --script scripts/category-measuring-cleanup.py [--apply | --undo]
"""
import argparse, collections, json, os, re
from pathlib import Path

import psycopg

BATCH = "measuring-cleanup-2026-12-26"
KEY = "TOOLS_MEASURING"
BLURB = ("Rules, levels, squares, bevels, plumb bobs, dividers, gauges and surveying instruments "
         "for laying out and checking work, from boxwood folding rules to brass transits.")


def R(s):
    return re.compile(s, re.I)


# (source regex or None for any, title regex, [candidate target slugs], why)
RULES = [
    (R(r"cycle limited"), R(r"."), ["cycling", "bicycles"], "bike brake part"),
    (R(r"cast & clara bell|cast and clara bell"), R(r"skillet|pan\b|griddle"), ["kitchenalia"], "cookware"),
    (R(r"retro solstice"), R(r"glass"), ["barware", "glass"], "drinking glasses"),
    (R(r"dockerills"), R(r"hornby|brimtoy|train"), ["hornby", "trains", "train-accessories-stations"], "model railway"),
    (R(r"brother'?s antique"), R(r"level wind|reel"), ["fishing-hunting"], "fishing reel"),
    (R(r"troc leuven"), R(r"coffee ?table"), ["coffee-tables"], "furniture"),
    (R(r"rex haus"), R(r"mirror"), ["home-design", "furniture"], "mirror"),
    (R(r"antiquities warehouse"), R(r"planter"), ["garden-pieces"], "planter"),
    (R(r"antiquities warehouse"), R(r"window"), ["architectural-salvage", "stained-glass-windows"], "window"),
    (R(r"antiquities warehouse"), R(r"marble.*plate|plate.*marble"), ["home-design"], "tableware"),
    (R(r"antiquities warehouse"), R(r"combustion engineering.*gauge|brass gauge on iron stand"), ["science-technology"], "industrial gauge"),
    (R(r"anthology jewell"), R(r"diamond|stud"), ["jewelry"], "jewelry"),
    (R(r"paul fraser"), R(r"stamp|british rule"), ["ephemera-autographs"], "stamp"),
    (R(r"paul fraser"), R(r"sketch|canvas"), ["art-posters", "art"], "artwork"),
    (R(r"golden age posters"), R(r"madison square garden"), ["posters"], "poster"),
    (R(r"the box sf"), R(r"furnace|trade card"), ["advertising", "ephemera-autographs"], "trade card"),
    (R(r"ted dawson"), R(r"reyrolle|kw"), ["science-technology"], "electrical meter"),
    (R(r"ted dawson"), R(r"handle"), ["woodworking", "tool-storage"], "tool handle"),
    (R(r"jim bode"), R(r"fireplace trammel|square.?head hammer"), ["blacksmith-farrier"], "hearth/smith item"),
    (R(r"lannan"), R(r"fluid level"), ["science-technology"], "industrial gauge"),
    (R(r"industrial artifacts"), R(r"cable gauge"), ["science-technology"], "industrial gauge"),
]


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--apply", action="store_true")
    g.add_argument("--undo", action="store_true")
    ap.add_argument("--report", default="docs/measuring-fix")
    a = ap.parse_args()
    conn = psycopg.connect(os.environ["DATABASE_URL"].split("?")[0], autocommit=True)
    cur = conn.cursor()
    if a.undo:
        return undo(conn, cur)

    slugs = {s: k for k, s in cur.execute('SELECT key, slug FROM "Category"').fetchall()}
    rows = cur.execute('SELECT id, title, "sourceName" FROM "Find" WHERE category = %s AND status <> \'REJECTED\'', (KEY,)).fetchall()
    moves, skipped = [], collections.Counter()
    for fid, title, src in rows:
        for sr, tr, cands, why in RULES:
            if sr.search(src or "") and tr.search(title or ""):
                to = next((slugs[c] for c in cands if c in slugs), None)
                if to:
                    moves.append((fid, to, why, src, title))
                else:
                    skipped[f"{cands[0]} ({why})"] += 1
                break
    rep = Path(a.report)
    rep.mkdir(parents=True, exist_ok=True)
    with open(rep / "moves.tsv", "w") as fh:
        fh.write("id\tto\twhy\tsource\ttitle\n" + "".join("\t".join(m) + "\n" for m in sorted(moves, key=lambda m: (m[1], m[3] or "", m[4]))))
    print(json.dumps({"considered": len(rows), "moves": len(moves), "by_target": dict(collections.Counter(m[1] for m in moves)),
                      "skipped_no_target": dict(skipped)}, indent=1))
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return
    with conn.transaction():
        for fid, to, why, _, _ in moves:
            cur.execute('UPDATE "Find" SET category = %s WHERE id = %s AND category = %s', (to, fid, KEY))
            cur.execute('INSERT INTO "FindMove" (id, "findId", "fromKey", "toKey", "alsoIn", rule, batch) VALUES (gen_random_uuid()::text, %s, %s, %s, %s, %s, %s)',
                        (fid, KEY, to, [], why, BATCH))
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
        old = cur.execute('SELECT blurb FROM "Category" WHERE key = %s', (KEY,)).fetchone()[0]
        cur.execute('UPDATE "Category" SET blurb = %s WHERE key = %s', (BLURB, KEY))
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'category-measuring-cleanup.py\')',
                    (KEY, json.dumps({"batch": BATCH, "moved": len(moves), "old_blurb": old})))
    print("applied")


def undo(conn, cur):
    log = cur.execute('SELECT detail FROM "CategoryLog" WHERE "actorName" = \'category-measuring-cleanup.py\' ORDER BY "createdAt" DESC LIMIT 1').fetchone()
    detail = (log[0] if isinstance(log[0], dict) else json.loads(log[0])) if log else {}
    with conn.transaction():
        cur.execute('UPDATE "Find" f SET category = m."fromKey" FROM "FindMove" m WHERE m.batch = %s AND m."findId" = f.id AND f.category = m."toKey"', (BATCH,))
        cur.execute('UPDATE "Category" SET blurb = %s WHERE key = %s', (detail.get("old_blurb", ""), KEY))
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
    print("undone")


if __name__ == "__main__":
    main()
