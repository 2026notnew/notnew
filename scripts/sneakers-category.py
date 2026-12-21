#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["psycopg[binary]"]
# ///
"""
Clothing & Jewelry > Footwear > Sneakers (12/20/26): secondary market only.
Moves the pairs already queued into Sneakers and lists sneaker ads, the Sky
Jordan poster and Senna's race-worn Adidas there too, as a second listing.
Model chips come from config/models-seed.json via scripts/models.ts.

  DATABASE_URL=... scripts/sneakers-category.py [--apply]
"""
import json, os, re, sys
import psycopg

BATCH = "sneakers-category-2026-12-20"
OUT = "docs/sneakers"
CATS = [
    ("CLOTHING_FOOTWEAR", "footwear", "Footwear", "CLOTHING_FASHION", "Shoes and boots with some age or a story: worn, vintage and deadstock pairs.", None),
    ("CLOTHING_FOOTWEAR_SNEAKERS", "sneakers", "Sneakers", "CLOTHING_FOOTWEAR",
     "Secondary-market sneakers only: worn, vintage, OG and deadstock pairs, never this season's drops.", "maker"),
]
PAIR = re.compile(r"\bsneakers?\b|\btrainers\b|high tops|hi-tops|air jordan \d|\bjordan 1\b|dunk (low|high)|air max \d|chuck taylor|run star|basketball shoes|running shoes|tennis shoes", re.I)
NOT_PAIR = re.compile(r"advertisement|\bposter\b|\bad\b|catalog", re.I)
ALSO = re.compile(r"(nike|adidas|reebok|converse|puma|new balance|air jordan|sky jordan|vans)\b.*(advertisement|poster|shoes)|race used adidas shoes", re.I)


def main():
    apply = "--apply" in sys.argv
    con = psycopg.connect(os.environ["DATABASE_URL"], autocommit=True)
    cur = con.cursor()
    q = cur.execute('SELECT id, category, title, "alsoIn" FROM "QueueItem" WHERE status IN (\'QUEUED\', \'POOL\')').fetchall()
    f = cur.execute('SELECT id, category, title FROM "Find" WHERE status <> \'REJECTED\'').fetchall()
    have = {}
    for fid, k in cur.execute('SELECT "findId", "categoryKey" FROM "FindCategory"'): have.setdefault(fid, set()).add(k)
    pairs = [(i, c, t) for i, c, t, _ in q if PAIR.search(t) and not NOT_PAIR.search(t) and not c.startswith("POSTERS")]
    qalso = [(i, c, t) for i, c, t, al in q if (i, c, t) not in pairs and (ALSO.search(t) or (c.startswith("POSTERS") and PAIR.search(t))) and not PAIR.search(t.replace("Shoes", "")) and len(al or []) < 2]
    falso = [(i, c, t) for i, c, t in f if ALSO.search(t) and len(have.get(i, ())) < 2]
    rows = [("queue", *p, "CLOTHING_FOOTWEAR_SNEAKERS") for p in pairs] + [("queue-also", *p, "CLOTHING_FOOTWEAR_SNEAKERS") for p in qalso] + [("find-also", *p, "CLOTHING_FOOTWEAR_SNEAKERS") for p in falso]
    os.makedirs(OUT, exist_ok=True)
    with open(f"{OUT}/moves.tsv", "w") as fh:
        fh.write("kind\tid\tfrom\tto\ttitle\n")
        for kind, i, c, t, to in rows: fh.write(f"{kind}\t{i}\t{c}\t{to}\t{t}\n")
    for r in rows: print(f"{r[0]:11} {r[2]:32} {r[3][:90]}")
    if not apply:
        print("dry run; --apply to write"); return
    with con.transaction():
        for key, slug, label, parent, blurb, axis in CATS:
            cur.execute('INSERT INTO "Category" (key, slug, label, "parentKey", "sortOrder", blurb, "childAxis", "createdByName") VALUES (%s,%s,%s,%s,0,%s,%s,%s) '
                        'ON CONFLICT (key) DO UPDATE SET slug = EXCLUDED.slug, label = EXCLUDED.label, "parentKey" = EXCLUDED."parentKey", blurb = EXCLUDED.blurb',
                        (key, slug, label, parent, blurb, axis, "sneakers-category.py"))
        for i, c, t in pairs:
            cur.execute('UPDATE "QueueItem" SET category = %s, subcategories = %s WHERE id = %s', ("CLOTHING_FOOTWEAR_SNEAKERS", [], i))
        for i, c, t in qalso:
            cur.execute('UPDATE "QueueItem" SET "alsoIn" = array_append("alsoIn", %s) WHERE id = %s AND NOT (%s = ANY("alsoIn"))', ("CLOTHING_FOOTWEAR_SNEAKERS", i, "CLOTHING_FOOTWEAR_SNEAKERS"))
        for i, c, t in falso:
            cur.execute('INSERT INTO "FindCategory" ("findId", "categoryKey", origin, rule) VALUES (%s, %s, \'AUTOMATED\', %s) ON CONFLICT DO NOTHING', (i, "CLOTHING_FOOTWEAR_SNEAKERS", f"{BATCH}: sneaker ad or worn pair"))
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'sneakers-category.py\')',
                    ("CLOTHING_FOOTWEAR_SNEAKERS", json.dumps({"batch": BATCH, "queued_moved": len(pairs), "queue_also": len(qalso), "find_also": len(falso)})))
    print("applied", BATCH)


if __name__ == "__main__":
    main()
