#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Second pass over the two catch-alls left by the 2026-12-16 tree: Curiosities and
Home & Decor › Decorative Objects. Approved finds and queued items there are
matched by fixed word rules on the title, into categories that already exist.
Read-only: it never writes to the database. It prints counts and writes a TSV
of proposed moves plus the leftovers grouped by what they look like, for
Chris to approve. Groups that would need a new category are only reported,
never created (docs/categories.md: a category spins off at 15 finds).

Usage (from the app folder): uv run --script scripts/catchall-second-pass.py [--out DIR]
"""
import argparse, collections, re
from pathlib import Path

import psycopg

SOURCES = ("CURIOSITIES", "HOME_DECOR_DECORATIVE_OBJECTS")


def W(*words):
    return re.compile(r"(?<![a-z0-9])(" + "|".join(words) + r")(?![a-z0-9])", re.I)


CAR_MAKERS = ["wolseley", "delage", "simplex", "talbot", "dkw", "hudson", "iso", "elva", "suzuki", "steyr-puch",
              "riley", "daimler", "rolls-royce", "buick", "land rover", "maserati", "toyota", "porsche", "ford",
              "chevrolet", "cadillac", "jaguar", "mercedes-benz", "bentley", "alfa romeo", "lancia", "fiat"]
MOTO_MAKERS = ["excelsior", "ajs", "indian", "velocette", "mv agusta", "moto guzzi", "bsa", "norton", "triumph",
               "harley-davidson", "vincent", "brough"]

# First match wins. Ordered so the narrower rule comes before a broader one that
# would also match (Yayoi pot before Asian art, race visor before cars).
RULES = [
    ("luggage: stays", W(r"trunk", r"suitcases?"), "STAY"),
    ("folk art", W(r"folk art", r"santons?", r"pokerwork", r"wood carving", r"russian horse figurine"), "TRIBAL_ART"),
    ("modern bike part: reject?", W(r"dropper seatpost", r"fox factory"), None),
    ("watch maker", W(r"lange & s[öo]hne", r"philippe dufour", r"mb&f", r"haldimann", r"urban j[üu]rgensen",
                      r"franck muller", r"ulysse nardin", r"piaget", r"bulgari octo"), "WATCHES"),
    ("motorsport", W(r"race-used", r"f1"), "AUTOMOTIVE_MOTORSPORT"),
    ("dated car", re.compile(r"^(18|19|20)\d\d\s+(" + "|".join(map(re.escape, CAR_MAKERS)) + r")\b", re.I), "CARS"),
    ("dated motorcycle", re.compile(r"^(19)\d\d\s+(" + "|".join(map(re.escape, MOTO_MAKERS)) + r")\b", re.I), "MOTORCYCLES"),
    ("moped", W(r"moped", r"mobyx"), "MOTORCYCLES"),
    ("wwii field gear", W(r"jerry can"), "MILITARIA_WWII_FIELD_GEAR"),
    ("petroliana", W(r"esso", r"gallon can"), "PETROLIANA"),
    ("militaria wwii", W(r"wwii", r"ww2", r"wehrmacht"), "MILITARIA_WWII"),
    ("militaria", W(r"carbine", r"regiment"), "MILITARIA"),
    ("hand tool", W(r"disston", r"hand saw", r"auger bit", r"slick", r"travisher", r"stanley", r"bit brace", r"plane"),
     "GARAGE_TOOLS_HAND_TOOLS"),
    ("typewriter", W(r"hermes featherweight", r"typewriter"), "OFFICE_WRITING_TYPEWRITERS"),
    ("writing & desk", W(r"inkstand", r"writing slope", r"writing box", r"clipboard", r"pocket jotter"), "OFFICE_WRITING"),
    ("storyboard", W(r"storyboard"), "FILM_TV"),
    ("magazine cover", W(r"new yorker cover"), "BOOKS_PAPER_EPHEMERA"),
    ("postal & photo cards", W(r"airmail", r"envelope", r"cover", r"photo card", r"portrait card", r"catalogue and ephemera"),
     "BOOKS_PAPER_EPHEMERA"),
    ("book", re.compile(r"\bbook\b|box set|\bby [A-ZÉ][\w.']*( [A-Z][\w.']*)*, (1[6-9]|20)\d\d$"), "RARE_BOOKS"),
    ("map", W(r"plan de la ville", r"map"), "MAPS_GLOBES_ANTIQUE_MAPS"),
    ("fossil & mineral", W(r"tooth", r"fossil", r"petrified", r"fluorite", r"crystals?", r"mineral"), "NATURAL_HISTORY"),
    ("scientific & medical", W(r"hydrometer", r"aspirator", r"atomizer", r"medical", r"x-ray", r"electricity meter",
                               r"holland circle", r"tachometer"), "SCIENTIFIC_INSTRUMENTS"),
    ("lap steel", W(r"lap steel"), "GUITARS"),
    ("jukebox", W(r"jukebox"), "ARCADE_PINBALL"),
    ("camera", W(r"pentax", r"point & shoot"), "CAMERAS"),
    ("aviation", W(r"aircraft", r"aerodrome", r"boeing", r"flight simulator"), "TRANSPORTATION_AVIATION_AIRLINES"),
    ("ship model", W(r"ship in a bottle", r"ship", r"canoe model"), "NAUTICAL"),
    ("horse-drawn", W(r"carriage", r"phaeton", r"wagon", r"market barrow"), "TRANSPORTATION"),
    ("japanese ceramics", W(r"yayoi"), "CERAMICS_JAPANESE_CERAMICS"),
    ("asian art", W(r"jade", r"snuff bottle", r"bi disc", r"cloisonn[ée]", r"canton(ese)? enamel", r"qing", r"joseon",
                    r"o-natsume", r"buddhist", r"shimazu", r"chochin", r"hibachi", r"momoyama", r"kris", r"suanpan"),
     "ART_ASIAN_ART"),
    ("royal doulton", W(r"royal doulton"), "CERAMICS_ROYAL_DOULTON"),
    ("british pottery", W(r"minton", r"alfred meakin", r"johnson bros", r"ironstone"), "CERAMICS_BRITISH_PORCELAIN_POTTERY"),
    ("silver & gilt", W(r"vermeil", r"king's pattern", r"gilt metal card tray", r"nautilus cup"), "SILVER_METALWARE"),
    ("bell", W(r"bell"), "SILVER_METALWARE_COPPER_BRASS_IRON"),
    ("trophy", W(r"trophy cup"), "SILVER_METALWARE"),
    ("ring", W(r"ring"), "JEWELRY_RINGS"),
    ("painting", W(r"canvas", r"hugues merle"), "ART_PAINTINGS"),
    ("print after", W(r"engraving", r"after heywood hardy"), "ART_PRINTS"),
    ("textile", W(r"needlepoint", r"wall hanging", r"quilt", r"bedspread"), "DESIGN_TEXTILES"),
    ("wall lights", W(r"wall lights?"), "LIGHTING"),
    ("lantern & spotlight", W(r"lantern", r"spotlight"), "LIGHTING"),
    ("seating", W(r"beanbag"), "FURNITURE_SEATING_LOUNGE_CHAIRS"),
    ("table", W(r"il tavolo"), "FURNITURE_TABLES"),
    ("storage", W(r"plan chest", r"coffer", r"hansa chest", r"locker"), "FURNITURE_STORAGE"),
    ("furniture", W(r"bedroom set", r"plant stand"), "FURNITURE"),
    ("sport", W(r"cricket bat"), "SPORTS"),
    ("toy", W(r"automaton", r"fairground model", r"game board", r"renate m[üu]ller", r"pram"), "GAMES_TOYS"),
    ("branded bottle", W(r"(soda|milk|water|crush) bottle"), "POSTERS_ADVERTISING_FOOD_DRINK"),
    ("barware & serving", W(r"decanter", r"liqueur set", r"cocktail", r"bottle openers?", r"champagne cooler",
                            r"corkscrew", r"serveware", r"napkin", r"tray", r"cups", r"siphons?", r"picnic set",
                            r"kettle"), "DESIGN_TABLEWARE"),
]

# Leftovers that would need a category that doesn't exist yet. Reported only.
GROUPS = [
    ("Kitchenalia (eBay: Collectibles › Kitchen & Home)", W(r"molds?", r"moulds?", r"egg beater", r"rolling pin",
     r"coffee grinder", r"spice jars", r"ladle( rack)?", r"spoon rack", r"rantang", r"food carrier", r"juicer",
     r"osterizer", r"clothes iron", r"mangle", r"trivet", r"sink", r"wood stove")),
    ("Holiday & Seasonal (eBay: Collectibles › Holiday & Seasonal)", W(r"christmas", r"nutcracker", r"santa", r"elves",
     r"easter", r"gnome")),
    ("Luggage & Travel (eBay: Collectibles › Luggage, 1stDibs: Trunks & Luggage)", W(r"suitcases?", r"trunk",
     r"picnic case", r"security case", r"sewing basket")),
    ("Tobacciana (eBay: Collectibles › Tobacciana)", W(r"cigar", r"cigarette", r"clay pipes", r"vesta")),
    ("Banks (eBay: Collectibles › Banks, Registers & Vending)", W(r"bank")),
    ("Umbrella & coat stands (stay in Decorative Objects?)", W(r"umbrella", r"coat (rack|stand)")),
]


def db_url():
    env = {}
    for name in (".env", ".env.local"):
        p = Path(name)
        if p.exists():
            for line in p.read_text().splitlines():
                m = re.match(r'^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$', line)
                if m:
                    env[m[1]] = m[2]
    return env["DATABASE_URL"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="docs/catchall-second-pass-2026-12-16")
    a = ap.parse_args()
    with psycopg.connect(db_url()) as c:
        c.read_only = True
        labels = {k: (pl + " › " if pl else "") + l for k, l, pl in c.execute(
            'select c.key, c.label, p.label from "Category" c left join "Category" p on p.key = c."parentKey"')}
        items = [("find", *r) for r in c.execute(
            'select id, category, title from "Find" where status = \'APPROVED\' and category = any(%s) order by category, title',
            (list(SOURCES),))]
        items += [("queued", *r) for r in c.execute(
            'select id, category, title from "QueueItem" where status = \'QUEUED\' and category = any(%s) order by category, title',
            (list(SOURCES),))]

    moves, left = [], []
    for kind, id_, cat, title in items:
        hit = next(((name, to) for name, rx, to in RULES if rx.search(title)), None)
        if hit and hit[1] not in (cat, "STAY"):
            assert hit[1] is None or hit[1] in labels, hit
            moves.append((kind, id_, cat, hit[1] or "", hit[0], title))
        else:
            group = next((g for g, rx in GROUPS if rx.search(title)), "no rule")
            left.append((kind, id_, cat, group, title))

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "moves.tsv", "w") as f:
        f.write("kind\tid\tfrom\tto\trule\ttitle\n")
        for m in moves:
            f.write("\t".join(m) + "\n")
    with open(out / "leftovers.tsv", "w") as f:
        f.write("kind\tid\tcategory\tgroup\ttitle\n")
        for l in left:
            f.write("\t".join(l) + "\n")

    def n(cat, kind=None):
        return sum(1 for i in items if i[2] == cat and (kind is None or i[0] == kind))
    for cat in SOURCES:
        mv = [m for m in moves if m[2] == cat]
        print(f"{labels[cat]}: {n(cat, 'find')} finds + {n(cat, 'queued')} queued; "
              f"{len(mv)} would move, {n(cat) - len(mv)} would stay")
        for to, k in collections.Counter(labels.get(m[3], m[4]) for m in mv).most_common():
            print(f"  -> {to}: {k}")
    print("Leftovers by group:")
    for g, k in collections.Counter((l[2], l[3]) for l in left).most_common():
        print(f"  {labels[g[0]]} / {g[1]}: {k}")
    print(f"wrote {out}/moves.tsv and {out}/leftovers.tsv")


if __name__ == "__main__":
    main()
