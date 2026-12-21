#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
# Applies ~/Claude/notnew-brand-ads-preview.tsv with Chris's 12/21 check-row defaults. --apply to write.
import csv, sys, re, pathlib, psycopg
BATCH = 'brand-ads-2026-12-21'
BY = 'Claude (brand-ads-2026-12-21)'
HERE = pathlib.Path(__file__).parent
env = (pathlib.Path.home() / 'notnew-server/app/.env').read_text()
DB = re.search(r'^DATABASE_URL="([^"]+)"', env, re.M).group(1)
CATS = [  # key, slug, label, parent, childAxis, blurb
 ('ADVERTISING_WATCHES', 'watch-advertising', 'Watch Advertising', 'ADVERTISING', 'maker', 'Print ads, dealer signs and shop displays from the watchmakers.'),
 ('ADVERTISING_WATCHES_ROLEX', 'rolex-advertising', 'Rolex', 'ADVERTISING_WATCHES', None, 'Rolex magazine ads, posters and official dealer signs.'),
 ('ADVERTISING_WATCHES_OMEGA', 'omega-advertising', 'Omega', 'ADVERTISING_WATCHES', None, 'Omega dealer signs and advertising.'),
 ('ADVERTISING_WATCHES_TAG_HEUER', 'tag-heuer-advertising', 'TAG Heuer', 'ADVERTISING_WATCHES', None, 'TAG Heuer ads and official dealer signs.'),
 ('ADVERTISING_CAMERAS', 'camera-advertising', 'Camera Advertising', 'ADVERTISING', 'maker', 'Camera makers’ leaflets, posters and shop displays.'),
]
# Chris's defaults for check rows (coordinator relay 12/21 03:16 UTC)
OVERRIDE = {
 'cmxqfaiq600mk04udjlb4xonx': ('AUTOMOTIVE_MOTORSPORT', ['WATCHES_ROLEX']),  # Porsche ad at the Rolex 24
 'cmxrsy9xn00piqzudjlfelmt5': ('POSTERS', ['SCIENTIFIC_INSTRUMENTS']),       # Leitz projector poster
 'cmxrr44ke000rr1udbg553ruf': ('POSTERS', ['SCIENTIFIC_INSTRUMENTS']),       # Leitz microscope poster
 'cmxwai6w9008904udjinb86ej': ('POSTERS_ADVERTISING_AUTOMOTIVE', []),        # Minolta sponsor poster
}
rows = list(csv.DictReader(open(pathlib.Path.home() / 'Claude/notnew-brand-ads-preview.tsv'), delimiter='\t'))
plan = []
for r in rows:
    to, xs = OVERRIDE.get(r['findId'], (r['proposedPrimaryKey'], [x for x in r['crossListKey'].split('|') if x]))
    xs = [x for x in xs if x != to]
    plan.append((r['findId'], r['currentPrimaryKey'], to, xs, r['kind'], r['note'] or r['kind']))
apply = '--apply' in sys.argv
with psycopg.connect(DB) as conn, conn.cursor() as cur:
    for k, slug, label, parent, axis, blurb in CATS:
        cur.execute('INSERT INTO "Category" (key, slug, label, blurb, "parentKey", "sortOrder", "childAxis", "createdByName") VALUES (%s,%s,%s,%s,%s,0,%s,%s)',
                    (k, slug, label, blurb, parent, axis, BY))
    moved = added = 0
    out = csv.writer(open(HERE / 'applied.tsv', 'w'), delimiter='\t', lineterminator='\n')
    out.writerow(['findId', 'from', 'to', 'crossListsAdded', 'kind'])
    for fid, frm, to, xs, kind, why in plan:
        if to != frm:
            cur.execute('UPDATE "Find" SET category=%s, subcategories=%s WHERE id=%s AND category=%s', (to, [], fid, frm))
            if cur.rowcount != 1: raise SystemExit(f'move mismatch {fid} {frm}->{to}: {cur.rowcount}')
            cur.execute('INSERT INTO "FindMove" (id,"findId","fromKey","toKey","alsoIn",rule,batch) VALUES (gen_random_uuid()::text,%s,%s,%s,%s,%s,%s)',
                        (fid, frm, to, xs, f'brand ad: {kind}', BATCH))
            moved += 1
        else:
            cur.execute('SELECT 1 FROM "Find" WHERE id=%s AND category=%s', (fid, frm))
            if cur.rowcount != 1: raise SystemExit(f'stale row {fid}')
        got = []
        for x in xs:
            cur.execute('INSERT INTO "FindCategory" ("findId","categoryKey",origin,rule) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING',
                        (fid, x, 'AUTOMATED', f'{BATCH}: {kind}'))
            if cur.rowcount == 1: got.append(x); added += 1
        cur.execute('SELECT "categoryKey" FROM "FindCategory" WHERE "findId"=%s AND "categoryKey"=%s', (fid, to))
        if cur.rowcount: print('note: cross-list equals new primary', fid, to)
        out.writerow([fid, frm, to, '|'.join(got), kind])
    for k, *_ in CATS:
        cur.execute('SELECT count(*) FROM "Find" WHERE category=%s', (k,))
        n = cur.fetchone()[0]
        cur.execute('SELECT count(*) FROM "FindCategory" WHERE "categoryKey"=%s', (k,))
        print(k, 'primary', n, 'cross', cur.fetchone()[0])
        if k == 'ADVERTISING_WATCHES_TAG_HEUER' and n < 3: raise SystemExit('TAG Heuer under 3; fold into ADVERTISING_WATCHES')
    print('moved', moved, 'cross-lists added', added, 'rows', len(plan))
    if not apply:
        conn.rollback(); print('DRY RUN rolled back')
    else:
        conn.commit(); print('COMMITTED', BATCH)
