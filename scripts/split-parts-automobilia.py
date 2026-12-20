#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Split Motoring › Parts & Automobilia (2026-12-20, Chris's notes in the project thread).

- Parts & Automobilia becomes Automobilia (same key), divided by type.
- Parts become two distinct categories: Cars › Car Parts and
  Motorcycles, Mopeds & Scooters › Motorcycle Parts, each divided by kind of part.
- Things that were never automobilia leave: gas and oil to Petroliana, race gear
  to Motorsport, bicycle tyres to Cycling, watch ads to Wristwatches, and the
  "Indian" / "Dodge" / "Pontiac" word accidents to where they belong.
- Toys leave every Motoring category (and Motorsport) for Toys & Games.
- In Motorcycles, "Indian" alone no longer counts: only Indian motorcycles stay.

Every approved find and queued item is placed by fixed word rules on its title;
nothing asks a model. A new sub needs MIN items or its items stay in the parent.
Anything a rule can't place stays where it is (the Automobilia parent).

Dry run by default: prints counts and samples, writes reports to
docs/split-parts-automobilia/, changes nothing. --apply writes it all in one
transaction (back up first), logged as FindMove rows, CategoryRedirect rows and a
CategoryLog row under the batch below. Undo: docs/split-parts-automobilia/UNDO.md.

Usage (from the app folder, env loaded):
  uv run --script scripts/split-parts-automobilia.py [--apply] [--report DIR]
"""
import argparse, collections, json, os, re
from pathlib import Path

import psycopg

BATCH = "split-parts-automobilia-2026-12-20"
MIN = 5


def W(*words):
    return re.compile(r"(?<![a-z0-9])(" + "|".join(words) + r")(?![a-z0-9])", re.I)


AUTOMOBILIA = "AUTOMOTIVE_AUTOMOBILIA"
# (key, label, parent, slug, blurb). Existing keys keep their key; only label/slug/blurb change.
NODES = [
    (AUTOMOBILIA, "Automobilia", "AUTOMOTIVE", "automobilia",
     "Plates, mascots, badges, sales literature, dealer pieces and car-world art."),
    ("AUTOMOBILIA_PLATES", "License Plates & Toppers", AUTOMOBILIA, "license-plates-toppers",
     "Licence and number plates, plate toppers and frames."),
    ("AUTOMOBILIA_LITERATURE", "Brochures, Manuals & Books", AUTOMOBILIA, "brochures-manuals-books",
     "Sales brochures, owner's manuals, factory yearbooks and motoring books."),
    ("AUTOMOBILIA_MASCOTS", "Hood Ornaments & Mascots", AUTOMOBILIA, "hood-ornaments-mascots",
     "Radiator mascots, hood ornaments and radiator caps."),
    ("AUTOMOBILIA_BADGES", "Badges & Emblems", AUTOMOBILIA, "badges-emblems",
     "Grille and club badges, emblems and rally plaques."),
    ("AUTOMOBILIA_DEALER", "Dealer Items & Advertising", AUTOMOBILIA, "dealer-items-advertising",
     "Dealer signs, thermometers, counter displays and period print ads."),
    ("AUTOMOBILIA_ART", "Photos & Art", AUTOMOBILIA, "automobilia-photos-art",
     "Photographs, paintings, prints and sculpture of cars and their people."),
    ("AUTOMOBILIA_GIFTS", "Clubs, Clocks & Gifts", AUTOMOBILIA, "clubs-clocks-gifts",
     "Car-club jackets, wall clocks, key cases, medals and other marque gifts."),
    ("AUTOMOBILIA_MODELS", "Promo & Styling Models", AUTOMOBILIA, "promo-styling-models",
     "Factory styling and wind-tunnel models, dealer promotional models."),
    ("CARS_PARTS", "Car Parts", "CARS", "car-parts",
     "Original parts for old cars: lamps, wheels, engines, body panels, dashboards and tool kits."),
    ("CARS_PARTS_LIGHTING", "Lighting", "CARS_PARTS", "car-parts-lighting",
     "Headlamps, side and tail lamps, spotlights."),
    ("CARS_PARTS_WHEELS", "Wheels, Hubcaps & Tires", "CARS_PARTS", "wheels-hubcaps-tires",
     "Wheels, hubcaps, wheel covers and tyres."),
    ("CARS_PARTS_ENGINE", "Engine & Mechanical", "CARS_PARTS", "engine-mechanical",
     "Engines, carburettors, magnetos, horns and the rest under the bonnet."),
    ("CARS_PARTS_BODY", "Body & Trim", "CARS_PARTS", "body-trim",
     "Bonnets, noses, panels, bumpers, grilles and script."),
    ("CARS_PARTS_INTERIOR", "Dash, Gauges & Interior", "CARS_PARTS", "dash-gauges-interior",
     "Dashboards, gauges, clocks, steering wheels and knobs."),
    ("CARS_PARTS_TOOL_KITS", "Factory Tool Kits", "CARS_PARTS", "factory-tool-kits",
     "Original tool rolls, jacks and pumps supplied with the car."),
    ("MOTORCYCLES_PARTS", "Motorcycle Parts", "MOTORCYCLES", "motorcycle-parts",
     "Original parts for old motorcycles, mopeds and scooters."),
]
NODE = {k: (label, parent, slug, blurb) for k, label, parent, slug, blurb in NODES}
SUBS_OPTIONAL = {k for k, *_ in NODES if k not in (AUTOMOBILIA, "CARS_PARTS", "MOTORCYCLES_PARTS")}

# Motoring families the toy rule sweeps (keys as of 12/20).
MOTORING = ["AUTOMOTIVE", "CARS", "MOTORCYCLES", "NAUTICAL", "TRANSPORTATION_AVIATION_AIRLINES",
            "TRANSPORTATION_RAILROADIANA", AUTOMOBILIA, "PETROLIANA", "PETROLIANA_PUMPS_GLOBES", "AUTOMOTIVE_MOTORSPORT"]

SCALE = r"(?<!\d )(?<!\d-)(?<!\d)1[:/](3|4|5|6|8|9|10|12|16|18|20|24|25|32|36|43|48|64|87)(?![\d\x22\u201d])"

# ---- Toys ---------------------------------------------------------------------------
TOY_MAKER = W(r"hubley", r"marx", r"linemar", r"tootsie ?toys?", r"dinky", r"corgi", r"matchbox", r"lesney", r"hot wheels",
              r"buddy ?l", r"tonka", r"structo", r"keystone (toy|truck|steam shovel)", r"kingsbury", r"arcade (toy|cast)", r"nylint",
              r"smith[- ]miller", r"wyandotte", r"ertl", r"majorette", r"siku", r"solido", r"norev", r"britains", r"bandai",
              r"yonezawa", r"ichiko", r"nomura", r"t\.n\.", r"cragstan", r"alps", r"schuco", r"lehmann", r"distler", r"bing",
              r"m[aä]rklin", r"lionel", r"american flyer", r"hornby", r"elastolin", r"lineol", r"timpco", r"tucher (&|\+|and) walther",
              r"chad valley", r"unique art", r"asahi toy", r"a\.t\.c\.", r"minichamps", r"bbr", r"cmc", r"exoto", r"burago",
              r"auburn rubber", r"sun rubber", r"buffalo toy", r"strauss", r"mohawk (tin|toy)", r"schoenhut", r"converse toys", r"spesco",
              r"testors", r"cox (thimble|\.049|engine|plane|car|toy)", r"mattel", r"barbie", r"murray", r"amf", r"toschi", r"d\.?p\.? clark", r"hull co", r"mamod",
              r"eligor", r"hachette", r"aurora (ho|slot|model|motoring)", r"m\.r\.f\.", r"resin cars?", r"amalgam",
              r"kid'?s .{0,25}(car|motorbike|scooter)", r"scale (f1 )?(car|model)", r"scale (car )?model", r"hpi", SCALE)
TOY_WORD = W(r"toys?", r"tin[- ]?litho", r"tinplate", r"tin (car|truck|bus|plane|boat|toy|train|motorcycle|wind[- ]?up|friction)",
             r"wind[- ]?up", r"clockwork", r"friction( drive)?", r"battery[- ]?(operated|powered)", r"die[- ]?cast", r"diecast",
             r"pressed steel", r"cast[- ]iron (toy|car|truck|motorcycle)", r"pedal car", r"slot cars?", r"model (\w+ )?kit",
             r"rc", r"r/c", SCALE, r"play ?set", r"toy train", r"dolls?", r"board game")
NOT_TOY = W(r"wind[- ]?up clock", r"oil can", r"keystone (shield|badge)", r"bing crosby", r"helmet", r"pit badge",
            r"scale model of", r"lightship", r"barque", r"styling", r"wind tunnel", r"promotional", r"architectural scale model",
            r"clock", r"plaster", r"concept", r"color model", r"design model", r"construction mould", r"dealer", r"patent model",
            r"sculpture", r"art model", r"half model", r"advertisement", r"table", r"stools?")
# A bare "model" counts as a scale model only where real things aren't also called models (ships, planes, a "1964 Lambretta winter model").
MODEL = re.compile(r"\bmodels?\b(?!\s+([a-z]|\d+)\b)(?!\s+a&b)", re.I)
MODEL_OK = {AUTOMOBILIA, "AUTOMOTIVE", "CARS", "AUTOMOTIVE_MOTORSPORT", "PETROLIANA"}
GAMES = W(r"board game", r"traffic game", r"game with")
DOLLS = W(r"dolls?", r"barbie", r"skipper", r"francie", r"midge")
TIN = W(r"tin", r"tinplate", r"tin-litho", r"wind[- ]?up", r"clockwork", r"friction", r"battery[- ]?(operated|powered)", r"lehmann", r"schuco",
        r"distler", r"marx", r"linemar", r"bandai", r"yonezawa", r"alps", r"nomura", r"t\.n\.", r"cragstan", r"unique art")
DIECAST = W(r"die[- ]?cast", r"diecast", SCALE, r"hpi", r"dinky", r"corgi", r"matchbox", r"lesney",
            r"hot wheels", r"tootsie ?toys?", r"hubley", r"minichamps", r"bbr", r"cmc", r"exoto", r"burago", r"toschi", r"model (\w+ )?kit",
            r"rc", r"r/c", r"slot cars?", r"pressed steel", r"buddy ?l", r"tonka", r"structo", r"nylint", r"smith[- ]miller", r"ertl",
            r"cast[- ]iron", r"rubber", r"testors", r"eligor", r"hachette", r"resin", r"amalgam", r"aurora", r"scale", r"model",
            r"mamod")


def toy_place(t, old=AUTOMOBILIA):
    """The Toys & Games key for a toy, or None if the title isn't a toy."""
    if NOT_TOY.search(t) and not re.search(r"\btoy\b", t, re.I):
        return None
    generic = old in MODEL_OK and MODEL.search(t) and not re.search(r"\bmodel\s+(t|a)\b|(19|20)\d\d'?s?\s+model|(winter|summer|year) model", t, re.I) \
        and not any(rx.search(t) for rx in (PLATES, MASCOTS, LITERATURE, ADS, BADGES))
    if not (TOY_WORD.search(t) or TOY_MAKER.search(t) or generic):
        return None
    if re.search(r"\b(mattel|barbie)\b", t, re.I) and not DOLLS.search(t):
        return "GAMES_TOYS"
    if DOLLS.search(t):
        return "GAMES_TOYS_DOLLS_BEARS"
    if GAMES.search(t) and not re.search(r"wind[- ]?up|friction", t, re.I):
        return "GAMES_TOYS_RPG"
    if TIN.search(t):
        return "TOYS_TIN_WINDUP"
    if DIECAST.search(t):
        return "GAMES_TOYS_DIECAST_MODEL_VEHICLES"
    return "GAMES_TOYS"


# ---- "Indian" without a motorcycle -----------------------------------------------------
INDIAN = W(r"indian")
INDIAN_MOTO = W(r"motorcycles?", r"moto", r"cycle", r"chief", r"scout", r"four", r"springfield", r"wigwam", r"sidecar",
                r"tank", r"fenders?", r"twin", r"single cylinder", r"prince", r"sport scout", r"warrior", r"arrow", r"brave",
                r"key switch", r"rider'?s", r"hubcaps?", r"dealership", r"motor oil", r"oil can", r"separator oil", r"red indian")
INDIAN_HOME = [
    (W(r"salt (&|and) pepper", r"shakers?", r"pitcher", r"crockery", r"stoneware"), "HOME_DECOR_KITCHENALIA"),
    (W(r"bowl", r"pottery", r"bauer"), "CERAMICS"),
    (W(r"lamp", r"shade"), "LIGHTING_TABLE_DESK_LAMPS"),
    (W(r"figures?", r"figurines?", r"elastolin", r"wild west set", r"cowboy"), "GAMES_TOYS"),
    (W(r"christmas", r"ornament", r"knick ?knack", r"mirror", r"medallion", r"wall art"), "HOME_DECOR_DECORATIVE_OBJECTS"),
]


def indian_home(t):
    """Where a non-motorcycle "Indian" item goes, or None if it is (or might be) the motorcycle or a car mascot."""
    if not INDIAN.search(t) or INDIAN_MOTO.search(t):
        return None
    if re.search(r"mascot|hood ornament|radiator cap|pontiac", t, re.I):
        return None
    for rx, to in INDIAN_HOME:
        if rx.search(t):
            return to
    return None


# ---- Out of Automobilia: things that were never automobilia ---------------------------
MISFILE = [
    # word accidents (MOTOR regexes in the 12/20 batch selector)
    (W(r"dodge inc"), "HOME_DECOR_DECORATIVE_OBJECTS", "Dodge Inc. (a maker, not the car)"),
    (W(r"pontiac building"), "ART_PRINTS", "Pontiac Building (Chicago)"),
    (W(r"car coat", r"cowichan", r"cardigan", r"sweater"), "CLOTHING_MENS", "clothing"),
    (W(r"radiator cover"), "HOME_DECOR_DECORATIVE_OBJECTS", "architectural radiator cover"),
    (W(r"carriage house model"), "HOME_DECOR_DECORATIVE_OBJECTS", "architectural model"),
    (W(r"hall of fame collection (boot|suit|glove) display case"), "AUTOMOTIVE_MOTORSPORT", "race-gear display case"),
    (W(r"railroad", r"dining car", r"banquet lamp", r"astral"), None, "railroad or house lamp"),  # placed below
    (W(r"hunting knife", r"knife"), "KNIVES", "knife"),
    (W(r"mountain e-?bike", r"e-?bike", r"tubeless", r"clincher", r"maxxis", r"kenda", r"45nrth", r"continental (kryptotal|argotal)",
       r"schwalbe", r"\d{3}c", r"29x", r"27\.5", r"tubular", r"700 ?x ?\d+"), "SPORTS_CYCLING", "bicycle tyre"),
    (W(r"chalkware"), "LIGHTING_TABLE_DESK_LAMPS", "lamp"),
    (W(r"gainey", r"planter"), "CERAMICS", "planter"),
]
# One-off word accidents seen on 12/20 (titles matched "auto", "motor", "parts" or a car make by chance).
STRAYS = [
    (W(r"christmas ornaments?", r"santa", r"candy box", r"wood bowl", r"vanity gift set", r"tissue dispenser"), "HOME_DECOR_DECORATIVE_OBJECTS"),
    (W(r"film camera", r"super 8"), "CAMERAS"),
    (W(r"dorman", r"pep boys", r"x-it", r"aircraft finish tin", r"tins? organi[sz]ers?"), "ADVERTISING_TINS_PACKAGING"),
    (W(r"12at7", r"6sn7", r"getter", r"vacuum tubes?"), "ELECTRONICS"),
    (W(r"leech lake map", r"original vintage .* map"), "MAPS_GLOBES"),
    (W(r"power rangers?"), "GAMES_TOYS_ACTION_FIGURES"),
    (W(r"candlesticks?", r"gorham"), "SILVER_METALWARE"),
    (W(r"flannel", r"coveralls", r"workwear"), "CLOTHING_MENS"),
    (W(r"mink", r"fur collar"), "CLOTHING_WOMENS"),
    (W(r"copper lamp", r"lampshade", r"lotus leaf"), "LIGHTING_TABLE_DESK_LAMPS"),
    (W(r"textbooks?"), "BOOKS_PAPER"),
    (W(r"college football", r"football .*programs?"), "SPORTS"),
    (W(r"schooner", r"model sailboat", r"ship model", r"yacht clock"), "NAUTICAL"),
    (W(r"tubes", r"12sl7\w*"), "ELECTRONICS"),
    (W(r"purse", r"evening bag", r"vanity bag", r"clutch"), "CLOTHING_BAGS_ACCESSORIES"),
    (W(r"shift dress", r"mini dress", r"cocktail mini"), "CLOTHING_WOMENS"),
    (W(r"dollhouse"), "GAMES_TOYS_DOLLS_BEARS"),
    (W(r"parker 75", r"ballpoint", r"fountain pen"), "OFFICE_WRITING"),
    (W(r"music box"), "HOME_DECOR_DECORATIVE_OBJECTS"),
    (W(r"bookends sculptures?", r"lucite .* cat", r"op-art figurine"), "ART_SCULPTURE"),
    (W(r"dc-?6 airplane", r"airplane brass pin"), "TRANSPORTATION_AVIATION_AIRLINES"),
]
# AD Patina sells period print ads of everything; only the motoring ones are automobilia.
MOTOR_AD = W(r"land rover", r"range rover", r"defender", r"discovery", r"volvo", r"shelby", r"bronco", r"mercedes", r"audi", r"saab",
             r"toyota", r"datsun", r"nissan", r"honda", r"mazda", r"amc", r"jeep", r"aston martin", r"rolls[- ]royce", r"bentley",
             r"austin", r"jaguar", r"porsche", r"renault", r"peugeot", r"delorean", r"lotus", r"bmw", r"volkswagen", r"vw", r"ferrari",
             r"lamborghini", r"maserati", r"alfa romeo", r"fiat", r"lancia", r"chevrolet", r"ford", r"cadillac", r"buick", r"chinetti",
             r"\bcars?\b", r"motor", r"racing", r"rally", r"grand prix")
AIRLINE_AD = W(r"air france", r"boac", r"pan am", r"boeing", r"delta air", r"alitalia", r"swissair", r"airlines?", r"jetliner", r"twa")
MARQUE = W(r"buick", r"triumph", r"volkswagen", r"vw", r"ferrari", r"porsche", r"jaguar", r"mercedes", r"bmw", r"alfa romeo", r"ford",
           r"chevrolet", r"chevy", r"cadillac", r"lamborghini", r"maserati", r"mg", r"bentley", r"rolls[- ]royce", r"lancia", r"fiat",
           r"citro[eë]n", r"bugatti", r"aston martin", r"lotus", r"packard", r"studebaker", r"pontiac", r"oldsmobile", r"dodge", r"plymouth")
WATCH = W(r"hamilton automatic", r"wrist ?watch", r"watch\b", r"pocket watch", r"stop ?watch", r"automatic,? ", r"selfwinder", r"swatch", r"deepdiver")
DRIVERS = W(r"senna", r"schumacher", r"mansell", r"andretti", r"piquet", r"villeneuve", r"lauda", r"ickx", r"prost", r"simoncelli",
            r"vettel", r"leclerc", r"alesi", r"lewis hamilton", r"raikkonen", r"alonso", r"fittipaldi", r"stewart tyrrell")
ART_WORDS = W(r"gicl[eé]e", r"painting", r"print", r"photos?", r"photograph\w*", r"illustrations?", r"poster", r"lithograph", r"etching", r"drawing", r"portrait")
WATCH_AD = W(r"rolex", r"heuer", r"universal gen[eè]ve", r"omega", r"patek", r"longines", r"breitling", r"cartier", r"jaeger",
             r"zenith", r"tudor", r"seiko", r"iwc", r"vulcain", r"porsche design by iwc", r"gallet", r"wittnauer", r"hamilton watch", r"bulova", r"wristwatch", r"chronograph")
GAS = W(r"esso", r"texaco", r"mobil ?(gas|oil)?", r"gulf", r"sunoco", r"conoco", r"phillips 66", r"sinclair", r"chevron", r"standard oil",
        r"shell", r"castrol", r"valvoline", r"pennzoil", r"quaker state", r"humble( oil)?", r"gilbarco", r"tokheim", r"wayne",
        r"red crown", r"richfield", r"tydol", r"veedol", r"kendall", r"husky", r"signal",
        r"union 76", r"anti ?freeze", r"skelly", r"cities service", r"pure oil", r"marathon", r"fina", r"bp", r"aral", r"agip",
        r"motor oil", r"oil can", r"gas pump", r"petrol pump", r"gasoline", r"filling station", r"service station", r"gas station",
        r"gas pump globe", r"oil (bottle|rack|cabinet|dispenser)", r"lubester", r"grease can")
PUMP_GLOBE = W(r"pump", r"globe", r"lubester")
NOT_GAS = W(r"tire", r"tyre", r"spark plug", r"tin litho mechanical", r"toy")
RACE = W(r"race[- ]?(used|worn)", r"pit crew", r"sidepod", r"race suit", r"racing (suit|gloves?|helmet|boots)", r"helmet",
         r"(driver|racing|race|f1|nomex) gloves?", r"\w+ gloves", r"f1 car", r"formula (one|1) car", r"pit board", r"pit badge",
         r"(benetton|williams|tyrrell|brabham|ligier|minardi|jordan|arrows|march) b?\d{3}", r"race car (part|panel|nose|wing)",
         r"nose ?cones?", r"(rear|front|side) wings?", r"wing plate", r"side ?skirts?", r"cockpit", r"bodywork", r"balaclava",
         r"nomex", r"undershirt", r"driving suit", r"go kart", r"kart", r"(official|race|speedway) program", r"\d+ mile .*program",
         r"world 600", r"speedway", r"usac", r"movie set suit")
VEHICLE = re.compile(r"^(19|20)\d\d(-\d\d)?\s+(ford|chevrolet|chevy|dodge|gmc|international|jeep|willys|plymouth|buick|cadillac|packard|studebaker|hudson|nash|mercury|lincoln|oldsmobile|pontiac)\s+[\w-]+(\s+\w+)?$", re.I)
WHOLE_TRUCK = W(r"f-?\d{3} 4wd", r"pickup truck", r"\d{4} ford f-\d{3}")

# ---- Parts ----------------------------------------------------------------------------
MOTO_CONTEXT = W(r"motorcycles?", r"motorbike", r"moto", r"harley([- ]davidson)?", r"knucklehead", r"panhead", r"shovelhead",
                 r"flathead (harley|hd)", r"indian (chief|scout|four|motorcycle)", r"triumph (bonneville|tr\d|t\d{2,3}|trophy|tiger)",
                 r"bsa", r"norton", r"vincent", r"brough", r"ariel", r"matchless", r"ajs", r"velocette", r"ducati", r"bmw r\d+",
                 r"moto guzzi", r"vespa", r"lambretta", r"scooter", r"moped", r"cushman", r"whizzer", r"crocker", r"excelsior",
                 r"henderson", r"zundapp", r"jawa", r"husqvarna", r"bultaco", r"ossa", r"montesa", r"sidecar", r"cafe racer")
PARTS = [
    ("INTERIOR", W(r"dash(board)?", r"gauges?", r"speedometer", r"tachometer", r"rev counter", r"ammeter", r"oil pressure",
                   r"instruments?( and warning light)? panel", r"instrument cluster", r"steering wheel", r"gear ?(shift )?knob",
                   r"shift knob", r"dash clock", r"car clock", r"jaeger (clock|dash)", r"smiths (clock|gauge|instrument)",
                   r"car radio", r"car stereo", r"radio( and speaker| delete)", r"floor mats?", r"seats?", r"upholstery", r"leather swatch", r"interior")),
    ("TOOL_KITS", W(r"tool ?(kit|roll|bag)", r"tools?\b.*\b(ferrari|porsche|jaguar|bentley|rolls|mercedes|bugatti|alfa)",
                    r"(ferrari|porsche|jaguar|bentley|rolls|mercedes|bugatti|alfa)\b.*\btools?", r"jack\b", r"tyre pump", r"tire pump",
                    r"grease gun")),
    ("LIGHTING", W(r"head ?lamps?", r"head ?lights?", r"tail ?(lamps?|lights?)", r"side ?lamps?", r"spot ?lights?", r"spotlamp",
                   r"fog ?(lamps?|lights?)", r"driving lamps?", r"cowl lamps?", r"carriage lamps?", r"car lamps?", r"auto lamp",
                   r"car light", r"lucas (lamp|king of the road|no)", r"oil lamp", r"brass lamp", r"brass lantern", r"lantern",
                   r"lamp", r"lens(es)?")),
    ("WHEELS", W(r"hub ?caps?", r"wheel covers?", r"wheels?", r"rims?", r"tires?", r"tyres?", r"spinners?", r"knock[- ]?off",
                 r"baby moon", r"dog dish")),
    ("ENGINE", W(r"engines?", r"motor\b(?! (oil|club|car|show|racing|company|co\.|sales|works))", r"carb(urett?or)?s?", r"crank ?case",
                 r"cylinder heads?", r"pistons?", r"magnetos?", r"distributor", r"spark plugs?", r"radiator(?! (cap|badge|mascot|emblem|ornament|cover))",
                 r"gear ?box", r"transmission", r"manifold", r"air cleaner", r"air filter", r"horns?", r"klaxon", r"fuel pump",
                 r"generator", r"dynamo", r"starter", r"exhaust", r"muffler", r"valve covers?", r"cam covers?", r"rocker covers?",
                 r"heater", r"oil filter", r"fan", r"crankshaft", r"fuses?", r"valve cores?")),
    ("BODY", W(r"bonnet", r"hood\b(?! ornament)", r"nose", r"fenders?", r"wings?", r"bumpers?", r"grille(?! badge)", r"grill(?! badge)",
               r"doors?", r"body panel", r"panel(?! (truck|van))", r"trunk lid", r"boot lid", r"script", r"tail ?fin", r"rear ?view mirror",
               r"wing mirror", r"window (motors?|winders?|regulators?)", r"windscreen", r"windshield", r"running board", r"chrome trim", r"trim", r"mould\b", r"body")),
]
PART_SUB = {"INTERIOR": "CARS_PARTS_INTERIOR", "TOOL_KITS": "CARS_PARTS_TOOL_KITS", "LIGHTING": "CARS_PARTS_LIGHTING",
            "WHEELS": "CARS_PARTS_WHEELS", "ENGINE": "CARS_PARTS_ENGINE", "BODY": "CARS_PARTS_BODY"}
MOTO_SUB_LABEL = {"INTERIOR": "Gauges & Controls", "TOOL_KITS": "Tool Kits", "LIGHTING": "Lighting", "WHEELS": "Wheels & Tires",
                  "ENGINE": "Engine & Mechanical", "BODY": "Tanks, Fenders & Body"}

# ---- Automobilia types (after parts, except the ones that must win over a parts word) ----
PLATES = W(r"licen[cs]e plates?", r"number plates?", r"auto tags?", r"plate toppers?", r"licen[cs]e (plate )?toppers?",
           r"licen[cs]e plate frames?", r"license frame", r"(dealer|truck|motorcycle|vanity|convention car|pair|tab) plates?")
LITERATURE = W(r"brochures?", r"catalog(ue)?s?", r"manuals?", r"handbooks?", r"owners? (handbook|manual|guide)", r"books?",
               r"booklets?", r"yearbooks?", r"year ?book", r"magazines?", r"instruction(s|al)?", r"price guides?", r"sales literature",
               r"folder", r"leaflet", r"pamphlet", r"spec(ification)? sheet", r"parts list", r"workshop", r"annual report",
               r"press kit", r"factory publication", r"published by the factory", r"literature", r"dealer album", r"color chips?",
               r"paint chips?", r"data book", r"road ?test", r"brochu\w*", r"blueprints?", r"press[- ]releases?",
           r"publications?", r"reviews", r"service bulletins?", r"portfolio", r"register", r"volumes?", r"sales folders?", r"menu card", r"guides?")
ADS = W(r"advertisements?", r"advertising", r"advert", r"\bad\b", r"dealer", r"dealership", r"thermometers?", r"counter (display|top)",
        r"countertop", r"display( (box|case|rack|stand|cabinet))?", r"store display", r"tire stand", r"tyre stand", r"calendars?",
        r"promotional", r"promo", r"giveaway", r"share giveaway", r"certificate", r"signs?", r"neon", r"porcelain sign",
        r"tin sign", r"enamel sign", r"showroom", r"point of sale", r"salesman'?s sample", r"pencils?", r"blotter", r"cardstock",
        r"marketing", r"banners?", r"weathervane", r"holder", r"michelin man", r"bibendum", r"sampler")
MODELS = W(r"styling (concept )?model", r"concept model", r"wind tunnel( test)? model", r"clay model", r"design model",
           r"promotional .*car", r"plaster .*car", r"plaster (color )?model", r"color model", r"dealer promo model", r"display model", r"construction mould")
MASCOTS = W(r"hood ornaments?", r"bonnet ornaments?", r"car mascots?", r"radiator mascots?", r"mascots?", r"radiator caps?",
            r"motometer", r"boyce motometer", r"lalique", r"flying lady", r"spirit of ecstasy", r"leaping (cat|jaguar)", r"jet hood",
            r"rocket hood", r"flying a", r"pelican")
BADGES = W(r"badges?", r"emblems?", r"grille badge", r"club badge", r"bumper badge", r"plaques?", r"medallions?", r"enamel crest",
           r"crest", r"insignia", r"hood emblem", r"trunk emblem", r"rally plate",
           r"coach ?builder.?s (tag|plates?)", r"builder.?s (tag|plates?)", r"stick ?pin", r"name tag", r"maker'?s? (name )?tag")
ART = W(r"photos?", r"photographs?", r"photograph by", r"b&w", r"paintings?", r"oil on", r"prints?", r"lithographs?", r"posters?",
        r"affiche", r"gouache", r"watercolou?r", r"drawings?", r"sketch", r"artwork", r"art\b", r"sculptures?", r"bronze", r"tapestry",
        r"illustration", r"original art", r"framed", r"canvas", r"cutaway", r"rendering", r"etchings?", r"gicl[eé]e", r"illustrations", r"stills", r"lobby cards?")
GIFTS = W(r"car club", r"club", r"jackets?", r"clocks?", r"key (case|ring|fob|chain|pouch)", r"keyring", r"medals?", r"belt buckles?",
          r"buckle", r"glass(es)?", r"tumbler", r"mugs?", r"cups?", r"trophy", r"trophies", r"award", r"lighter", r"ashtray",
          r"wallet", r"bags?", r"luggage", r"suitcase", r"pens?", r"cufflinks?", r"tie (pin|clip|bar)", r"necktie", r"scarf",
          r"pins?", r"patch(es)?", r"jewelry", r"brooch", r"notepad", r"stationery", r"desk", r"paperweight", r"rally", r"parade",
          r"tour", r"anniversary", r"commemorative", r"souvenir", r"table", r"chair", r"furniture", r"gloves?", r"goggles",
          r"helmet", r"duster", r"hat", r"cap\b", r"shirt", r"blanket", r"picnic", r"hamper", r"flask", r"cocktail",
          r"stools?", r"telephone", r"surfboard", r"flags?", r"cigarette case", r"tie", r"pillow", r"mirror", r"paper ?weight",
          r"passes", r"cards", r"plates", r"tab\b", r"scooter", r"parking meter", r"memorabilia")


def automobilia_place(t, shop):
    """(key, rule) for one item now in Parts & Automobilia."""
    # 1. Things that were never automobilia.
    to = indian_home(t)
    if to:
        return to, "indian: not a motorcycle"
    for rx, key, why in MISFILE:
        if rx.search(t):
            if key is None:  # lamps: a railroad lamp to Rail, a house lamp to Lighting
                if re.search(r"railroad|dining car|lantern", t, re.I) and not re.search(r"\bcar (light|lamp)|model t|auto", t, re.I):
                    return "TRANSPORTATION_RAILROADIANA", f"out: {why}"
                if re.search(r"banquet|astral|table lamp|accent", t, re.I):
                    return "LIGHTING_TABLE_DESK_LAMPS", f"out: {why}"
                continue
            if key == "SPORTS_CYCLING" and shop != "Cycle Limited" and not re.search(r"e-?bike|bicycle|tubeless|clincher|tubular", t, re.I):
                continue
            return key, f"out: {why}"
    for rx, key in STRAYS:
        if rx.search(t):
            return key, "out: stray word match"
    if shop == "Smiles From The Past" and not re.search(r"sign|plate|brochure", t, re.I):
        return toy_place(t) or "GAMES_TOYS", "toy (toy shop)"
    toy = toy_place(t)
    if toy:
        return toy, "toy"
    if WATCH.search(t) and not re.search(r"advertisement|page image|\bad\b|clock", t, re.I):
        if MARQUE.search(t):
            return "AUTOMOBILIA_GIFTS", "marque watch"
        return ("WATCHES_POCKET" if re.search(r"pocket|stop ?watch", t, re.I) else "WATCHES"), "out: a watch"
    if WATCH_AD.search(t) and re.search(r"advertisement|\bad\b|advert|page image|magazine|pamphlet|book page|brochure|catalog", t, re.I) and (not re.search(r"porsche|ferrari|bmw|car\b", t, re.I) or re.search(r"chronograph|watch|by iwc", t, re.I)):
        return "WATCHES", "out: watch advertisement"
    if shop == "AD Patina" and re.search(r"advertisement|\bad proof|\bad\b", t, re.I) and not MOTOR_AD.search(t):
        if AIRLINE_AD.search(t):
            return "TRANSPORTATION_AVIATION_AIRLINES", "out: airline advertisement"
        return "BOOKS_PAPER_EPHEMERA", "out: advertisement, not motoring"
    if DRIVERS.search(t) and not (ART_WORDS.search(t) or MASCOTS.search(t) or LITERATURE.search(t)):
        return "AUTOMOTIVE_MOTORSPORT", "out: driver's gear or race-car part"
    if re.search(r"table lamp|accent table lamp|aladdin", t, re.I):
        return "LIGHTING_TABLE_DESK_LAMPS", "out: house lamp"
    if (WHOLE_TRUCK.search(t) or VEHICLE.search(t.strip())) and not MODELS.search(t) and not re.search(r"model|hub ?cap|wheel|emblem|badge|manual|brochure", t, re.I):
        return "CARS", "out: a whole vehicle"
    if RACE.search(t) and not re.search(r"display case", t, re.I) and not re.search(r"\bbook\b", t, re.I):
        return "AUTOMOTIVE_MOTORSPORT", "out: race gear or race-car part"
    if GAS.search(t) and not NOT_GAS.search(t) and not PLATES.search(t) and not LITERATURE.search(t) and not re.search(r"advertisement", t, re.I):
        return ("PETROLIANA_PUMPS_GLOBES" if PUMP_GLOBE.search(t) else "PETROLIANA"), "out: gas and oil"
    if re.search(r"magazine (page )?image|page image|magazine page", t, re.I):
        if MARQUE.search(t) or re.search(r"\b(car|auto|motor|racing|rally|grand prix)\b", t, re.I):
            return "AUTOMOBILIA_DEALER", "magazine page (print ads and pages)"
        return "BOOKS_PAPER_EPHEMERA", "out: magazine page, not motoring"
    if re.search(r"in-flight", t, re.I):
        return "TRANSPORTATION_AVIATION_AIRLINES", "out: airline"
    if re.search(r"boy scout", t, re.I):
        return "CURIOSITIES", "out: not motoring"
    # 2. Types that win over a parts word ("plate topper", "brochure about headlights", "Ford hood ornament").
    if PLATES.search(t) or shop in ("License Plate Collecting", "Rustic Plates"):
        return "AUTOMOBILIA_PLATES", "plates"
    if MODELS.search(t):
        return "AUTOMOBILIA_MODELS", "promo or styling model"
    if re.search(r"key (case|ring|fob|chain|pouch)|keyring", t, re.I):
        return "AUTOMOBILIA_GIFTS", "club, clock or gift"
    if LITERATURE.search(t) and not re.search(r"\bfeatured in this book|holder|display", t, re.I):
        return "AUTOMOBILIA_LITERATURE", "literature"
    if MASCOTS.search(t) and not re.search(r"\b(sign|thermometer|advertis\w*|painting|gouache|print|poster)\b", t, re.I):
        return "AUTOMOBILIA_MASCOTS", "mascot"
    if re.search(r"featured in this book", t, re.I):
        return "AUTOMOBILIA_LITERATURE", "literature"
    if ADS.search(t):
        return "AUTOMOBILIA_DEALER", "dealer or advertising"
    if BADGES.search(t):
        return "AUTOMOBILIA_BADGES", "badge"
    # 3. Parts.
    for kind, rx in PARTS:
        if rx.search(t) and not re.search(r"\btables?\b|sculpture|painting|photo|print|desk lamp|\bclock\b", t, re.I):
            if kind == "LIGHTING" and not re.search(r"car|auto|motor|model t|veteran|vehicle|head|tail|side|spot|fog|cowl|lucas|carriage|buggy|ford|brass|driving|jalopy|cycle|bike", t, re.I):
                continue
            if kind == "INTERIOR" and re.search(r"\bclock\b", t, re.I) and not re.search(r"dash|car clock|instrument", t, re.I):
                continue
            if kind == "BODY" and not re.search(r"\b(bonnet|automobile|daimler|bb|oem|original|nos|factory|car|auto|ferrari|porsche|ford|chevrolet|chevy|alfa|jaguar|mg|bentley|rolls|mercedes|bmw|vw|volkswagen|fiat|lancia|maserati|lamborghini|aston|austin|morris|triumph|buick|cadillac|packard|studebaker|hudson|nash|plymouth|dodge|pontiac|oldsmobile|lincoln|mercury|model [at])\b", t, re.I):
                continue
            if MOTO_CONTEXT.search(t):
                return f"MOTORCYCLES_PARTS_{kind}", f"motorcycle part: {kind.lower()}"
            return PART_SUB[kind], f"car part: {kind.lower()}"
    # 4. The rest of automobilia.
    if ART.search(t):
        return "AUTOMOBILIA_ART", "photo or art"
    if GIFTS.search(t):
        return "AUTOMOBILIA_GIFTS", "club, clock or gift"
    return AUTOMOBILIA, "no rule: stays in Automobilia"


# Parts already sitting in Motorcycles or the Motoring parent: only unmistakable part words.
STRICT_PART = [("ENGINE", W(r"cylinder( head)?", r"carburett?or", r"crank ?case", r"magneto")),
               ("INTERIOR", W(r"speedometer", r"key switch")),
               ("WHEELS", W(r"wheel drum", r"clincher wheel", r"hub ?caps")),
               ("LIGHTING", W(r"automobile lamp", r"head ?lamp", r"head ?light(?!s and)"))]


def strict_part(t):
    if toy_place(t) or re.search(r"mascot|book|display|tin\b|sign|badge|plaque|hideaway|(single|twin|four)[- ]cylinder", t, re.I):
        return None
    for kind, rx in STRICT_PART:
        if rx.search(t):
            if MOTO_CONTEXT.search(t) or re.search(r"mv agusta|norton|lambretta|harley", t, re.I):
                return f"MOTORCYCLES_PARTS_{kind}", f"motorcycle part: {kind.lower()}"
            return PART_SUB[kind], f"car part: {kind.lower()}"
    return None


def motorcycles_place(t):
    to = indian_home(t)
    if to:
        return to, "indian: not a motorcycle"
    if re.search(r"indian chief (head )?(car|automobile)? ?(radiator cap )?mascot|indian chief head car mascot", t, re.I) or \
       (re.search(r"indian", t, re.I) and re.search(r"car mascot|hood ornament|radiator cap", t, re.I)):
        return "AUTOMOBILIA_MASCOTS", "indian: a car mascot (Pontiac), not a motorcycle"
    return None


def slugify(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower().replace("&", "and")).strip("-")
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--report", default="docs/split-parts-automobilia")
    a = ap.parse_args()
    rep = Path(a.report)
    rep.mkdir(parents=True, exist_ok=True)

    conn = psycopg.connect(os.environ["DATABASE_URL"].split("?")[0], autocommit=True)
    cur = conn.cursor()
    cats = {r[0]: {"slug": r[1], "label": r[2], "parent": r[3]} for r in cur.execute('SELECT key, slug, label, "parentKey" FROM "Category"')}
    assert AUTOMOBILIA in cats and "CARS" in cats and "MOTORCYCLES" in cats

    finds = cur.execute('SELECT id, category, title, COALESCE("sourceName", "sourceSite"::text) FROM "Find" WHERE status <> \'REJECTED\' AND category = ANY(%s)',
                        (MOTORING,)).fetchall()
    queued = cur.execute('SELECT id, category, title, COALESCE("sourceName", source::text) FROM "QueueItem" WHERE status = \'QUEUED\' AND category = ANY(%s)',
                         (MOTORING,)).fetchall()

    def place(old, title, shop):
        if old == AUTOMOBILIA:
            return automobilia_place(title, shop)
        if re.search(r"\bmodel\b", title, re.I) and re.search(r"schooner|yacht|sailboat|ship\b|boat\b", title, re.I) and not re.search(r"\bkit\b|toy", title, re.I) and old != "NAUTICAL":
            return "NAUTICAL", "ship model"
        toy = toy_place(title, old)
        if toy:
            return toy, "toy"
        if old == "MOTORCYCLES":
            r = motorcycles_place(title)
            if r:
                return r
        if old in ("MOTORCYCLES", "AUTOMOTIVE"):
            r = strict_part(title)
            if r:
                return r
        return old, "same"

    placed = {("F", i): (old, *place(old, t, s), t, s) for i, old, t, s in finds}
    placed |= {("Q", i): (old, *place(old, t, s), t, s) for i, old, t, s in queued}

    # Motorcycle part subs exist only where one kind has MIN; the optional subs of the doc need MIN too.
    tree = dict(NODE)
    for kind, label in MOTO_SUB_LABEL.items():
        k = f"MOTORCYCLES_PARTS_{kind}"
        tree[k] = (label, "MOTORCYCLES_PARTS", f"motorcycle-parts-{slugify(label)}", "")
    while True:
        counts = collections.Counter(v[1] for v in placed.values())
        small = [k for k in tree if (k in SUBS_OPTIONAL or k.startswith("MOTORCYCLES_PARTS_")) and k not in cats and counts[k] < MIN]
        if not small:
            break
        for k in small:
            up = tree[k][1]
            for key, v in placed.items():
                if v[1] == k:
                    placed[key] = (v[0], up, v[2] + f" (folded: {tree[k][0]} had {counts[k]})", v[3], v[4])
            del tree[k]
    # A parts parent with nothing in it or under it still stays: it is where new parts land.
    for k, (label, parent, slug, _) in tree.items():
        assert parent in cats or parent in tree, (k, parent)
        other = [c for c, v in cats.items() if v["slug"] == slug and c != k]
        assert not other, f"slug {slug} taken by {other}"
    assert len({v[2] for v in tree.values()}) == len(tree), "duplicate slug"

    moves = {key: v for key, v in placed.items() if v[0] != v[1]}
    missing = {v[1] for v in moves.values()} - set(cats) - set(tree)
    assert not missing, f"unknown destination keys: {missing}"

    # ---- Report ------------------------------------------------------------------
    by_dest = collections.defaultdict(list)
    for (kind, i), (old, new, why, t, s) in placed.items():
        if old == AUTOMOBILIA or old != new:
            by_dest[new].append((kind, old, why, s, t))
    lines = []
    for dest in sorted(by_dest, key=lambda d: -len(by_dest[d])):
        items = by_dest[dest]
        nf = sum(1 for x in items if x[0] == "F")
        lines.append(f"\n== {dest} ({tree.get(dest, (cats.get(dest, {}).get('label', '?'),))[0]}): {nf} finds, {len(items) - nf} queued")
        for kind, old, why, s, t in sorted(items, key=lambda x: (x[1], x[3], x[4])):
            lines.append(f"  {kind} {old:<28} {why:<40} {s[:24]:<24} | {t[:120]}")
    (rep / "placements.txt").write_text("\n".join(lines) + "\n")
    # Every move, finds and queued items, for review or undo (queued items have no FindMove row).
    (rep / "moves.tsv").write_text("kind\tid\tfrom\tto\trule\ttitle\n" + "".join(
        f"{'find' if kind == 'F' else 'queue'}\t{i}\t{old}\t{new}\t{why}\t{t}\n" for (kind, i), (old, new, why, t, _) in sorted(moves.items())))
    toys = collections.Counter((v[0], v[1]) for v in placed.values() if v[2] == "toy" and v[0] != v[1])
    summary = {
        "batch": BATCH,
        "finds_considered": len(finds), "queued_considered": len(queued),
        "moves": len(moves),
        "per_destination": {d: {"finds": sum(1 for x in v if x[0] == "F"), "queued": sum(1 for x in v if x[0] == "Q")} for d, v in sorted(by_dest.items())},
        "toys_by_source_category": {f"{o} -> {n}": c for (o, n), c in sorted(toys.items())},
        "categories": {k: v[0] for k, v in tree.items()},
    }
    (rep / "summary.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False))
    print(json.dumps({k: summary[k] for k in ("finds_considered", "queued_considered", "moves", "per_destination", "toys_by_source_category")}, indent=1))
    print(f"reports in {rep}")
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return

    # ---- Apply, one transaction ------------------------------------------------------
    order = sorted(tree, key=lambda k: (tree[k][1] in tree, k))  # parents before children
    with conn.transaction():
        for k in order:
            label, parent, slug, blurb = tree[k]
            if k in cats:
                cur.execute('UPDATE "Category" SET label = %s, slug = %s, blurb = %s, "childAxis" = %s WHERE key = %s',
                            (label, slug, blurb, "type", k))
            else:
                cur.execute('INSERT INTO "Category" (key, slug, label, "parentKey", "sortOrder", blurb, "childAxis", "createdByName") VALUES (%s, %s, %s, %s, 0, %s, %s, %s)',
                            (k, slug, label, parent, blurb, "type" if k in ("CARS_PARTS", "MOTORCYCLES_PARTS") else None, "split-parts-automobilia.py"))
        ancestors = {}
        def up(k):
            if k not in ancestors:
                p = tree[k][1] if k in tree else cats.get(k, {}).get("parent")
                ancestors[k] = ([p] + up(p)) if p else []
            return ancestors[k]
        for (kind, i), (old, new, why, _, _) in moves.items():
            if kind == "F":
                cur.execute('UPDATE "Find" SET category = %s, subcategories = %s WHERE id = %s', (new, [], i))
                cur.execute('INSERT INTO "FindMove" (id, "findId", "fromKey", "toKey", "alsoIn", rule, batch) VALUES (gen_random_uuid()::text, %s, %s, %s, %s, %s, %s)',
                            (i, old, new, [], why, BATCH))
                cur.execute('DELETE FROM "FindCategory" WHERE "findId" = %s AND "categoryKey" = ANY(%s)', (i, [new] + up(new)))
            else:
                cur.execute('UPDATE "QueueItem" SET category = %s, subcategories = %s WHERE id = %s', (new, [], i))
        old_slug = cats[AUTOMOBILIA]["slug"]
        if old_slug != tree[AUTOMOBILIA][2]:
            cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO UPDATE SET "toKey" = EXCLUDED."toKey", batch = EXCLUDED.batch',
                        (old_slug, AUTOMOBILIA, AUTOMOBILIA, BATCH))
        cur.execute('UPDATE "CategoryRedirect" SET "toKey" = %s, batch = %s WHERE "fromSlug" = %s', ("CARS_PARTS", BATCH, "parts"))
        cur.execute('DELETE FROM "CategoryRedirect" r USING "Category" c WHERE r."fromSlug" = c.slug')
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', %s, %s, \'split-parts-automobilia.py\')',
                    (AUTOMOBILIA, json.dumps(summary, ensure_ascii=False)))
    print("applied")


if __name__ == "__main__":
    main()
