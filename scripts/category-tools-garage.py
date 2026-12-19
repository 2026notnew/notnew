#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Tools becomes Tools & Garage (2026-12-19), with subs by trade:
Woodworking (Planes, Saws, Chisels & Edge Tools, Braces & Drills under it; cooper's,
wheelwright's and chairmaker's tools at Woodworking itself), Metalworking & Machinist,
Automotive & Garage, Blacksmith & Farrier, Measuring & Layout, Tool Storage,
Hardware & Locks, Catalogs & Literature. Maker, era and material are filters;
salesman sample and miniature are tags, not categories.

Tiebreakers (docs/categories.md):
- Fixes, makes or measures: Tools & Garage. Held, pumped, sold or advertised fuel or
  oil: Motoring › Petroliana. A car-specific factory tool kit: Motoring › Parts &
  Automobilia (so a railroad's locks and keys stay in Motoring › Rail, too).
- Bench gear goes with the trade it was made for (a patternmaker's vise is
  Woodworking, a blacksmith's bench vise Blacksmith & Farrier).
- Micrometers, verniers, dial indicators, height and thickness gauges: Machinist.
  Rules, levels and squares: Measuring & Layout.
- Pocket knives: Collectibles › Knives. Tool-brand signs and displays: Collectibles ›
  Advertising & Signs, maker as a filter.
- Leatherworking waits until about 15 finds; its tools stay at Tools & Garage.

Every key stays. Renamed and re-slugged categories get a CategoryRedirect from their
old slug; paths under them keep working. A new sub is created only when a find lands
in it. Finds are placed by OUT (misfiles that belong elsewhere), IN (tools filed
elsewhere), then the trade RULES in order; anything no rule names stays where it is.

Dry run by default: writes docs/tools-garage/. --apply: one transaction, FindMove
batch tools-garage-2026-12-19. --undo: puts Tools back as it was, keeping anything
added since (docs/tools-garage/UNDO.md).

Usage (from the app folder, env loaded): uv run --script scripts/category-tools-garage.py [--apply | --undo]
"""
import argparse, collections, json, os, re
from pathlib import Path

import psycopg

BATCH = "tools-garage-2026-12-19"
PARENT = "GARAGE_TOOLS"
# key: (old label, old slug, old parent), (new label, new slug, new parent)
RENAMES = {
    PARENT: (("Tools", "tools", None), ("Tools & Garage", "tools-garage", None)),
    "TOOLS_PLANES": (("Hand Planes", "hand-planes", PARENT), ("Planes", "planes", "TOOLS_WOODWORKING")),
    "TOOLS_SAWS": (("Saws", "saws", PARENT), ("Saws", "saws", "TOOLS_WOODWORKING")),
    "TOOLS_AXES_EDGE": (("Axes & Edge Tools", "axes-edge-tools", PARENT), ("Chisels & Edge Tools", "chisels-edge-tools", "TOOLS_WOODWORKING")),
    "TOOLS_BRACES_DRILLS": (("Braces & Drills", "braces-drills", PARENT), ("Braces & Drills", "braces-drills", "TOOLS_WOODWORKING")),
    "TOOLS_MACHINIST": (("Machinist", "machinist", PARENT), ("Metalworking & Machinist", "metalworking-machinist", PARENT)),
    "TOOLS_CHESTS": (("Tool Chests", "tool-chests", PARENT), ("Tool Storage", "tool-storage", PARENT)),
    "TOOLS_CATALOGS": (("Catalogs", "catalogs", PARENT), ("Catalogs & Literature", "catalogs-literature", PARENT)),
    "TOOLS_MEASURING": (("Measuring & Layout", "measuring-layout", PARENT), ("Measuring & Layout", "measuring-layout", PARENT)),
}
NEW = {  # created only if a find lands in it (Woodworking always does: the woodworking subs sit under it)
    "TOOLS_WOODWORKING": ("Woodworking", "woodworking", PARENT),
    "TOOLS_AUTOMOTIVE": ("Automotive & Garage", "automotive-garage", PARENT),
    "TOOLS_BLACKSMITH": ("Blacksmith & Farrier", "blacksmith-farrier", PARENT),
    "TOOLS_HARDWARE": ("Hardware & Locks", "hardware-locks", PARENT),
}
OLD_BLURB = "Planes, saws, braces, measuring and edge tools, machinist tools and chests."
NEW_BLURB = "Tools by trade: woodworking, metalworking and machinist, garage, blacksmith, measuring, storage, hardware and locks."


def W(*words):
    return re.compile(r"(?<![a-z0-9])(" + "|".join(words) + r")(?![a-z0-9])", re.I)


# Misfiles in Tools that belong elsewhere, by what they are.
OUT = [
    (W(r"vox super continental"), "MUSIC_INSTRUMENTS"),
    (W(r"fire truck toy", r"steam engine"), "GAMES_TOYS"),
    (W(r"shuffleboard salesman sample"), "GAMES_TOYS"),
    (W(r"trade stimulator"), "ARCADE_PINBALL"),
    (W(r"harness racing"), "SPORTS"),
    (W(r"corn growing contest"), "CURIOSITIES"),
    (W(r"fireplace tool set", r"iron pulley"), "HOME_DECOR_DECORATIVE_OBJECTS"),
    (W(r"records storage bench"), "FURNITURE_STORAGE"),
    (W(r"oil \d-gal\.? can", r"separator oil", r"filter funnel"), "PETROLIANA"),
    (W(r"fuel pump service parts"), "AUTOMOTIVE_AUTOMOBILIA"),
    (W(r"garage sign", r"enamel sign", r"tin sign", r"porcelain sign"), "SIGNS"),
    (W(r"folk art"), "TRIBAL_ART"),
    (W(r"carved .*panel"), "ART_SCULPTURE"),
    (W(r"garage bunting", r"tool display case", r"tools wall-mount display", r"tool works .*plaque", r"tire gauge .*display",
       r"battery cable countertop display", r"oil ranges .*display", r"oil burner .*salesman"), "ADVERTISING"),
    (W(r"bicycle parts sample display"), "SPORTS_CYCLING_VINTAGE_BICYCLES"),
    (W(r"cutaway motor salesman sample"), "NAUTICAL"),
    (W(r"orthopedic", r"dental drill", r"surgeon'?s / dental"), "SCIENCE_MEDICAL"),
    (W(r"counter scale"), "SCIENTIFIC_INSTRUMENTS"),
    (W(r"pocket ?knife", r"pocket ?knives", r"jack ?knife", r"penknife"), "KNIVES"),
]
# Tools filed elsewhere: (their category, title) pulled in, then placed by RULES.
IN = [
    ("CURIOSITIES", W(r"excise rule", r"lignum vitae mallet", r"vernier caliper", r"backplate", r"beading planes")),
    ("FURNITURE_SEATING", W(r"bench plane")),
    ("HOME_DECOR_DECORATIVE_OBJECTS", W(r"micrometer")),
    ("SCIENTIFIC_INSTRUMENTS", W(r"compass plane", r"circular plane", r"boat builder'?s spirit level", r"lumber scale")),
    ("SILVER_METALWARE", W(r"half-foot rule", r"door knocker", r"socketed chisel", r"pancake lock", r"caliper rope rule")),
    ("ADVERTISING", W(r"tool box with original paint")),
]
# Trade rules, first match wins. Order matters: catalogs and locks before anything that
# shares a word; saws and edge tools before Measuring ("bevel edge chisel", "plumb & level saw")
# and Machinist ("saw vise"); precision gauges before Measuring; storage before Machinist.
RULES = [
    ("TOOLS_CATALOGS", W(r"catalogs?", r"catalogues?", r"pamphlet", r"price list", r"brochure", r"manual", r"literature")),
    ("TOOLS_HARDWARE", W(r"padlock", r"pancake lock", r"cabinet lock", r"door ?knocker", r"door ?knobs?", r"hinges?", r"backplate", r"latch", r"lock (&|and) key")),
    ("TOOLS_PLANES", W(r"planes?", r"moulder", r"rabbets?", r"router", r"spokeshave", r"chamfer shave", r"stanley no\.? ?\d+c? type \d+")),
    ("TOOLS_SAWS", W(r"saws?", r"backsaw", r"hacksaw")),
    ("TOOLS_AXES_EDGE", W(r"axe", r"ax", r"adze", r"hatchet", r"chisels?", r"gouges?", r"slick", r"draw ?knife", r"froe")),
    ("TOOLS_MACHINIST", W(r"micrometer", r"vernier", r"dial indicator", r"height gauge", r"thickness gauge", r"feeler gauge")),
    ("TOOLS_CHESTS", W(r"tool ?chests?", r"tool ?box", r"tool cabinet", r"machinist\W{0,2}s? chest", r"chest of drawers", r"tool roll")),
    ("TOOLS_MEASURING", W(r"rules?", r"levels?", r"plumb", r"squares?", r"bevel", r"dividers?", r"protractor", r"inclinometer", r"clinometer", r"tape measure", r"marking gauge")),
    ("TOOLS_BLACKSMITH", W(r"blacksmith", r"farrier", r"anvil", r"drift hammers?", r"swage", r"hoof", r"forge")),
    ("TOOLS_WOODWORKING", W(r"patternmakers?'?", r"wooden workbench")),
    ("TOOLS_MACHINIST", W(r"machinist", r"lathe", r"twist drill", r"vise", r"vice", r"sand casting", r"foundry", r"metalworking")),
    ("TOOLS_BRACES_DRILLS", W(r"brace", r"drill", r"auger", r"bit set", r"bits", r"gimlet")),
    ("TOOLS_AUTOMOTIVE", W(r"wrench", r"spanner", r"socket", r"greas\w*", r"tire", r"tyre", r"tube repair", r"jack", r"creeper", r"spark plug")),
    ("TOOLS_WOODWORKING", W(r"scraper", r"travisher", r"spokeshave", r"shave", r"beader", r"veneering", r"mallet", r"claw hammer", r"depth stop",
                            r"cooper'?s?", r"wheelwright'?s?", r"chair ?maker'?s?", r"woodworking", r"carpenter'?s?", r"joiner'?s?")),
]
OUT_TARGETS = {k for _, k in OUT}


def tools_keys(cur):
    return [k for (k,) in cur.execute('''WITH RECURSIVE t AS (SELECT key FROM "Category" WHERE key = %s
                                         UNION SELECT c.key FROM "Category" c JOIN t ON c."parentKey" = t.key) SELECT key FROM t''', (PARENT,)).fetchall()]


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--apply", action="store_true")
    g.add_argument("--undo", action="store_true")
    ap.add_argument("--report", default="docs/tools-garage")
    a = ap.parse_args()
    conn = psycopg.connect(os.environ["DATABASE_URL"].split("?")[0], autocommit=True)  # so conn.transaction() below is the real, committed transaction
    cur = conn.cursor()
    if a.undo:
        return undo(conn, cur)

    cats = {r[0]: r[1:] for r in cur.execute('SELECT key, label, slug, "parentKey" FROM "Category"')}
    if cats[PARENT][0] != RENAMES[PARENT][0][0]:
        raise SystemExit(f"Tools is already {cats[PARENT][0]!r}: applied before, or changed by hand. Nothing done.")
    for k, ((l, s, p), _) in RENAMES.items():
        assert cats.get(k) == (l, s, p), f"{k} is {cats.get(k)}, expected {(l, s, p)}"
    missing = OUT_TARGETS - set(cats) | {c for c, _ in IN} - set(cats)
    assert not missing, f"unknown categories {missing}"
    tkeys = tools_keys(cur)
    assert set(tkeys) == set(RENAMES), f"Tools has subs this script doesn't know: {set(tkeys) - set(RENAMES)}"

    rows = cur.execute('SELECT id, category, title, status FROM "Find" WHERE status <> \'REJECTED\'').fetchall()
    queued = cur.execute('SELECT id, category, title FROM "QueueItem" WHERE status = \'QUEUED\'').fetchall()

    def place(old, title):
        """(new key, rule) for an item, or None if it isn't Tools' business."""
        if old in tkeys:
            for rx, to in OUT:
                if rx.search(title):
                    return to, "out: belongs elsewhere"
        elif not any(old == c and rx.search(title) for c, rx in IN):
            return None
        for to, rx in RULES:
            if rx.search(title):
                return to, ("in: " if old not in tkeys else "") + "trade rule"
        return (old if old in tkeys else PARENT), ("in: no trade named" if old not in tkeys else "stays: no trade named")

    placed = {r[0]: (r[1], r[2], r[3], p) for r in rows if (p := place(r[1], r[2]))}
    qplaced = {q: p for q, old, t in queued if (p := place(old, t))}
    qold = {q: old for q, old, _ in queued}
    used = collections.Counter(p[3][0] for p in placed.values()) + collections.Counter(p[0] for p in qplaced.values())
    create = [k for k in NEW if used[k] or k == "TOOLS_WOODWORKING"]
    waiting = [NEW[k][0] for k in NEW if k not in create]
    moved = [(fid, old, p[0], p[1], t) for fid, (old, t, st, p) in placed.items() if p[0] != old]

    label = {k: v[1][0] for k, v in RENAMES.items()} | {k: NEW[k][0] for k in create}
    parent = {k: v[1][2] for k, v in RENAMES.items()} | {k: NEW[k][2] for k in create}
    count = collections.Counter(p[0] for fid, (old, t, st, p) in placed.items() if st == "APPROVED" and p[0] in label)
    total = collections.Counter()
    for k, n in count.items():
        x = k
        while x:
            total[x] += n
            x = parent[x]

    rep = Path(a.report)
    rep.mkdir(parents=True, exist_ok=True)
    lines = []

    def walk(k, d):
        kids = sorted((c for c in label if parent[c] == k), key=lambda c: label[c].lower())
        lines.append(f"{'  ' * d}- {label[k]} — {total[k]}" + (f" ({count[k]} directly)" if kids and count[k] else ""))
        for c in kids:
            walk(c, d + 1)
    walk(PARENT, 0)
    out_counts = collections.Counter(m[2] for m in moved if m[2] not in label)
    in_counts = collections.Counter(m[1] for m in moved if m[1] not in label)
    with open(rep / "tree.md", "w") as fh:
        fh.write("# Tools & Garage: dry run\n\nApproved finds per category after the change, alphabetical as the site shows them.\n\n" + "\n".join(lines) + "\n")
    with open(rep / "moves.tsv", "w") as fh:
        fh.write("id\tfrom\tto\trule\ttitle\n" + "".join(f"{m[0]}\t{m[1]}\t{m[2]}\t{m[3]}\t{m[4]}\n" for m in sorted(moved, key=lambda m: (m[3], m[2], m[4]))))
    with open(rep / "queued.tsv", "w") as fh:
        fh.write("id\tto\trule\ttitle\n" + "".join(f"{q}\t{p[0]}\t{p[1]}\t{t}\n" for q, old, t in queued if (p := qplaced.get(q))))
    with open(rep / "stays-at-parent.tsv", "w") as fh:
        fh.write("id\ttitle (no trade named: stays at Tools & Garage)\n" + "".join(f"{fid}\t{t}\n" for fid, (old, t, st, p) in placed.items() if p[0] == PARENT))
    summary = {"finds_considered": len(placed), "moved": len(moved), "moved_out": dict(out_counts), "pulled_in_from": dict(in_counts),
               "stay_at_parent": sum(1 for v in placed.values() if v[3][0] == PARENT), "created": [NEW[k][0] for k in create],
               "waiting_for_a_find": waiting, "queued": len(qplaced), "tree": lines}
    json.dump(summary, open(rep / "summary.json", "w"), indent=1, ensure_ascii=False)
    print(json.dumps(summary, indent=1, ensure_ascii=False))
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return

    with conn.transaction():
        for k in RENAMES:
            cur.execute('UPDATE "Category" SET slug = %s WHERE key = %s', ("tmp-" + k.lower(), k))
        for k in create:
            l, s, p = NEW[k]
            cur.execute('INSERT INTO "Category" (key, slug, label, blurb, "parentKey", "sortOrder", "createdByName") VALUES (%s, %s, %s, \'\', %s, 0, %s)',
                        (k, s, l, p, "category-tools-garage.py"))
        for k, ((_, old_slug, _), (l, s, p)) in RENAMES.items():
            cur.execute('UPDATE "Category" SET label = %s, slug = %s, "parentKey" = %s WHERE key = %s', (l, s, p, k))
            if old_slug != s:
                cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO UPDATE SET "toKey" = EXCLUDED."toKey", batch = EXCLUDED.batch',
                            (old_slug, k, k, BATCH))
        cur.execute('UPDATE "Category" SET blurb = %s, "childAxis" = %s WHERE key = %s', (NEW_BLURB, "trade", PARENT))
        cur.execute('UPDATE "Category" SET "childAxis" = %s WHERE key = %s', ("type", "TOOLS_WOODWORKING"))
        for fid, old, to, why, _ in moved:
            cur.execute('UPDATE "Find" SET category = %s WHERE id = %s AND category = %s', (to, fid, old))
            cur.execute('INSERT INTO "FindMove" (id, "findId", "fromKey", "toKey", "alsoIn", rule, batch) VALUES (gen_random_uuid()::text, %s, %s, %s, %s, %s, %s)',
                        (fid, old, to, [], why, BATCH))
        for qid, (to, _) in qplaced.items():
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE id = %s', (to, qid))
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
        cur.execute('DELETE FROM "CategoryRedirect" r USING "Category" c WHERE r."fromSlug" = c.slug')
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'category-tools-garage.py\')',
                    (PARENT, json.dumps({**summary, "batch": BATCH, "queued_moves": {q: [qold[q], p[0]] for q, p in qplaced.items() if p[0] != qold[q]}}, ensure_ascii=False)))
    print("applied")


def undo(conn, cur):
    live = [k for (k,) in cur.execute('SELECT key FROM "Category" WHERE key = ANY(%s)', (list(NEW),)).fetchall()]
    if cur.execute('SELECT label FROM "Category" WHERE key = %s', (PARENT,)).fetchone()[0] != RENAMES[PARENT][1][0]:
        raise SystemExit("Tools & Garage isn't applied here: nothing to undo.")
    back = cur.execute('SELECT m."findId", m."fromKey", m."toKey", f.category FROM "FindMove" m JOIN "Find" f ON f.id = m."findId" WHERE m.batch = %s', (BATCH,)).fetchall()
    stay = [r for r in back if r[3] != r[2]]
    print(json.dumps({"finds_moved_back": len(back) - len(stay), "finds_moved_since_left_alone": len(stay), "categories_removed": live}, indent=1))
    for r in stay[:50]:
        print(f"  left alone (moved since): {r[0]} now {r[3]}")
    log = cur.execute('SELECT detail FROM "CategoryLog" WHERE "actorName" = \'category-tools-garage.py\' AND detail->>\'batch\' = %s ORDER BY "createdAt" DESC LIMIT 1', (BATCH,)).fetchone()
    qmoves = (log[0] if log and isinstance(log[0], dict) else json.loads(log[0]) if log else {}).get("queued_moves", {})
    with conn.transaction():
        cur.execute('UPDATE "Find" f SET category = m."fromKey" FROM "FindMove" m WHERE m.batch = %s AND m."findId" = f.id AND f.category = m."toKey"', (BATCH,))
        for q, (old, to) in qmoves.items():
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE id = %s AND category = %s', (old, q, to))
        # Anything that reached a new sub since goes to Tools itself, as before the change.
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
        new_slugs = {k: s for k, s in cur.execute('SELECT key, slug FROM "Category" WHERE key = ANY(%s)', (list(RENAMES) + live,)).fetchall()}
        for k in RENAMES:
            cur.execute('UPDATE "Category" SET slug = %s WHERE key = %s', ("tmp-" + k.lower(), k))
        for k, ((l, s, p), _) in RENAMES.items():
            cur.execute('UPDATE "Category" SET label = %s, slug = %s, "parentKey" = %s WHERE key = %s', (l, s, p, k))
        cur.execute('UPDATE "Category" SET blurb = %s, "childAxis" = %s WHERE key = %s', (OLD_BLURB, "type", PARENT))
        cur.execute('DELETE FROM "Category" WHERE key = ANY(%s)', (live,))
        cur.execute('DELETE FROM "CategoryRedirect" WHERE batch = %s', (BATCH,))
        # Bookmarks of the new slugs land on the old categories.
        for k, s in new_slugs.items():
            to = k if k in RENAMES else PARENT
            cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO NOTHING', (s, k, to, BATCH + "-undo"))
        cur.execute('DELETE FROM "CategoryRedirect" r USING "Category" c WHERE r."fromSlug" = c.slug')
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'category-tools-garage.py\')',
                    (PARENT, json.dumps({"undo": BATCH, "left_alone": [r[0] for r in stay]})))
    print("undone")


if __name__ == "__main__":
    main()
