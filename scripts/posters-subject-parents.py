#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["psycopg[binary]"]
# ///
"""
Posters by subject, all still under Art > Posters (12/20/26).

Motor Racing becomes Posters > Automobilia (racing is a model chip, added by
scripts/models.ts from config/models-seed.json), Aviation becomes Posters >
Air Travel, and a new Posters > Rail Travel takes the railway-company posters.
Car, oil, motorcycle, airline and railway posters elsewhere under Posters move
to those. Each gets a secondary listing in its Motoring subject (Automobilia,
Petroliana, Motorcycles, Aviation, Rail); ocean liners stay in Travel and gain
Boats & Nautical. Nothing leaves Posters except films (to Film, still Posters),
bicycles and things that aren't posters.

  DATABASE_URL=... scripts/posters-subject-parents.py            # dry run
  DATABASE_URL=... scripts/posters-subject-parents.py --apply
"""
import collections, json, os, re, sys
import psycopg

BATCH = "posters-subject-parents-2026-12-20"
OUT = "docs/posters-subject-parents"
AUTO, AIR, RAILT = "POSTERS_ADVERTISING_AUTOMOTIVE", "POSTERS_ADVERTISING_AVIATION", "POSTERS_RAIL_TRAVEL"
MAX_ALSO = 2

CATS = {
    AUTO: dict(slug="automobilia-posters", label="Automobilia", parent="POSTERS",
               blurb="Car, tyre, dealer, oil and motorcycle posters, with the racing ones (Grand Prix, Le Mans, Mille Miglia) under the Racing chip."),
    AIR: dict(slug="air-travel", label="Air Travel", parent="POSTERS",
              blurb="Airline and air-show posters: Pan Am, TWA, Air France, BOAC, Qantas and the rest."),
    RAILT: dict(slug="rail-travel", label="Rail Travel", parent="POSTERS",
                blurb="Railway posters: LNER, LMS, British Railways, SNCF, the London Underground, Santa Fe and the other lines."),
}
REDIRECTS = {"motor-racing": AUTO, "aviation": AIR}
MOT = {"car": "AUTOMOTIVE_AUTOMOBILIA", "racing": "AUTOMOTIVE_AUTOMOBILIA", "oil": "PETROLIANA", "motorcycle": "MOTORCYCLES",
       "airline": "TRANSPORTATION_AVIATION_AIRLINES", "rail": "TRANSPORTATION_RAILROADIANA", "liner": "NAUTICAL"}

I = re.I
def rx(s): return re.compile(s, I)

NOT_POSTER = [
    (rx(r"coveralls|overalls"), "CLOTHING_UNISEX_WORKWEAR"),
    (rx(r"trench art|shell case"), "MILITARIA"),
    (rx(r"\bspode\b|\bvases?\b"), "CERAMICS"),
    (rx(r"\btin\b.*\b(calendar|tea)|tea tin"), "ADVERTISING_TINS_PACKAGING"),
    (rx(r"propeller"), "NAUTICAL"),
    (rx(r"cocktail (mixer|shaker)|martini shaker"), "DESIGN_TABLEWARE_BARWARE"),
]
FILM = rx(r"\b(movie|film) poster|\bstarring\b|walt disney|one[- ]sheet|\bfilm\b.*\bposter|lobby card")
RACE = rx(r"grand prix|gran premio|grosser preis|\bgp\b|le mans|heures du mans|24 hours|\bindy\b|indianapolis|mille miglia|targa florio|sebring|n[uü]rburgring|nurburgring|monaco (gp|grand)|grand prix de monaco|\brall(y|ye)\b|monte[- ]carlo rally|monza|brands hatch|silverstone|goodwood|brooklands|watkins glen|daytona (500|24|speedway)|\bcan-?am\b|nascar|formula (one|1|2|3|junior)|\bf1\b|\b1000 ?kms?\b|hockenheim|solitude rennen|eifelrennen|\brennen\b|interserie|spa[- ]francorchamps|reims|rouen|carrera panamericana|tourist trophy|trans[- ]am|\brac(e|es|ing)\b|circuit|speedway|dragway|drag racing|course de c[oô]te|autodromo|siracusa|imola|sports car show|racing car show")
MOTO = rx(r"motorcycl|motocycl|\bmotos?\b|moto-?cross|harley|\bnorton\b|\bbsa\b|\bajs\b|a\.j\.s\.|new imperial|ariel motors|\bvespa\b|lambretta|scooter|v[ée]lomoteur|automoto")
BIKE = rx(r"\bbicycles?\b|\bcycles?\b(?! (automoto|motos))|\bvelo\b|v[ée]lo\b|de dion bouton bicycles")
AIRLINE = rx(r"air ?lines?\b|airways|\bfly\b|\bflying\b|aviation|a[ée]rien|aeropostale|a[ée]roport|airport|air show|aerobatic|imperial airways|pan am\b|pan american|\btwa\b|\bklm\b|lufthansa|sabena|swissair|\bboac\b|\bbea\b|qantas|air france|air india|alitalia|iberia|\bsas\b|braniff|zeppelin|concorde|\bjets?\b|helicopter|constellation|caravelle|douglas dc|\bdc-?\d|boeing|lockheed|airliner|aeroplane|airplane|meeting d.aviation")
LINER = rx(r"cunard|white star|french line|compagnie g[ée]n[ée]rale transatlantique|\bcgt\b|cie g(le|[ée]n[ée]rale) transatlantique|transatlantique|normandie|queen mary|queen elizabeth|holland[- ]america|red star line|hamburg[- ]amerika|hapag|norddeutscher lloyd|\bp ?& ?o\b|orient line|matson|messageries maritimes|union[- ]castle|ocean liner|\bliners?\b|paquebot|italian line|navigazione|zim lines|go by ship|\brms\b|\bs\.s\. |steamship|empress of|cruise")
OIL = rx(r"\b(shell|esso|mobiloil|mobilgas|texaco|castrol|gulf oil|total|antar|motul|valvoline|aral|stanavo|bp)\b.*\b(oil|oils|petrol|motor|lubricat|spirit|benzin|essence|antifreeze|ethyl|poster|horse ?power)|motor oil|lubricating|\bhuiles?\b|\bbenzin|\bessence\b|petrol\b|gasoline|priceless oil|red line oil")
OIL_NOT = rx(r"olive oil|\bolio\b|oil painting|on oil|oil on")
CAR = rx(r"\bauto(mobile|mobiles|mobil)?s?\b|automobile|\bcars?\b|motor (show|car|cars)|salon de l.automobile|autosalon|concours d.[ée]l[ée]gance|\btyres?\b|\btires?\b|\bpneus?\b|michelin|bibendum|dunlop|pirelli|firestone|goodyear|englebert|hutchinson|bugatti|citro[eë]n|renault|peugeot|fiat|alfa romeo|lancia|mercedes|benz\b|\bbmw\b(?!.*pilot)|opel|\bford\b|chevrolet|chevy|corvette|cadillac|buick|packard|rolls[- ]royce|bentley|jaguar|\bmg\b|austin|morris|porsche|ferrari|maserati|lamborghini|volkswagen|\bvw\b|delahaye|panhard|talbot|hispano[- ]suiza|dodge|plymouth|oldsmobile|pontiac|lincoln|studebaker|simca|saab|volvo|salmson|delage|bosch|marchal|ducellier|spark plugs?|champion plugs|klaxon|camper|dealership|antifreeze|radiator")
CAR_NOT = rx(r"cable car|continental air|chemins? de fer|railway|railroad|\bsncf\b|auto couchettes|ford\b(?=.*ski)|jim ford")
RAILW = rx(r"railways?\b|railroad|\brail\b|\blner\b|\blms\b|\bgwr\b|southern railway|british railways|\bsncf\b|chemins? de fer|pullman|orient express|wagons-lits|santa fe|pennsylvania r|union pacific|new york central|great northern|great western|canadian pacific(?! air)|canadian national(?! exhibition)|london underground|\bunderground\b|london transport|eisenbahn|ferrovie|\bsbb\b|\bpkp\b|north eastern railway|southern pacific|illinois central|\btrains?\b|\blocomotive")


AIRWORD = rx(r"air ?lines?\b|airways|airline|\bfly\b|empress of")
WARTIME = rx(r"\bwwi+\b|war bonds?|defense bonds|liberty bonds|till victory|\barmy\b|reenlist|save rubber|war loan")
NOT_TOPIC = rx(r"abraham lincoln|lincoln center|austin,? texas|austin briggs|flying deuces|laurel (and|&) hardy|disneyland|le creuset|shell film stars|flying fish")
NONP = [
    (rx(r"brochure|catalog(ue)?\b|publications?\b|magazine|\bbooks?\b|program(me)?\b|ad copy"), "AUTOMOBILIA_LITERATURE"),
    (rx(r"\bbadge|plaques?\b|medallion"), "AUTOMOBILIA_BADGES"),
    (rx(r"wrist ?watch|pocket watch|necktie|handkerchief|stickers|trophy|bar table"), "AUTOMOBILIA_GIFTS"),
    (rx(r"photograph|painting|gouache|gicl[ée]e|serigraph|\bprint by|\bprint\b|sculpture|tapestry"), "AUTOMOBILIA_ART"),
    (rx(r"\bsign\b"), "AUTOMOBILIA_DEALER"),
    (rx(r"tin toy"), "TOYS_TIN_WINDUP"),
    (rx(r"\bmodel\b"), "AUTOMOBILIA_MODELS"),
    (rx(r"spinner|sill plate|\blight\b|lamp kit|servicing set"), "CARS_PARTS"),
]
NONP_ANY = rx(r"silver bowl|\bbowl\b|magazine cover|builder photo")


def topic(t):
    """The Motoring subject a poster title names, or None."""
    if WARTIME.search(t) or NOT_TOPIC.search(t): return None
    racing = RACE.search(t) and (CAR.search(t) or re.search(r"grand prix|gran premio|le mans|heures du mans|mille miglia|targa|rally|nurburgring|n[üu]rburgring|sebring|indy|indianapolis|monza|silverstone|brands hatch|nascar|formula|f1|1000 ?km|rennen|interserie|dragway|drag racing|racing car", t, I))
    if racing and not re.search(r"\b(horse|cycling|bicycle|bike|yacht|regatta|ski|athlet|olympic|boat|camel|pigeon|greyhound|dog)\b", t, I): return "racing"
    if MOTO.search(t): return "motorcycle"
    if OIL.search(t) and not OIL_NOT.search(t) and not re.search(r"c[oô]te d.azur|riviera", t, I): return "oil"
    if RAILW.search(t) and not AIRWORD.search(t): return "rail"
    if LINER.search(t) and not AIRLINE.search(t): return "liner"
    if AIRLINE.search(t) and not re.search(r"tennis|\bnhl\b|kansas city|war loan", t, I): return "airline"
    if CAR.search(t) and not CAR_NOT.search(t): return "car"
    return None


def classify(src, t):
    """(new category or None, secondary listing or None, rule)."""
    for r, k in NOT_POSTER:
        if r.search(t): return k, None, "not a poster"
    if src != "POSTERS_FILM" and FILM.search(t) and src in ("POSTERS", "POSTERS_ADVERTISING", AUTO): return "POSTERS_FILM", None, "film"
    if src == AIR:
        if re.search(r"\bnhl\b|red wings", t, I): return "POSTERS_SPORTS", None, "sport"
        return None, MOT["airline"], "subject"
    k = topic(t)
    if src == AUTO:
        if k in (None, "racing", "car", "oil", "motorcycle"): return None, MOT[k or "car"], "subject"
        if BIKE.search(t) and not CAR.search(t): return "SPORTS_CYCLING", None, "bicycle"
        if k == "airline": return AIR, MOT[k], k
        return None, MOT["car"], "subject"
    if src in ("POSTERS", "POSTERS_ADVERTISING") and BIKE.search(t) and re.search(r"de dion bouton bicycles", t, I): return "SPORTS_CYCLING", None, "bicycle"
    if k and NONP_ANY.search(t): return None, None, None
    if k in ("racing", "car", "oil", "motorcycle"):
        for r, dest in NONP:
            if r.search(t) and not re.search(r"\bposters?\b|affiche|plakat", t, I):
                return (dest, None, "not a poster") if k in ("racing", "car") else (None, None, None)
        return AUTO, MOT[k], k
    if k == "airline": return AIR, MOT[k], k
    if k == "rail": return RAILT, MOT[k], k
    if k == "liner": return None, MOT[k], k
    return None, None, None


def main():
    apply = "--apply" in sys.argv
    con = psycopg.connect(os.environ["DATABASE_URL"], autocommit=True)
    cur = con.cursor()
    srcs = ["POSTERS", "POSTERS_ADVERTISING", "POSTERS_ADVERTISING_TRAVEL_PLACES", AUTO, AIR]
    finds = cur.execute('SELECT id, category, title FROM "Find" WHERE status <> \'REJECTED\' AND category = ANY(%s)', (srcs,)).fetchall()
    queued = cur.execute('SELECT id, category, title, "alsoIn" FROM "QueueItem" WHERE status = \'QUEUED\' AND category = ANY(%s)', (srcs,)).fetchall()
    also = collections.defaultdict(set)
    for fid, k in cur.execute('SELECT "findId", "categoryKey" FROM "FindCategory"'): also[fid].add(k)

    moves, adds, qmoves, qadds, full = [], [], [], [], []
    def plan(rows, mv, ad, queue):
        for row in rows:
            i, src, t = row[:3]
            have = set(row[3] or []) if queue else also[i]
            dest, sec, rule = classify(src, t)
            if dest:
                mv.append((i, src, dest, rule, t)); have.discard(dest)
            if sec and sec not in have and sec != (dest or src):
                if len(have) < MAX_ALSO: have.add(sec); ad.append((i, sec, rule))
                else: full.append(t)
    plan(finds, moves, adds, False)
    plan(queued, qmoves, qadds, True)

    os.makedirs(OUT, exist_ok=True)
    tally = collections.Counter((s, d, r) for _, s, d, r, _ in moves)
    qtally = collections.Counter((s, d, r) for _, s, d, r, _ in qmoves)
    with open(f"{OUT}/placements.txt", "w") as f:
        for (s, d, r) in sorted(set(tally) | set(qtally)):
            f.write(f"\n## {s} -> {d} ({r}): {tally[(s, d, r)]} finds / {qtally[(s, d, r)]} queued\n")
            for _, s2, d2, r2, t in moves + qmoves:
                if (s2, d2, r2) == (s, d, r): f.write(f"  {t}\n")
        f.write("\n## Secondary listing skipped (already 2)\n")
        for t in full: f.write(f"  {t}\n")
    with open(f"{OUT}/moves.tsv", "w") as f:
        f.write("kind\tid\tfrom\tto\trule\n")
        for i, s, d, r, _ in moves: f.write(f"find\t{i}\t{s}\t{d}\t{r}\n")
        for i, s, d, r, _ in qmoves: f.write(f"queue\t{i}\t{s}\t{d}\t{r}\n")
        for i, k, r in adds: f.write(f"find-also\t{i}\t\t{k}\t{r}\n")
        for i, k, r in qadds: f.write(f"queue-also\t{i}\t\t{k}\t{r}\n")
    dests = collections.Counter(d for _, _, d, _, _ in moves)
    qdests = collections.Counter(d for _, _, d, _, _ in qmoves)
    summary = {"finds_moved": len(moves), "queued_moved": len(qmoves),
               "by_destination": {d: [dests[d], qdests[d]] for d in sorted(set(dests) | set(qdests))},
               "by_source_rule": {f"{s} -> {d} ({r})": [tally[(s, d, r)], qtally[(s, d, r)]] for (s, d, r) in sorted(set(tally) | set(qtally))},
               "skipped_secondaries_full": len(full), "secondaries": dict(collections.Counter(k for _, k, _ in adds)), "queue_secondaries": dict(collections.Counter(k for _, k, _ in qadds))}
    json.dump(summary, open(f"{OUT}/summary.json", "w"), indent=1)
    print(json.dumps(summary, indent=1))
    if not apply:
        print("dry run; --apply to write"); return

    with con.transaction():
        for k, c in CATS.items():
            cur.execute('INSERT INTO "Category" (key, slug, label, "parentKey", "sortOrder", blurb, "createdByName") VALUES (%s, %s, %s, %s, 0, %s, %s) '
                        'ON CONFLICT (key) DO UPDATE SET slug = EXCLUDED.slug, label = EXCLUDED.label, "parentKey" = EXCLUDED."parentKey", blurb = EXCLUDED.blurb',
                        (k, c["slug"], c["label"], c["parent"], c["blurb"], "posters-subject-parents.py"))
        for i, s, d, r, _ in moves:
            cur.execute('UPDATE "Find" SET category = %s, subcategories = %s WHERE id = %s', (d, [], i))
            cur.execute('INSERT INTO "FindMove" (id, "findId", "fromKey", "toKey", "alsoIn", rule, batch) VALUES (gen_random_uuid()::text, %s, %s, %s, %s, %s, %s)',
                        (i, s, d, [k for j, k, _ in adds if j == i], f"poster: {r}", BATCH))
            cur.execute('DELETE FROM "FindCategory" WHERE "findId" = %s AND "categoryKey" = %s', (i, d))
        for i, k, r in adds:
            cur.execute('INSERT INTO "FindCategory" ("findId", "categoryKey", origin, rule) VALUES (%s, %s, \'AUTOMATED\', %s) ON CONFLICT DO NOTHING', (i, k, f"{BATCH}: {r}"))
        for i, s, d, r, _ in qmoves:
            cur.execute('UPDATE "QueueItem" SET category = %s, subcategories = %s, "alsoIn" = array_remove("alsoIn", %s) WHERE id = %s', (d, [], d, i))
        for i, k, r in qadds:
            cur.execute('UPDATE "QueueItem" SET "alsoIn" = array_append("alsoIn", %s) WHERE id = %s AND NOT (%s = ANY("alsoIn"))', (k, i, k))
        for slug, k in REDIRECTS.items():
            cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO UPDATE SET "toKey" = EXCLUDED."toKey", batch = EXCLUDED.batch',
                        (slug, k, k, BATCH))
        cur.execute('DELETE FROM "CategoryRedirect" r USING "Category" c WHERE r."fromSlug" = c.slug')
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'posters-subject-parents.py\')',
                    (AUTO, json.dumps({"batch": BATCH, **{k: v for k, v in summary.items() if k != "by_source_rule"}})))
    print("applied", BATCH)


if __name__ == "__main__":
    main()
