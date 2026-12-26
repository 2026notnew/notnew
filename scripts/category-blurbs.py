#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Shopper-facing category descriptions (2026-12-26). Fills blank blurbs from config/category-blurbs.json
(by slug) and writes "Vintage <Maker> wristwatches." for blank makers under Wristwatches. A blurb that
mentions eBay or "Follows ..." is rewritten from the file, or has the sentence cut if the file has none.
Existing plain blurbs are left alone. A slug shared by two categories is skipped and reported.

Dry run by default: writes docs/measuring-fix/blurbs.tsv (key, slug, old, new). --apply writes them and
logs the old text in CategoryLog; --undo restores it.
Usage (from the app folder, env loaded): uv run --script scripts/category-blurbs.py [--apply | --undo]
"""
import argparse, collections, json, os, re
from pathlib import Path

import psycopg

SENT = re.compile(r"\s*(Follows|Mirrors|Per) [^.]*\.?\s*$|\s*[^.]*\beBay\b[^.]*\.?\s*$")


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
        log = cur.execute('SELECT detail FROM "CategoryLog" WHERE "actorName" = \'category-blurbs.py\' ORDER BY "createdAt" DESC LIMIT 1').fetchone()
        old = (log[0] if isinstance(log[0], dict) else json.loads(log[0]))["old"]
        with conn.transaction():
            for k, b in old.items():
                cur.execute('UPDATE "Category" SET blurb = %s WHERE key = %s', (b, k))
        print("undone", len(old))
        return
    text = json.load(open(Path(__file__).resolve().parent.parent / "config" / "category-blurbs.json"))
    cats = cur.execute('SELECT key, slug, label, "parentKey", blurb FROM "Category"').fetchall()
    by_slug = collections.defaultdict(list)
    for c in cats:
        by_slug[c[1]].append(c)
    wrist = {k for k, s, *_ in cats if s == "wristwatches"}
    changes, ambiguous = [], []
    for key, slug, label, parent, blurb in cats:
        blurb = blurb or ""
        bad = bool(re.search(r"ebay|\bFollows\b", blurb, re.I))
        if blurb and not bad:
            continue
        new = text.get(slug)
        if new and len(by_slug[slug]) > 1:
            ambiguous.append(slug)
            new = None
        if not new and not blurb and parent in wrist:
            new = f"Vintage {label} wristwatches."
        if not new and bad:
            new = SENT.sub("", blurb).strip() or None
        if new and new != blurb:
            changes.append((key, slug, blurb, new))
    rep = Path(a.report)
    rep.mkdir(parents=True, exist_ok=True)
    with open(rep / "blurbs.tsv", "w") as fh:
        fh.write("key\tslug\told\tnew\n" + "".join("\t".join(c) + "\n" for c in changes))
    left = [c[1] for c in cats if not (c[4] or "") and not any(c[1] == x[1] for x in changes)]
    print(json.dumps({"changes": len(changes), "ambiguous_slugs_skipped": sorted(set(ambiguous)), "still_blank": len(left), "still_blank_slugs": left}, indent=1))
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return
    with conn.transaction():
        for key, _, old, new in changes:
            cur.execute('UPDATE "Category" SET blurb = %s WHERE key = %s', (new, key))
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'category-blurbs.py\')',
                    ("GARAGE_TOOLS", json.dumps({"old": {c[0]: c[2] for c in changes}})))
    print("applied")


if __name__ == "__main__":
    main()
