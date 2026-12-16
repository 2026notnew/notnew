#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
The family > genus > species category tree of 2026-12-16 (docs/categories.md).

Every find and every queued item is placed by fixed word rules on its title and
its current category; nothing here asks a model. A node below a family exists
only if it is one of the old categories kept on purpose (KEEP) or at least 15
finds sit in it or under it, counting second-category links. Everything else
folds into the nearest node above.

Dry run by default: prints counts and writes reports. --apply writes the whole
change in one transaction: categories, finds, second categories (FindCategory),
queued items, a FindMove row per moved find, a CategoryRedirect row per retired
or re-slugged category, and modern bikes (model years 2016-2026) set REJECTED.

Usage (from the app folder, with DATABASE_URL in .env.local or .env):
  uv run --script scripts/category-tree.py [--apply] [--report DIR]
"""
import argparse, collections, json, os, re, sys
from pathlib import Path

import psycopg

BATCH = "category-tree-2026-12-16"
MIN = 15
SEP = " › "

def W(*words):
    return re.compile(r"(?<![a-z0-9])(" + "|".join(words) + r")(?![a-z0-9])", re.I)
# --- Word rules --------------------------------------------------------------------
BIKE = W(r"road bike", r"gravel bike", r"mountain bike", r"e-bike", r"triathlon bike", r"bicycle", r"frameset", r"wheelset",
         r"cinelli", r"colnago", r"de rosa", r"masi", r"campagnolo", r"eddy merckx", r"lemond", r"bianchi", r"pinarello", r"cervelo", r"cervélo", r"trek (?!#)(checkpoint|domane|emonda|madone|fuel|supercaliber|checkmate)", r"cannondale")
JERSEY = W(r"jersey", r"cycling jersey")
RACE_HELMET = W(r"indycar", r"indianapolis", r"f1", r"can-am", r"sprint car", r"race-used", r"race-worn", r"bell star")
CAR_MAKERS = ["porsche", "chevrolet", "ford", "cadillac", "bmw", "alfa romeo", "citroen", "citroën", "jaguar", "lotus", "volkswagen", "mercedes-benz", "mercedes", "bentley", "mg", "buick", "oldsmobile", "cord", "adler", "ralt", "march", "corvette", "mustang", "ferrari", "lamborghini", "jeep", "land rover", "austin", "triumph", "datsun", "toyota", "fiat", "lancia", "volvo", "saab", "rolls-royce", "pontiac", "dodge", "plymouth"]
CAR = re.compile(r"^(19|20)\d\d(-\d\d)?\s+(" + "|".join(map(re.escape, CAR_MAKERS)) + r")\b", re.I)
MOTO = W(r"harley-davidson", r"harley", r"indian \d+", r"vespa", r"lambretta", r"scooter", r"honda cb\d+", r"triumph bonneville", r"bsa", r"norton commando", r"ducati", r"motorcycle", r"panhead", r"knucklehead", r"chopper")
PETRO = W(r"gas pump", r"pump globe", r"oil can", r"gasoline", r"petrol", r"texaco", r"mobil\w*", r"gulf", r"sunoco", r"conoco", r"pennzoil", r"phillips 66", r"exxon", r"esso", r"atlantic oil", r"shell (motor|station|petroleum|petrol|oil)")
SIGN = W(r"porcelain sign", r"enamel sign", r"tin sign", r"neon sign", r"sign", r"shop display", r"advertising display", r"display case", r"pub mirror", r"advertising")
AIRLINE = W(r"pan am", r"air france", r"united( air lines| airlines)?", r"twa", r"boac", r"klm", r"lufthansa", r"sabena", r"alitalia", r"swissair", r"qantas", r"braniff", r"american airlines", r"eastern air lines", r"airline")
RAIL = W(r"railway", r"railroad", r"locomotive", r"lner", r"lms", r"southern railway", r"sncf", r"canadian pacific", r"cpr")
SHIP = W(r"ocean liner", r"cunard", r"white star", r"ship'?s", r"nautical", r"maritime", r"compass", r"sextant", r"porthole", r"ship", r"yacht", r"liner", r"hms", r"empress of", r"french line", r"normandie")
SPACE = W(r"nasa", r"apollo", r"gemini", r"mercury", r"space shuttle", r"astronaut", r"sputnik", r"soviet space")
CYCLE_POSTER = W(r"cycles", r"bicycle", r"cycle", r"velo", r"vélo")
CAR_POSTER = W(r"porsche", r"ferrari", r"citroen", r"citroën", r"renault", r"peugeot", r"automobile", r"grand prix", r"le mans", r"motor show", r"cars?", r"michelin", r"pneu")

MILITARY_ERA = [
  ("WWII", W(r"ww2", r"wwii", r"ww ii", r"world war ii", r"second world war", r"194[0-5]", r"1939", r"usaaf", r"battle of britain", r"ka-bar", r"fairbairn-sykes", r"pattern 37", r"p37", r"mk ?ii helmet", r"m1 helmet", r"m42")),
  ("WWI", W(r"ww1", r"wwi", r"ww i", r"world war i", r"first world war", r"great war", r"191[4-8]", r"cef", r"pickelhaube", r"brodie", r"adrian", r"m16 helmet", r"doughboy", r"rfc", r"royal flying corps", r"trench art")),
  ("Pre-1900 Arms & Armour", W(r"napoleonic", r"morion", r"cabasset", r"16th c", r"17th c", r"18th c", r"percussion", r"flintlock", r"musket", r"tanegashima", r"yoroi", r"samurai", r"katana", r"wakizashi", r"tsuba", r"victorian", r"edwardian", r"south africa medal", r"boer", r"crimea")),
  ("Cold War & Later", W(r"korean war", r"vietnam", r"cold war", r"post-war", r"postwar", r"pattern 51", r"51 pattern", r"1946", r"195\d", r"196\d", r"m53", r"post-ww2")),
]
POLICE = W(r"rcmp", r"mounted police", r"nwmp", r"police", r"constabulary")
MIL_TYPE = [
  ("Helmets", W(r"helmet", r"pickelhaube", r"brodie", r"morion", r"cabasset", r"sun helmet")),
  ("Flying Gear", W(r"flying", r"flight", r"goggles", r"aviator", r"mae west", r"bomber jacket", r"b-6", r"brevet", r"gauntlets", r"b-2 bomber cap")),
  ("Edged Weapons & Arms", W(r"bayonet", r"dagger", r"knife", r"sword", r"bolo", r"pistol", r"musket", r"armou?r", r"yoroi", r"butcher blade", r"ka-bar")),
  ("Medals & Insignia", W(r"medal", r"badge", r"insignia", r"shoulder title", r"collar", r"chevron", r"wing", r"star miniature", r"plaque", r"buttons?", r"discs", r"id tag", r"brevet", r"grouping")),
  ("Uniforms & Headwear", W(r"tunic", r"uniform", r"jacket", r"smock", r"coat", r"trousers", r"breeches", r"beret", r"cap", r"hat", r"bicorn", r"jerkin", r"overalls", r"boots", r"suit", r"epaulettes", r"mitts", r"cape", r"jinbaori")),
  ("Paper & Ephemera", W(r"publication", r"bulletin", r"newsletter", r"booklet", r"history", r"roll of honor", r"folder", r"the ranger")),
  ("Field Gear", W(r".*")),
]

MARVEL_TITLES = {
 "X-Men": W(r"x-men", r"uncanny x-men", r"king-size x-men"),
 "Fantastic Four": W(r"fantastic four"),
 "Amazing Spider-Man": W(r"amazing spider-man", r"spider-man", r"web of spider-man"),
 "Tales of Suspense": W(r"tales of suspense"),
 "Tales to Astonish": W(r"tales to astonish"),
 "Strange Tales": W(r"strange tales"),
 "Avengers": W(r"avengers"),
}
MARVEL = W(r"marvel", r"timely", r"atlas", r"x-men", r"fantastic four", r"spider-man", r"tales of suspense", r"tales to astonish", r"strange tales",
           r"avengers", r"thor", r"captain america", r"daredevil", r"incredible hulk", r"iron man", r"iron fist", r"silver surfer", r"conan the barbarian",
           r"doctor strange", r"sub-mariner", r"human torch", r"all winners", r"invaders", r"eternals", r"werewolf by night", r"dracula lives",
           r"nick fury", r"night nurse", r"monster of frankenstein", r"black panther", r"moon knight", r"wolverine", r"journey into mystery",
           r"adventure into fear", r"chilling adventures in sorcery", r"two-gun kid", r"sgt\. fury", r"blonde phantom", r"star trek")
DC = W(r"dc", r"action comics", r"detective comics", r"batman", r"superman", r"superboy", r"wonder woman", r"all-american", r"all american men of war",
       r"mystery in space", r"teen titans", r"new teen titans", r"house of secrets", r"sugar and spike", r"strange adventures", r"kamandi", r"metal men",
       r"star spangled war stories", r"the joker", r"the shadow", r"rip hunter", r"tomahawk", r"witching hour", r"eighty page giant", r"plastic man",
       r"adventures of bob hope", r"dark mansion", r"hawk and the dove", r"lois lane")
DELL = W(r"dell", r"four color", r"uncle scrooge", r"gold key", r"harvey", r"underdog", r"scooby doo")
HORROR_EC = W(r"ec", r"vault of horror", r"haunt of fear", r"tales from the crypt", r"creepy", r"eerie", r"warren", r"heavy metal")

FURN = [
 ("Seating", "Lounge Chairs", W(r"lounge chair", r"armchairs?", r"easy chair", r"club chair", r"swivel chair", r"rocking chair", r"lounger", r"egg chair", r"swan chair", r"mushroom chair", r"chauffeuse", r"wingback", r"bergère", r"bergere", r"fauteuil", r"tub chairs?")),
 ("Seating", "Sofas & Daybeds", W(r"sofas?", r"settee", r"daybed", r"couch", r"loveseat", r"chaise", r"modular", r"lounge suite", r"canap[ée]")),
 ("Seating", "Dining Chairs", W(r"dining chairs?", r"side chairs?", r"chairs, set", r"set of (four|four|six|4|6|8) chairs", r"(four|six|pair of|two) .*chairs", r"chairs")),
 ("Seating", "Stools & Benches", W(r"stools?", r"bench", r"ottoman", r"pouf", r"footstool")),
 ("Seating", None, W(r"chair", r"seat", r"throne")),
 ("Tables", "Coffee Tables", W(r"coffee table", r"cocktail table", r"low table", r"low square table")),
 ("Tables", "Dining Tables", W(r"dining table", r"refectory", r"extending table", r"kitchen table")),
 ("Tables", "Side Tables", W(r"side table", r"end table", r"nesting tables", r"plant table", r"tilt-top", r"wine table", r"occasional table", r"gueridon", r"sewing table", r"butler's tray", r"trolley", r"bar cart", r"console")),
 ("Tables", None, W(r"table")),
 ("Desks & Bureaus", None, W(r"desk", r"bureau", r"secretary", r"secretaire", r"davenport", r"writing")),
 ("Storage", "Sideboards & Credenzas", W(r"sideboard", r"credenza", r"buffet", r"enfilade", r"dresser")),
 ("Storage", "Cabinets", W(r"cabinet", r"vitrine", r"armoire", r"wardrobe", r"cupboard", r"tallboy", r"highboy", r"commode")),
 ("Storage", "Chests & Drawers", W(r"chest", r"drawers", r"trunk", r"coffer", r"blanket box")),
 ("Storage", "Shelving & Wall Units", W(r"bookcase", r"shelf", r"shelves", r"shelving", r"wall unit", r"wall system", r"room divider", r"storage unit", r"etag[eè]re")),
 ("Storage", None, W(r"storage", r"case")),
 ("Beds", None, W(r"bed", r"cradle", r"crib")),
]

CERAMIC_TRAD = [
 ("Japanese Ceramics", W(r"raku", r"teabowl", r"tea bowl", r"matcha", r"kutani", r"imari", r"satsuma", r"seto", r"bizen", r"hagi", r"shino", r"oribe", r"edo era", r"edo period", r"meiji", r"japanese", r"tenmoku")),
 ("Chinese Ceramics", W(r"ming", r"qing", r"song dynasty", r"song", r"yuan", r"tang", r"kangxi", r"qianlong", r"famille rose", r"famille verte", r"celadon", r"chinese", r"jun ware", r"cizhou", r"ding")),
 ("British Porcelain & Pottery", W(r"worcester", r"derby", r"bow", r"chelsea", r"royal doulton", r"doulton", r"staffordshire", r"wedgwood", r"spode", r"minton", r"moorcroft", r"clarice cliff", r"belleek", r"coalport", r"mason's", r"troika", r"poole")),
 ("Scandinavian Ceramics", W(r"arabia", r"gustavsberg", r"rörstrand", r"rorstrand", r"bing & grøndahl", r"royal copenhagen", r"figgjo", r"saxbo", r"arne bang", r"kähler", r"palshus", r"upsala-ekeby", r"stig lindberg", r"lisa larson", r"porsgrund", r"liisa hallamaa", r"moomin", r"salto")),
 ("European Porcelain", W(r"meissen", r"sèvres", r"sevres", r"limoges", r"nymphenburg", r"rosenthal", r"royal dux", r"herend", r"capodimonte", r"paris porcelain", r"samson", r"hutschenreuther", r"bisque", r"majolica", r"faience", r"saint-amand", r"villeroy")),
 ("Studio Pottery", W(r"stoneware", r"studio pottery", r"studio", r"glazed", r"earthenware")),
]
GLASS = W(r"glass", r"murano", r"venini", r"orrefors", r"kosta", r"iittala", r"lalique", r"daum", r"gallé", r"galle", r"crystal", r"bohemian", r"holmegaard", r"riihimäki", r"nuutajärvi", r"loetz", r"d'argental")
LIGHT = [
 ("Floor Lamps", W(r"floor lamp", r"standard lamp", r"arc lamp")),
 ("Ceiling & Chandeliers", W(r"chandelier", r"pendant", r"ceiling", r"hanging lamp", r"lantern")),
 ("Wall Lights", W(r"sconce", r"wall light", r"wall lamp", r"applique")),
 ("Table & Desk Lamps", W(r".*")),
]
CLOCK = W(r"clock", r"barometer", r"chronometer", r"regulator", r"timepiece")
SCI = W(r"microscope", r"telescope", r"theodolite", r"sextant", r"barometer", r"galvanometer", r"slide rule", r"calculator", r"calculating", r"surveying", r"globe", r"orrery", r"planetarium", r"specimen", r"anatomical", r"medical", r"surgical", r"apothecary", r"phrenology", r"drafting instrument", r"spectroscope", r"scientific", r"compass", r"scale", r"balance", r"oscilloscope", r"radio", r"telephone", r"phone")
TYPEW = W(r"typewriter", r"olivetti", r"hermes", r"smith-corona", r"underwood", r"royal quiet")
PEN = W(r"pen", r"fountain pen", r"rollerball", r"ballpoint", r"pencil", r"parker", r"montblanc", r"pelikan", r"sheaffer", r"waterman", r"inkwell")
JEW = [("Rings", W(r"ring", r"rings", r"signet")), ("Brooches & Pins", W(r"brooch", r"pin", r"pins")), ("Necklaces & Pendants", W(r"necklace", r"pendant", r"locket", r"chain")),
       ("Bracelets & Bangles", W(r"bracelet", r"bangle", r"cuff")), ("Earrings", W(r"earrings?")), ("Cufflinks", W(r"cufflinks?"))]
CLOTH = [
 ("Kimono & Asian Dress", W(r"kimono", r"haori", r"juban", r"obi", r"tomesode", r"komon", r"furisode", r"tsumugi", r"yukata", r"cheongsam")),
 ("Workwear & Denim", W(r"denim", r"levi'?s", r"lee", r"wrangler", r"trucker", r"chore", r"coverall", r"overalls", r"workwear", r"jeans", r"carhartt")),
 ("Sports & Team Apparel", W(r"starter jacket", r"varsity", r"jersey", r"dodgers", r"red sox", r"rockies", r"pistons", r"rangers", r"team", r"nfl", r"nba", r"nhl", r"mlb")),
 ("Bags & Accessories", W(r"bag", r"handbag", r"clutch", r"briefcase", r"minaudière", r"wallet", r"purse", r"scarf", r"belt", r"tie", r"luggage", r"trunk")),
 ("Footwear", W(r"boots", r"shoes", r"sneakers", r"loafers")),
 ("Outerwear", W(r"jacket", r"coat", r"parka", r"bomber", r"trench", r"cape")),
 ("Dresses & Womenswear", W(r"dress", r"gown", r"maxi", r"skirt", r"blouse")),
 ("Tops & Knitwear", W(r"t-shirt", r"tee", r"shirt", r"sweater", r"cardigan", r"crewneck", r"sweatshirt", r"hoodie", r"top")),
]
TOYS = [
 ("Arcade & Pinball", W(r"pinball", r"arcade", r"slot machine", r"jukebox", r"mills novelty", r"gumball", r"trade stimulator")),
 ("Video Games", W(r"nintendo", r"gamecube", r"playstation", r"sega", r"atari", r"game boy", r"xbox", r"snes", r"n64", r"famicom", r"complete in box", r"sealed game", r"\(gc\)", r"neo geo")),
 ("Action Figures", W(r"kenner", r"mego", r"hasbro", r"g\.i\. joe", r"action figure", r"star wars", r"he-man", r"masters of the universe", r"transformers", r"figure", r"boglins", r"bravestarr", r"statue")),
 ("Building Sets", W(r"lego", r"meccano", r"erector")),
 ("Diecast & Model Vehicles", W(r"dinky", r"corgi", r"matchbox", r"hot wheels", r"diecast", r"die-cast", r"schuco", r"tin car", r"pedal car", r"model car", r"märklin", r"marklin", r"hornby", r"lionel", r"train set", r"o gauge", r"ho gauge", r"shinsei", r"tonka")),
 ("Tin & Mechanical Toys", W(r"tin", r"clockwork", r"wind-up", r"robot", r"battery")),
 ("Dolls & Bears", W(r"doll", r"teddy", r"steiff", r"bear", r"puppet")),
 ("Board Games & Puzzles", W(r"board game", r"puzzle", r"chess", r"game")),
]
NATHIST = [("Taxidermy", W(r"taxidermy", r"mounted", r"stuffed", r"antlers?", r"skull", r"horns?", r"butterfl(y|ies)", r"entomology")),
           ("Fossils & Minerals", W(r"fossil", r"mineral", r"meteorite", r"crystal", r"geode", r"ammonite", r"trilobite", r"amber")),
           ("Shells & Eggs", W(r"shell", r"egg", r"ostrich"))]
COINS = [("Paper Money", W(r"banknote", r"note", r"bank of", r"banque", r"dollar bill", r"currency", r"\$\d+ ")), ("Tokens & Medals", W(r"token", r"medal", r"medallion", r"lower canada", r"bouquet sou", r"jeton")), ("Coins", W(r".*"))]


def cat_path(*parts):
    return SEP.join(p for p in parts if p)


def first(rules, t):
    for r in rules:
        if r[-1].search(t):
            return r
    return None


# --- Records: genre, then decade --------------------------------------------
# Gear and books that landed in Records & Audio go to their own families first.
REC_OUT = [
    # Campagnolo Super Record groupsets made the old records theme take these bikes.
    (("Sports", "Cycling", "Vintage Bicycles"), W(r"super record", r"nuovo record", r"\d{2}cm")),
    (("Musical Instruments", "Amps & Effects"), W(r"pedal", r"noise gate", r"chorus", r"compression sustainer", r"dynamic filter", r"wah(-wah)?", r"phase tone", r"fuzz",
                                                  r"tone bender", r"mu-tron", r"boss [a-z]{2}-\d+", r"vox ac-?\d+\w*", r"amp", r"amplifier", r"cabinet", r"uni-drive", r"ud-50", r"overdrive")),
    (("Musical Instruments", "Keyboards & Synths"), W(r"clavinova", r"synth(esizer)?", r"organ", r"piano", r"rhodes", r"wurlitzer", r"moog")),
    (("Musical Instruments", "Strings, Brass & Percussion"), W(r"vihuela", r"violin", r"mandolin", r"banjo", r"ukulele", r"microphone")),
    (("Guitars & Basses",), W(r"guitar", r"charvel", r"fg-\d+", r"stratocaster", r"telecaster", r"les paul")),
    (("Toys & Games", "Video Games"), W(r"nes cartridge", r"cartridge")),
    (("Comics",), W(r"spirou")),
    (("Books & Paper", "Rare Books"), W(r"hardback", r"slipcased", r"book of genesis")),
]
REC_GENRE = [
    ("Soundtracks", W(r"soundtrack", r"original cast", r"ost", r"godzilla")),
    ("Classical", W(r"classical", r"conducts", r"concertos?", r"symphony", r"telemann", r"ravel", r"julian bream", r"john cage", r"earle brown", r"bertoncini",
                    r"masterpieces of guitar", r"sonata", r"chamber", r"coronation of tsar")),
    ("Reggae & Ska", W(r"reggae", r"ska", r"rocksteady", r"dub", r"blue beat", r"studio one", r"bob marley", r"wailers", r"burning spear", r"steel pulse", r"heptones",
                       r"abyssinians", r"jacob miller", r"johnny osbourne", r"sammy dread", r"stranger cole", r"judge dread", r"buster'?s all stars", r"clive hunt",
                       r"2 tone", r"dance craze", r"trutones", r"wirl", r"jigsaw", r"radic", r"ian smith and the inner mind")),
    ("Soul, Funk & R&B", W(r"soul", r"funk", r"motown", r"stax", r"r&b", r"temptations", r"james brown", r"earth, wind & fire", r"chic", r"fatback", r"diana ross",
                           r"johnny bristol", r"chico debarge", r"ella washington", r"bobby bland", r"war - ", r"pamela nivens", r"sound stage 7", r"disco", r"boogie",
                           r"george benson", r"nina simone", r"kadenza", r"hughie issachar")),
    ("Jazz", W(r"jazz", r"bebop", r"blue note", r"prestige", r"riverside", r"impulse", r"miles davis", r"coltrane", r"charlie parker", r"sonny rollins", r"cannonball adderley",
               r"art pepper", r"art farmer", r"benny golson", r"dizzy reece", r"kenny wheeler", r"john surman", r"archie shepp", r"sun ra", r"randy weston", r"count basie",
               r"jimmy smith", r"donald byrd", r"tony williams", r"blossom dearie", r"slim gaillard", r"john hicks", r"ronnie ross", r"joe thomas", r"bob james",
               r"lee ritenour", r"don grusin", r"lounge lizards", r"carlos ni[nñ]o", r"groove merchant", r"denis levaillant", r"duo due")),
    ("Electronic & Dance", W(r"house", r"techno", r"electro", r"ron trent", r"warehouse records", r"adam f", r"faithless", r"thomas fehlmann", r"section 5", r"white label",
                             r"cabaret voltaire", r"throbbing gristle", r"vangelis", r"anselm spring", r"zeus b\. held", r"michael rother", r"brian eno", r"terry riley",
                             r"units", r"suicide")),
    ("World", W(r"highlife", r"afrobeat", r"soweto", r"e\. ?t\. mensah", r"ebenezer obey", r"i\.k\. dairo", r"hawaiian", r"decca ghana", r"decca nigeria", r"calypso")),
    ("Japanese Pop", W(r"senri oe", r"takao kisugi", r"yumi matsutoya", r"hiroaki igarashi", r"shinji tanimura", r"tokiko kato", r"junko yagami", r"motoharu sano",
                       r"kaguyahime", r"hako yamasaki", r"yasuo abe")),
    ("Folk, Country & Blues", W(r"folk", r"country", r"bluegrass", r"blues", r"dolly parton", r"old & in the way", r"dick gaughan", r"blind willie mctell",
                                r"professor longhair", r"tony joe white", r"john mayall", r"tracy chapman", r"joni mitchell", r"bob dylan", r"byrds", r"lily & maria")),
]
REC_NOT_MUSIC = W(r"douglas adams", r"hitch-?hiker", r"imperial navy band", r"gunka")
YEAR_RANGE = re.compile(r"(19|20)\d\d\s*[-–/]\s*(19|20)?\d\d")
YEAR = re.compile(r"(?<!\d)(19[0-9]\d|20[0-2]\d)(?!\d)")
SIXTIES_SINGLE = re.compile(r"\((19\d\d) single\)")


def decade(t):
    m = SIXTIES_SINGLE.search(t)
    if m:
        return f"{m.group(1)[:3]}0s"
    ys = YEAR.findall(YEAR_RANGE.sub(" ", t))
    return f"{ys[0][:3]}0s" if ys else None


def record_place(t):
    if REC_NOT_MUSIC.search(t):
        return "Records", [], "spoken word or military band"
    genre = next((g for g, rx in REC_GENRE if rx.search(t)), "Rock & Pop")
    return cat_path("Records", genre, decade(t)), [], "record genre + decade"


# --- Posters: genre, then (for Advertising) the advertiser's vertical --------
NOT_A_POSTER = [
    (("Art", "Drawings & Watercolours"), W(r"gouache", r"pastel illustration", r"concept painting")),
    (("Art", "Prints"), W(r"pochoir plate", r"colou?r plate", r"plates", r"maitres de l'affiche")),
    (("Advertising", "Signs"), W(r"light box sign", r"light-up signs?", r"shop banner", r"shop display", r"display poster", r"sign")),
    (("Advertising", "Tins & Packaging"), W(r"tins?", r"box", r"crate")),
    (("Advertising",), W(r"ashtrays?", r"shakers", r"cooler", r"coffee tower", r"piggy bank")),
    (("Records",), W(r"budokan", r"lp")),
]
MOTORSPORT = W(r"grand prix", r"grosser preis", r"gran premio", r"le mans", r"heures du mans", r"silverstone", r"n[uü]rburgring", r"mille miglia", r"interserie",
               r"indy", r"rally", r"brands hatch", r"6 hours", r"24 hours", r"concours", r"motor show", r"racing", r"race")
POSTER_GENRE = [
    ("Film", W(r"movie", r"film", r"one sheet", r"one-sheet", r"three-sheet", r"three sheet", r"lobby card", r"quad", r"cinema", r"affiche du film", r"half sheet",
               r"insert", r"starring", r"daybill", r"re-release", r"double-bill", r"poster art", r"bus stop poster", r"james bond", r"dr\.? no", r"for your eyes only",
               r"gold rush", r"chaplin", r"blade runner", r"12 angry men", r"zulu", r"chan is missing", r"fantasia", r"superman poster")),
    ("Music & Concert", W(r"concert", r"fillmore", r"avalon", r"family dog", r"gig", r"tour", r"one man show", r"rock")),
    ("Propaganda & Political", W(r"propaganda", r"war bonds?", r"bond poster", r"victory loan", r"liberty loan", r"peace loan", r"enlist", r"recruit(ing|ment)",
                                 r"ww ?i+", r"wartime", r"constructivist", r"rosta", r"ospaaal", r"election", r"anti-vietnam", r"civil war", r"falange",
                                 r"remember belgium", r"lenin", r"castro", r"liste 1", r"red wedge", r"not healthy for generals",
                                 r"protest", r"don'?t talk", r"combattante")),
    ("Sports", W(r"olympics?", r"olympic games", r"world cup", r"tour de france", r"bullfight(ing)?", r"toros", r"corrida", r"championship", r"nike", r"premiership",
                 r"costacos", r"boxing", r"tennis", r"golf", r"judo")),
    ("Arts & Exhibitions", W(r"exhibition", r"exposition", r"museum", r"mus[ée]e", r"moma", r"kunsthalle", r"gallery", r"retrospective", r"expo", r"world'?s fair",
                             r"century of progress", r"foire", r"fair", r"jaarbeurs", r"ausstellung", r"bauhaus", r"salon", r"arts m[ée]nagers", r"circus", r"cyrk",
                             r"theatre", r"theater", r"cabaret", r"puppet", r"acrobats", r"variety", r"festival", r"f[êe]te", r"sommerfest", r"signed poster",
                             r"matin[ée]e", r"trio", r"opera", r"teatr", r"threepenny", r"tartuffe", r"werkbund", r"kinetic", r"zoo", r"tivoli", r"palm reader", r"botanical poster")),
]
AD_VERTICAL = [
    ("Aviation", W(r"air france", r"pan am", r"pan american", r"united( air lines| airlines)?", r"twa", r"boac", r"klm", r"lufthansa", r"aeroflot", r"swissair",
                   r"sabena", r"air afrique", r"air atlas", r"air[- ]india", r"aviation meeting", r"panair", r"braniff", r"qantas", r"alitalia", r"by air", r"airport", r"airways",
                   r"airlines?", r"zeppelin", r"david klein", r"fly")),
    ("Automotive", W(r"automobiles?", r"auto", r"autopark", r"cars?", r"motors?", r"motos?", r"motorcycles?", r"isetta", r"bmw", r"renault", r"bugatti",
                     r"porsche", r"ferrari", r"citro[eë]n", r"peugeot", r"mercedes-benz", r"jaguar", r"austin", r"ariel", r"lada", r"zaporozhets", r"nissan",
                     r"rolls-royce", r"alpine", r"vespa", r"scooter", r"michelin", r"pneus?", r"tyres?", r"shock absorber", r"snubbers", r"air brake", r"carburet+or", r"motoring",
                     r"shell", r"castrol", r"bp", r"esso", r"mobil\w*", r"texaco", r"gulf", r"petrol", r"gasoline", r"ethyl", r"lady driver")),
    ("Travel & Places", W(r"travel", r"visit", r"tourism", r"resort", r"riviera", r"skiing", r"ski", r"winter (sports|vacations)", r"plages?", r"beach",
                          r"national park", r"hotel", r"cruise", r"steamship", r"lines?", r"go by ship", r"c[ôo]te d'azur", r"norway", r"land of the midnight sun",
                          r"saint-lazare", r"london'?s underground", r"railways?", r"railroad", r"amtrak", r"zephyr", r"lner", r"gwr", r"sncf",
                          r"plm", r"chemins de fer", r"london underground", r"london transport", r"canadian pacific", r"cunard", r"white star", r"transatlantique",
                          r"hamburg-amerika", r"orient express", r"intourist", r"enit", r"via", r"switzerland", r"schweiz", r"suisse", r"gstaad", r"davos", r"wengen",
                          r"arosa", r"sun valley", r"capri", r"taormina", r"sicily", r"malta", r"monte carlo", r"trouville", r"dieppe", r"milford sound", r"indochine",
                          r"florida", r"bermuda", r"hawaii", r"westminster", r"edinburgh", r"cotswold", r"country houses", r"pamplona", r"map", r"land sale", r"estate")),
    ("Food & Drink", W(r"beer", r"bi[eè]re", r"birra", r"brewery", r"stout", r"porter", r"ale", r"lager", r"guinness", r"carlsberg", r"labatt", r"amstel", r"whitbread",
                       r"ph[ée]nix", r"wine", r"vins?", r"champagne", r"cognac", r"liqueur", r"liquor", r"alcohol", r"anis", r"fap'anis", r"quina", r"campari", r"cordial",
                       r"ap[ée]ritif", r"hennessy", r"biscuits?", r"chocolat(e)?", r"cocoa", r"cacao", r"tea", r"coffee", r"kaffe", r"soda", r"coca-cola", r"orange",
                       r"pasta", r"vache qui rit", r"dubonnet", r"cointreau", r"kummel", r"confiserie", r"confectionery", r"candy", r"cadbury", r"menier", r"canapes", r"brooke bond", r"radino", r"olio")),
    ("Fashion & Beauty", W(r"soap", r"savon", r"perfume", r"parfum", r"fashion", r"stockings", r"silk", r"seidenstoffe", r"shoes", r"hats?", r"lux", r"parapluie")),
]


# --- Placement ----------------------------------------------------------------
def place(old, title, sub, theme):
    """(primary path or '=KEY' to stay put, [secondary paths], rule)."""
    t = title
    for rx, dest, why in [
        (r"record no\.|stanley|rabbet plane", cat_path("Tools & Workshop", "Hand Tools"), "misfile: Record tool maker"),
        (r"coin of record|proof florin", cat_path("Coins & Currency", "Coins"), "misfile: coin"),
        (r"1000 record covers", cat_path("Books & Paper", "Rare Books"), "misfile: book about records"),
        (r"diving helmet|heinke|snead", cat_path("Transportation", "Nautical & Ocean Liners"), "misfile: diving helmet"),
        (r"serviette ring|napkin ring", cat_path("Silver & Metalware"), "misfile: serviette ring"),
        (r"life ?ring|lifebuoy", cat_path("Transportation", "Nautical & Ocean Liners"), "misfile: life ring"),
        (r"oyster shell|clam shell|fossil shell|pleurotomaria", cat_path("Natural History", "Shells & Eggs"), "misfile: shell"),
        (r"aston martin", cat_path("Toys & Games", "Diecast & Model Vehicles"), "misfile: Corgi Aston Martin"),
        (r"united for victory", cat_path("Posters", "Propaganda & Political"), "misfile: not the airline"),
        # Found in the spot check after the first apply (and corrected in the DB by hand then).
        (r"^superman #\d+", cat_path("Comics", "DC"), "misfile: comic, not silver"),
        (r"^silver surfer #\d+|\(atlas, \d{4}\)|, atlas\)", cat_path("Comics", "Marvel"), "misfile: comic (Atlas = 1950s Marvel)"),
        (r"nintendo 3ds|sega cd|shin megami tensei|^lunar 2 eternal blue", cat_path("Toys & Games", "Video Games"), "misfile: video game"),
        (r"^pok[eé]mon .*(holo|1st edition)", cat_path("Toys & Games"), "misfile: trading cards"),
        (r"super record|nuovo record", cat_path("Sports", "Cycling", "Vintage Bicycles"), "misfile: Campagnolo groupset, a bike"),
        (r"marshall .*cabinet", cat_path("Musical Instruments", "Amps & Effects"), "misfile: speaker cabinet"),
        (r"cabinet lock", cat_path("Tools & Workshop"), "misfile: lock"),
        (r"road map|road guide", cat_path("Maps & Globes", "Antique Maps"), "misfile: road map"),
    ]:
        if re.search(rx, t, re.I) and not (rx.startswith("record no") and old in ("GARAGE_TOOLS", "SCIENTIFIC_INSTRUMENTS")) and not (rx.startswith("oyster") and old not in ("POSTERS_SHELL", "CURIOSITIES", "POSTERS")):
            if old in ("MUSIC_RECORDS", "MILITARIA_HELMETS", "JEWELRY_RINGS", "JEWELRY", "POSTERS_SHELL", "GUITARS_MARTIN", "POSTERS_UNITED", "FURNITURE_CABINETS", "CURIOSITIES", "SPORTS", "AUTOMOTIVE", "MUSIC", "TOYS", "MAPS_GLOBES") or "misfile" in why:
                if old != "GARAGE_TOOLS":
                    return dest, [], why
    if not old.startswith("POSTERS") and BIKE.search(t) and not re.search(r"poster|print|sign", t, re.I):
        if JERSEY.search(t):
            return cat_path("Sports", "Cycling"), [cat_path("Clothing & Accessories", "Sports & Team Apparel")], "cycling jersey"
        if re.search(r"(?<!\d)20(1[6-9]|2[0-6])(?!\d)", t) or re.search(r"\b(e-bike|di2|etap|axs|disc|carbon|gravel|triathlon)\b", t, re.I):
            return cat_path("Sports", "Cycling"), [], "DROP modern bicycle (2016-2026)"
        if re.search(r"(?<![a-z])(19[0-9]\d|vintage|steel|columbus|campagnolo|cinelli|masi|colnago|de rosa|merckx|lemond)", t, re.I):
            return cat_path("Sports", "Cycling", "Vintage Bicycles"), [], "vintage bicycle"
        return cat_path("Sports", "Cycling"), [], "bicycle, age unknown"
    if RACE_HELMET.search(t) and re.search(r"helmet|jacket|suit", t, re.I):
        return cat_path("Automotive", "Motorsport"), [cat_path("Sports", "Motorsport")], "race-used gear"
    if old in ("AUTOMOTIVE", "CARS", "CURIOSITIES", "MOTORCYCLES") and CAR.search(t):
        mk = CAR.search(t).group(3).lower()
        mk = {"corvette": "chevrolet", "mustang": "ford", "citroën": "citroen", "mercedes": "mercedes-benz"}.get(mk, mk)
        return cat_path("Automotive", "Cars", " ".join(w.capitalize() for w in mk.split(" ")).replace("Bmw", "BMW").replace("Mg", "MG")), [], "year + car maker"
    if old in ("AUTOMOTIVE", "CARS", "CURIOSITIES", "MOTORCYCLES") and MOTO.search(t):
        return cat_path("Automotive", "Motorcycles & Scooters"), [], "motorcycle words"

    if old.startswith("WATCHES") or old.startswith("CAMERAS"):
        return "=" + old, [], "unchanged"
    if old.startswith("GUITARS"):
        return ("=" + old if old != "GUITARS" else "Guitars & Basses"), [], "Guitars promoted to a family"
    if old == "MI_AMPS":
        return cat_path("Musical Instruments", "Amps & Effects"), [], "kept"
    if old == "MUSIC_INSTRUMENTS":
        return cat_path("Musical Instruments", "Keyboards & Synths"), [], "kept"
    if old in ("MI_ORCHESTRAL", "MUSICAL_INSTRUMENTS"):
        return cat_path("Musical Instruments", "Strings, Brass & Percussion"), [], "kept"
    if old in ("MUSIC_RECORDS", "MUSIC"):
        if old == "MUSIC" and re.search(r"turntable|amplifier|receiver|speaker|tape deck|reel|cassette deck|radio|hi-?fi|tuner|mcintosh|marantz|technics|pioneer|braun|bang & olufsen|b&o", t, re.I):
            return "Hi-Fi & Audio", [], "audio gear"
        for dest, rx in REC_OUT:
            if rx.search(t):
                return cat_path(*dest), [], "misfile: not a record"
        return record_place(t)
    if old in ("MUSIC_HIFI", "MUSIC_HIFI_PIONEER"):
        return cat_path("Hi-Fi & Audio", "Pioneer" if "pioneer" in t.lower() else None), [], "Hi-Fi promoted to a family"

    if old.startswith("COMICS"):
        if MARVEL.search(t):
            sp = next((k for k, rx in MARVEL_TITLES.items() if rx.search(t)), None)
            return cat_path("Comics", "Marvel", sp), [], "Marvel title or imprint"
        if DC.search(t):
            sp = "Batman" if re.search(r"batman|detective comics", t, re.I) else ("Superman" if re.search(r"superman|superboy|action comics|lois lane", t, re.I) else None)
            return cat_path("Comics", "DC", sp), [], "DC title"
        if HORROR_EC.search(t):
            return cat_path("Comics", "EC & Warren"), [], "EC or Warren"
        if DELL.search(t):
            return cat_path("Comics", "Dell, Gold Key & Harvey"), [], "Dell, Gold Key or Harvey"
        if re.search(r"cerebus|spawn|underground|fanzine|iceberg|mr\. a|heavy metal|infinity", t, re.I):
            return cat_path("Comics", "Independent & Underground"), [], "independent"
        return cat_path("Comics", "Golden Age & Other Publishers"), [], "other publishers"

    if old.startswith("MILITARIA"):
        if POLICE.search(t):
            return cat_path("Militaria", "Police & Constabulary"), [], "police"
        era = next((n for n, rx in MILITARY_ERA if rx.search(t)), None)
        mt = first(MIL_TYPE, t)[0]
        return cat_path("Militaria", era, mt if era else None), [], "conflict + object" if era else "no conflict named"

    if old in ("FURNITURE", "ANTIQUE_FURNITURE", "FURNITURE_CABINETS", "FURNITURE_COFFEE_TABLES", "FURNITURE_DINING_CHAIRS", "FURNITURE_SIDEBOARDS"):
        fixed = {"FURNITURE_CABINETS": ("Storage", "Cabinets"), "FURNITURE_COFFEE_TABLES": ("Tables", "Coffee Tables"), "FURNITURE_DINING_CHAIRS": ("Seating", "Dining Chairs"), "FURNITURE_SIDEBOARDS": ("Storage", "Sideboards & Credenzas")}
        if old in fixed:
            return cat_path("Furniture", *fixed[old]), [], "kept"
        if CLOCK.search(t):
            return "Clocks", [], "misfile: clock"
        if re.search(r"lamp|chandelier|sconce", t, re.I):
            return "Lighting", [], "misfile: lighting"
        r = first(FURN, t)
        if r:
            return cat_path("Furniture", r[0], r[1]), [], "form words"
        return "Furniture", [], "no form word"
    if old in ("LIGHTING", "LIGHTING_FLOOR_LAMPS"):
        if old == "LIGHTING_FLOOR_LAMPS":
            return cat_path("Lighting", "Floor Lamps"), [], "kept"
        return cat_path("Lighting", first(LIGHT, t)[0]), [], "type words"

    if old == "JAPANESE_ART":
        sec = [cat_path("Art", "Asian Art")]
        if first(CLOTH[:1], t):
            return cat_path("Clothing & Accessories", "Kimono & Asian Dress"), sec, "kimono"
        if re.search(r"armou?r|yoroi|musket|tanegashima|katana|sword|tsuba|kabuto", t, re.I):
            return cat_path("Militaria", "Pre-1900 Arms & Armour", "Edged Weapons & Arms"), sec, "arms"
        if CERAMIC_TRAD[0][1].search(t) and re.search(r"bowl|plate|vase|jar|dish|cup|pot", t, re.I):
            return cat_path("Ceramics", "Japanese Ceramics"), sec, "tea bowl and the like"
        if re.search(r"^(hiroshige|kuniyoshi|yoshitoshi|yoshiiku|hokusai|kunisada|toyokuni|utamaro|eisen|chikanobu|kiyochika|hasui|yoshida|koson|shinsui|kunichika|gekko)|woodblock|ukiyo-e|print", t, re.I):
            return cat_path("Art", "Prints", "Japanese Woodblock"), sec, "ukiyo-e"
        return cat_path("Art", "Asian Art"), [], "other Japanese art"
    if old == "TRIBAL_ART":
        return cat_path("Art", "Tribal & Folk Art"), [], "kept"
    if old == "ART_PRINTS":
        return cat_path("Art", "Prints"), [], "kept"
    if old == "ART_PAINTINGS":
        return cat_path("Art", "Paintings"), [], "kept"
    if old == "ART_DRAWINGS":
        return cat_path("Art", "Drawings & Watercolours"), [], "kept"
    if old == "ART_SCULPTURE":
        return cat_path("Art", "Sculpture"), [], "kept"
    if old == "ART":
        for g, rx in [("Paintings", W(r"painting", r"oil on", r"acrylic", r"canvas")), ("Prints", W(r"print", r"lithograph", r"etching", r"woodcut", r"screenprint", r"serigraph")),
                      ("Drawings & Watercolours", W(r"drawing", r"watercolou?r", r"gouache", r"pastel", r"sketch")), ("Sculpture", W(r"sculpture", r"bronze", r"bust", r"carved", r"statue"))]:
            if rx.search(t):
                return cat_path("Art", g), [], "medium word"
        return "Art", [], "no medium word"

    if old in ("CERAMICS", "GLASS_CERAMICS", "DESIGN_GLASS", "CERAMICS_ARABIA", "CERAMICS_ARNE_BANG", "CERAMICS_ROYAL_DOULTON", "CERAMICS_SONG_DYNASTIES", "CERAMICS_STAFFORDSHIRE"):
        fixed = {"CERAMICS_ARABIA": ("Scandinavian Ceramics", "Arabia"), "CERAMICS_ARNE_BANG": ("Scandinavian Ceramics", "Arne Bang"), "CERAMICS_ROYAL_DOULTON": ("British Porcelain & Pottery", "Royal Doulton"),
                 "CERAMICS_SONG_DYNASTIES": ("Chinese Ceramics", "Song Dynasty"), "CERAMICS_STAFFORDSHIRE": ("British Porcelain & Pottery", "Staffordshire")}
        if old in fixed:
            return cat_path("Ceramics", *fixed[old]), [], "kept"
        if re.search(r"chair", t, re.I):
            return cat_path("Furniture", "Seating", "Lounge Chairs"), [], "misfile: chair"
        if re.search(r"lamp", t, re.I):
            return cat_path("Lighting", "Table & Desk Lamps"), [cat_path("Ceramics")], "ceramic lamp"
        if GLASS.search(t) or old == "DESIGN_GLASS":
            return "Glass", [], "glass words"
        r = first(CERAMIC_TRAD, t)
        return (cat_path("Ceramics", r[0]), [], "tradition words") if r else ("Ceramics", [], "no tradition word")

    if old == "SILVER_METALWARE":
        if re.search(r"silver-?plate|electroplate|epns|plated", t, re.I): return cat_path("Silver & Metalware", "Silverplate"), [], "plate"
        if re.search(r"sterling|silver|hallmark", t, re.I): return cat_path("Silver & Metalware", "Sterling & Solid Silver"), [], "silver"
        if re.search(r"pewter", t, re.I): return cat_path("Silver & Metalware", "Pewter"), [], "pewter"
        return cat_path("Silver & Metalware", "Copper, Brass & Iron"), [], "other metal"
    if old == "CLOCKS_INSTRUMENTS":
        if CLOCK.search(t) and not re.search(r"barometer|sextant|compass", t, re.I): return "Clocks", [], "clock"
        return cat_path("Science & Technology", "Scientific Instruments"), [], "instrument"
    if old == "SCIENTIFIC_INSTRUMENTS":
        if re.search(r"medical|surgical|apothecary|anatomical|phrenology|dental", t, re.I): return cat_path("Science & Technology", "Medical"), [], "medical"
        return cat_path("Science & Technology", "Scientific Instruments"), [], "kept"
    if old == "SPACE":
        return cat_path("Science & Technology", "Space Exploration"), [], "space"
    if old in ("PENS", "PENS_PARKER"):
        return cat_path("Pens & Office", "Pens", "Parker" if "parker" in t.lower() else None), [], "pens"
    if old in ("OFFICE_WRITING", "OFFICE_WRITING_TYPEWRITERS"):
        return cat_path("Pens & Office", "Typewriters" if TYPEW.search(t) or old.endswith("TYPEWRITERS") else "Desk & Office"), [], "office"
    if old == "SIGNS":
        return cat_path("Advertising", "Signs"), ([cat_path("Automotive", "Petroliana")] if PETRO.search(t) else []), "signs"
    if old == "PETROLIANA":
        if re.search(r"first uk edition|inscribed", t, re.I): return cat_path("Books & Paper", "Rare Books"), [], "misfile: book"
        if not PETRO.search(t) and re.search(r"sign", t, re.I): return cat_path("Advertising", "Signs"), [], "sign, not oil"
        sp = "Pumps & Globes" if re.search(r"pump|globe", t, re.I) else ("Oil & Gas Cans" if re.search(r"can\b|cans\b", t, re.I) else ("Signs" if re.search(r"sign", t, re.I) else None))
        return cat_path("Automotive", "Petroliana", sp), ([cat_path("Advertising", "Signs")] if sp == "Signs" else []), "petroliana"
    if old in ("AUTOMOTIVE", "CARS", "PARTS", "MOTORCYCLES"):
        if CLOCK.search(t): return "Clocks", [], "misfile: clock"
        if re.search(r"phone", t, re.I): return cat_path("Science & Technology", "Telephones & Radio"), [], "misfile: phone"
        if re.search(r"jacket", t, re.I): return cat_path("Automotive", "Automobilia"), [cat_path("Clothing & Accessories", "Outerwear")], "car club jacket"
        if re.search(r"\bad\b|advert|medal|panel|badge|emblem|mascot", t, re.I): return cat_path("Automotive", "Automobilia"), [], "automobilia"
        if old == "MOTORCYCLES": return cat_path("Automotive", "Motorcycles & Scooters"), [], "kept"
        return cat_path("Automotive", "Cars"), [], "car, maker unknown"

    if old.startswith("POSTERS"):
        return poster_place(old, t, sub, theme)

    if old == "MAPS_GLOBES":
        if re.search(r"globe", t, re.I): return cat_path("Maps & Globes", "Globes"), [], "globe"
        if re.search(r"atlas", t, re.I): return cat_path("Maps & Globes", "Atlases"), [], "atlas"
        return cat_path("Maps & Globes", "Antique Maps"), [], "map"
    if old == "RARE_BOOKS":
        if re.search(r"signed|autograph|letter|manuscript", t, re.I) and not re.search(r"edition", t, re.I): return cat_path("Books & Paper", "Autographs & Manuscripts"), [], "autograph"
        return cat_path("Books & Paper", "Rare Books"), [], "book"
    if old == "BOOKS_PAPER":
        if re.search(r"postcard|menu|ticket|programme|program|devotional card|prayer sheet|tray liner|trade card|label|brochure", t, re.I): return cat_path("Books & Paper", "Ephemera"), [], "ephemera"
        if re.search(r"letters?|indenture|papers|manuscript|signed|autograph|deed", t, re.I): return cat_path("Books & Paper", "Autographs & Manuscripts"), [], "documents"
        if re.search(r"magazine|journal|pulp", t, re.I): return cat_path("Books & Paper", "Magazines & Periodicals"), [], "magazines"
        if re.search(r"\blithograph|^after |\bprints?\b|tinted lithographic", t, re.I) and not re.search(r"printed|imprint|bible|album", t, re.I): return cat_path("Art", "Prints"), [], "misfile: print"
        return cat_path("Books & Paper", "Rare Books"), [], "book by default"

    if old in ("TOYS", "GAMES_TOYS", "ARCADE_PINBALL", "VIDEO_GAMES"):
        if old == "ARCADE_PINBALL": return cat_path("Toys & Games", "Arcade & Pinball"), [], "kept"
        if old == "VIDEO_GAMES": return cat_path("Toys & Games", "Video Games"), [], "kept"
        r = first(TOYS, t)
        if r and r[0] in ("Action Figures", "Building Sets") and re.search(r"star wars", t, re.I):
            return cat_path("Toys & Games", r[0], "Star Wars" if r[0] == "Action Figures" else None), ["Film & TV"], "Star Wars"
        return (cat_path("Toys & Games", r[0]), [], "toy type") if r else ("Toys & Games", [], "no type word")
    if old in ("FILM_TV", "MEMORABILIA"):
        return "Film & TV", [], "promoted to a family"
    if old == "SPORTS":
        for g, rx in [("Cricket", W(r"cricket", r"ashes", r"wicket", r"test stars")), ("Hockey", W(r"hockey", r"gretzky", r"nhl", r"pinnacle be a player", r"parkhurst", r"leetch", r"roenick")),
                      ("Soccer", W(r"ac milan", r"germany", r"maldini", r"matthäus", r"football")), ("Baseball", W(r"baseball", r"topps", r"marichal", r"mccovey")), ("Winter Sports", W(r"skis?", r"ski")),
                      ("Australian Football", W(r"collingwood", r"afl"))]:
            if rx.search(t):
                sec = [cat_path("Sports", "Trading Cards")] if re.search(r"card|topps|pinnacle|upper deck|parkhurst|hobby box", t, re.I) else []
                return cat_path("Sports", g), sec, "sport word"
        return "Sports", [], "no sport word"
    if old in ("JEWELRY", "JEWELRY_RINGS"):
        if old == "JEWELRY_RINGS": return cat_path("Jewelry", "Rings"), [], "kept"
        r = first(JEW, t)
        return cat_path("Jewelry", r[0] if r else None), [], "type word"
    if old == "CLOTHING_FASHION":
        r = first(CLOTH, t)
        sec = ["Sports"] if r and r[0] == "Sports & Team Apparel" else []
        if re.search(r"harley", t, re.I): sec = [cat_path("Automotive", "Motorcycles & Scooters")]
        return cat_path("Clothing & Accessories", r[0] if r else None), sec, "garment word"
    if old in ("NATURAL_HISTORY", "NATURAL_HISTORY_TAXIDERMY"):
        if old.endswith("TAXIDERMY"): return cat_path("Natural History", "Taxidermy"), [], "kept"
        r = first(NATHIST, t)
        return cat_path("Natural History", r[0] if r else None), [], "type word"
    if old == "NAUTICAL":
        return cat_path("Transportation", "Nautical & Ocean Liners"), [], "kept"
    if old == "GARAGE_TOOLS":
        if re.search(r"plane|chisel|saw|level|rule|square|brace|spokeshave|moulder|gouge|stanley|norris|mathieson", t, re.I): return cat_path("Tools & Workshop", "Hand Tools"), [], "hand tool"
        if re.search(r"chest|bench|cabinet|drawers", t, re.I): return cat_path("Tools & Workshop", "Workshop Furniture"), [cat_path("Furniture", "Storage")], "workshop furniture"
        return "Tools & Workshop", [], "other"
    if old.startswith("COINS_CURRENCY"):
        g = first(COINS, t)[0]
        if old in ("COINS_CURRENCY_LOWER_CANADA", "COINS_CURRENCY_BANQUE_DUS"):
            return cat_path("Coins & Currency", "Tokens & Medals", "Lower Canada" if old.endswith("LOWER_CANADA") else None), [], "kept"
        if old == "COINS_CURRENCY_AUSTRALIA":
            return cat_path("Coins & Currency", g, "Australia" if g == "Coins" else None), [], "kept"
        return cat_path("Coins & Currency", g), [], "type word"
    if old == "DESIGN_TABLEWARE":
        return cat_path("Home & Decor", "Tableware & Barware"), [], "kept"
    if old == "DESIGN_TEXTILES":
        return cat_path("Home & Decor", "Textiles & Rugs"), [], "kept"
    if old in ("DESIGN_OBJECTS", "DESIGN", "ANTIQUES"):
        return generic(t)
    if old == "CURIOSITIES":
        p, s, why = generic(t)
        return ("Curiosities", [], "nothing fits") if p == cat_path("Home & Decor", "Decorative Objects") else (p, s, why)
    return "?? " + old, [], "unmapped"


def poster_place(old, t, sub, theme):
    poster_word = re.search(r"poster|affiche|placard|daybill|one sheet|lithograph", t, re.I)
    for dest, rx in NOT_A_POSTER:
        if rx.search(t) and (dest[0] in ("Art", "Records") or not poster_word):
            return record_place(t) if dest[0] == "Records" else (cat_path(*dest), [], "misfile: not a poster")
    sec = []
    if old in ("POSTERS_AIR_FRANCE", "POSTERS_PAN_AM", "POSTERS_UNITED", "POSTERS_DAVID_KLEIN"):
        g, v = "Advertising", "Aviation"
    elif old == "POSTERS_SHELL":
        g, v = "Advertising", "Automotive"
    elif old == "POSTERS_ROCK" or "rock" in sub.split(","):
        g, v = "Music & Concert", None
    elif theme == "movie posters":
        g, v = "Film", None
    elif MOTORSPORT.search(t) and not re.search(r"olympic|tour de france", t, re.I):
        g, v = "Advertising", "Automotive"
        sec.append(cat_path("Automotive", "Motorsport"))
    else:
        g = next((n for n, rx in POSTER_GENRE if rx.search(t)), "Advertising")
        v = next((n for n, rx in AD_VERTICAL if rx.search(t)), None) if g == "Advertising" else None
    if AIRLINE.search(t) and v != "Aviation": sec.append(cat_path("Transportation", "Aviation & Airlines"))
    if v == "Aviation": sec.append(cat_path("Transportation", "Aviation & Airlines"))
    if RAIL.search(t): sec.append(cat_path("Transportation", "Railroadiana"))
    elif re.search(r"cunard|white star|french line|ocean liner|normandie|cruise|steamship|hamburg-amerika|transatlantique|pacific line", t, re.I): sec.append(cat_path("Transportation", "Nautical & Ocean Liners"))
    if CYCLE_POSTER.search(t): sec.append(cat_path("Sports", "Cycling"))
    if PETRO.search(t) or old == "POSTERS_SHELL": sec.append(cat_path("Automotive", "Petroliana"))
    elif v == "Automotive" and cat_path("Automotive", "Motorsport") not in sec: sec.append(cat_path("Automotive", "Automobilia"))
    if g == "Sports": sec.append("Sports")
    if g == "Film": sec.append("Film & TV")
    if re.search(r"botanical", t, re.I): sec.append("Natural History")
    return cat_path("Posters", g, v), sec, "poster genre + vertical"


def generic(t):
    """Antiques, Design, Objects and Curiosities: the object's own family, by its words."""
    checks = [
        (CLOCK, "Clocks"),
        (re.compile(r"flintlock|percussion pistol|musket|pistols?|sword|dagger|bayonet", re.I), cat_path("Militaria", "Pre-1900 Arms & Armour")),
        (re.compile(r"\bmap\b|\batlas\b", re.I), cat_path("Maps & Globes", "Antique Maps")),
        (re.compile(r"\btins?\b|cheese box|cigarette tin|tobacco tin", re.I), cat_path("Advertising", "Tins & Packaging")),
        (re.compile(r"stereo|receiver|amplifier|turntable|tandberg|brionvega|loudspeaker", re.I), "Hi-Fi & Audio"),
        (re.compile(r"projector|cine camera|movie camera", re.I), "Cameras"),
        (re.compile(r"starfish|specimen|coral\b|seashell", re.I), "Natural History"),
        (re.compile(r"backgammon|chess|dominoes|billiard|shooting gallery|board game", re.I), "Toys & Games"),
        (re.compile(r"terracotta|roman .*fragment|antiquit", re.I), cat_path("Art", "Sculpture")),
        (re.compile(r"wall unit|shelving|printer'?s drawers", re.I), cat_path("Furniture", "Storage")),
        (re.compile(r"chair|sofa|table|desk|cabinet|sideboard|credenza|bureau|chest of drawers|bookcase|stool|bench|bed\b|wardrobe|armoire|commode|console|trolley|mirror", re.I), None),
        (re.compile(r"lamp|chandelier|sconce|candle holder|candlesticks?|candelabra", re.I), "LIGHT"),
        (re.compile(r"sterling|silver|pewter|copper|brass|bronze kettle|silver-plated", re.I), "SILVER"),
        (GLASS, "Glass"), (re.compile(r"porcelain|ceramic|stoneware|pottery|faience|majolica|tureen|teabowl|raku|vase|bowl|dish|plate|creamer|tea ?cup|saucer|pot lid|coffee service|tea service|kpm|mashiko|hamada", re.I), "CER"),
        (re.compile(r"typewriter|rollerball|fountain pen|pen\b|inkwell|sewing machine", re.I), "OFFICE"),
        (re.compile(r"telephone|phone|western electric|radio|hair dryer", re.I), cat_path("Science & Technology", "Telephones & Radio")),
        (re.compile(r"drafting instrument|phrenology|microscope|scale|scientific", re.I), cat_path("Science & Technology", "Scientific Instruments")),
        (re.compile(r"slot machine|pinball|mills novelty", re.I), cat_path("Toys & Games", "Arcade & Pinball")),
        (re.compile(r"gamecube|nintendo|playstation|sealed game|complete in box", re.I), cat_path("Toys & Games", "Video Games")),
        (re.compile(r"toy|doll|teddy|rocking horse|gliding horse|wooden horse", re.I), "Toys & Games"),
        (re.compile(r"medal|tie pin|intaglio", re.I), "MEDAL"),
        (re.compile(r"butterfl|ostrich egg|taxidermy|fossil|antler", re.I), "Natural History"),
        (re.compile(r"plane\b|brace\b|try square|level\b|tool", re.I), cat_path("Tools & Workshop", "Hand Tools")),
        (re.compile(r"trench art|ww1|wwi\b", re.I), cat_path("Militaria", "WWI")),
        (re.compile(r"ww2|wwii", re.I), cat_path("Militaria", "WWII")),
        (re.compile(r"devotional card|postcard|trading card set", re.I), cat_path("Books & Paper", "Ephemera")),
        (re.compile(r"advertising|pub mirror|sign\b|ashtray", re.I), "Advertising"),
        (re.compile(r"dulcimer|guitar|violin", re.I), "Musical Instruments"),
        (re.compile(r"ship's|steering wheel|nautical", re.I), cat_path("Transportation", "Nautical & Ocean Liners")),
        (re.compile(r"pan am|airline", re.I), cat_path("Transportation", "Aviation & Airlines")),
        (re.compile(r"lithograph|print\b|watercolou?r|painting|bust|figure|sculpture|carved", re.I), "Art"),
    ]
    for rx, dest in checks:
        if not rx.search(t):
            continue
        if dest is None:
            if re.search(r"mirror", t, re.I): return cat_path("Home & Decor", "Mirrors"), [], "mirror"
            r = first(FURN, t)
            return cat_path("Furniture", r[0] if r else None, r[1] if r else None), [], "furniture word"
        if dest == "LIGHT": return cat_path("Lighting", first(LIGHT, t)[0]), [], "lighting word"
        if dest == "SILVER": return "Silver & Metalware", [], "metal word"
        if dest == "CER":
            r = first(CERAMIC_TRAD, t)
            return cat_path("Ceramics", r[0] if r else None), [], "ceramic word"
        if dest == "OFFICE": return "Pens & Office", [], "office word"
        if dest == "MEDAL": return cat_path("Coins & Currency", "Tokens & Medals"), [], "medal"
        return dest, [], "object word"
    return cat_path("Home & Decor", "Decorative Objects"), [], "no family word"


# --- The tree -------------------------------------------------------------------
# Family -> (what its children divide by, what theirs divide by), and its fixed key.
FAMILIES = {
    "Watches": ("maker", "model", "WATCHES"),
    "Cameras": ("maker", "model", "CAMERAS"),
    "Guitars & Basses": ("maker", "model", "GUITARS"),
    "Musical Instruments": ("type", "maker", "MUSICAL_INSTRUMENTS"),
    "Records": ("genre", "era", "MUSIC_RECORDS"),
    "Hi-Fi & Audio": ("maker", "model", "MUSIC_HIFI"),
    "Comics": ("publisher", "title", "COMICS"),
    "Books & Paper": ("type", "subject", "BOOKS_PAPER"),
    "Maps & Globes": ("type", "region", "MAPS_GLOBES"),
    "Art": ("medium", "school", "ART"),
    "Furniture": ("form", "type", "FURNITURE"),
    "Lighting": ("type", "maker", "LIGHTING"),
    "Ceramics": ("tradition", "maker", "CERAMICS"),
    "Glass": ("tradition", "maker", "DESIGN_GLASS"),
    "Silver & Metalware": ("material", "type", "SILVER_METALWARE"),
    "Home & Decor": ("type", "maker", "HOME_DECOR"),
    "Clocks": ("type", "maker", "CLOCKS_INSTRUMENTS"),
    "Science & Technology": ("field", "type", "SCIENCE_TECHNOLOGY"),
    "Pens & Office": ("type", "maker", "OFFICE_WRITING"),
    "Jewelry": ("type", "maker", "JEWELRY"),
    "Clothing & Accessories": ("type", "maker", "CLOTHING_FASHION"),
    "Toys & Games": ("type", "line", "GAMES_TOYS"),
    "Militaria": ("conflict", "object", "MILITARIA"),
    "Sports": ("sport", "object", "SPORTS"),
    "Film & TV": ("type", "franchise", "FILM_TV"),
    "Automotive": ("type", "maker", "AUTOMOTIVE"),
    "Transportation": ("mode", "operator", "TRANSPORTATION"),
    "Advertising": ("type", "brand", "ADVERTISING"),
    "Posters": ("genre", "vertical", "POSTERS"),
    "Coins & Currency": ("type", "country", "COINS_CURRENCY"),
    "Natural History": ("type", "", "NATURAL_HISTORY"),
    "Tools & Workshop": ("type", "maker", "GARAGE_TOOLS"),
    "Curiosities": ("", "", "CURIOSITIES"),
}
# Old categories kept on purpose at a logical family > genus > species place,
# whatever their count (Chris, 2026-12-16: "as Breitling, Parker and Batman do").
# Watches and Cameras are kept whole, below.
KEEP = {
    "Guitars & Basses › Epiphone": "GUITARS_EPIPHONE", "Guitars & Basses › Fender": "GUITARS_FENDER", "Guitars & Basses › Gibson": "GUITARS_GIBSON",
    "Guitars & Basses › Martin": "GUITARS_MARTIN", "Guitars & Basses › Rickenbacker": "GUITARS_RICKENBACKER",
    "Musical Instruments › Amps & Effects": "MI_AMPS", "Musical Instruments › Keyboards & Synths": "MUSIC_INSTRUMENTS",
    "Musical Instruments › Strings, Brass & Percussion": "MI_ORCHESTRAL",
    "Hi-Fi & Audio › Pioneer": "MUSIC_HIFI_PIONEER",
    "Comics › Marvel": "COMICS_MARVEL", "Comics › Marvel › X-Men": "COMICS_X_MEN", "Comics › Marvel › Amazing Spider-Man": "COMICS_AMAZING_SPIDER_MAN",
    "Comics › Marvel › Strange Tales": "COMICS_STRANGE_TALES", "Comics › DC › Batman": "COMICS_BATMAN",
    "Books & Paper › Rare Books": "RARE_BOOKS",
    "Art › Drawings & Watercolours": "ART_DRAWINGS", "Art › Paintings": "ART_PAINTINGS", "Art › Prints": "ART_PRINTS", "Art › Sculpture": "ART_SCULPTURE",
    "Art › Tribal & Folk Art": "TRIBAL_ART",
    "Furniture › Storage › Cabinets": "FURNITURE_CABINETS", "Furniture › Tables › Coffee Tables": "FURNITURE_COFFEE_TABLES",
    "Furniture › Seating › Dining Chairs": "FURNITURE_DINING_CHAIRS", "Furniture › Storage › Sideboards & Credenzas": "FURNITURE_SIDEBOARDS",
    "Lighting › Floor Lamps": "LIGHTING_FLOOR_LAMPS",
    "Ceramics › Scandinavian Ceramics › Arabia": "CERAMICS_ARABIA", "Ceramics › Scandinavian Ceramics › Arne Bang": "CERAMICS_ARNE_BANG",
    "Ceramics › British Porcelain & Pottery › Royal Doulton": "CERAMICS_ROYAL_DOULTON", "Ceramics › British Porcelain & Pottery › Staffordshire": "CERAMICS_STAFFORDSHIRE",
    "Ceramics › Chinese Ceramics › Song Dynasty": "CERAMICS_SONG_DYNASTIES",
    "Home & Decor › Tableware & Barware": "DESIGN_TABLEWARE", "Home & Decor › Textiles & Rugs": "DESIGN_TEXTILES",
    "Science & Technology › Scientific Instruments": "SCIENTIFIC_INSTRUMENTS", "Science & Technology › Space Exploration": "SPACE",
    "Pens & Office › Pens": "PENS", "Pens & Office › Pens › Parker": "PENS_PARKER", "Pens & Office › Typewriters": "OFFICE_WRITING_TYPEWRITERS",
    "Jewelry › Rings": "JEWELRY_RINGS",
    "Toys & Games › Arcade & Pinball": "ARCADE_PINBALL", "Toys & Games › Video Games": "VIDEO_GAMES",
    "Automotive › Cars": "CARS", "Automotive › Petroliana": "PETROLIANA", "Automotive › Motorcycles & Scooters": "MOTORCYCLES",
    "Transportation › Nautical & Ocean Liners": "NAUTICAL",
    "Advertising › Signs": "SIGNS",
    "Posters › Advertising": "POSTERS_ADVERTISING", "Posters › Music & Concert": "POSTERS_ROCK",
    "Coins & Currency › Coins › Australia": "COINS_CURRENCY_AUSTRALIA", "Coins & Currency › Tokens & Medals › Lower Canada": "COINS_CURRENCY_LOWER_CANADA",
    "Natural History › Taxidermy": "NATURAL_HISTORY_TAXIDERMY",
}
# New slugs for kept categories whose old slug no longer reads right; the old one redirects.
SLUG = {"POSTERS_ROCK": "music-concert", "CLOCKS_INSTRUMENTS": "clocks", "GARAGE_TOOLS": "tools-workshop", "OFFICE_WRITING": "pens-office",
        "CLOTHING_FASHION": "clothing-accessories", "GAMES_TOYS": "toys-games", "TRIBAL_ART": "tribal-folk-art", "CERAMICS_SONG_DYNASTIES": "song-dynasty",
        "ART_DRAWINGS": "drawings-watercolours", "NAUTICAL": "nautical-ocean-liners", "MOTORCYCLES": "motorcycles-scooters"}
FAMILY_SLUG = {"Advertising": "collectible-advertising", "Home & Decor": "home-decor", "Science & Technology": "science-technology", "Transportation": "transportation"}
# Where a retired category's old address goes (a path; folded to the nearest node).
RETIRE_TO = {"ANTIQUE_FURNITURE": "Furniture", "GLASS_CERAMICS": "Ceramics", "JAPANESE_ART": "Art › Asian Art", "PARTS": "Automotive",
             "COINS_CURRENCY_BANQUE_DUS": "Coins & Currency › Tokens & Medals", "COINS_CURRENCY_GEORGE_V": "Coins & Currency", "DESIGN": "Furniture",
             "DESIGN_OBJECTS": "Home & Decor", "TOYS": "Toys & Games", "MEMORABILIA": "Film & TV", "MILITARIA_HELMETS": "Militaria", "MUSIC": "Records",
             "POSTERS_AIR_FRANCE": "Posters › Advertising › Aviation", "POSTERS_PAN_AM": "Posters › Advertising › Aviation",
             "POSTERS_UNITED": "Posters › Advertising › Aviation", "POSTERS_DAVID_KLEIN": "Posters › Advertising › Aviation",
             "POSTERS_SHELL": "Posters › Advertising › Automotive"}
# The retired airline and Shell children become advertiser chips (CategoryModel) on their vertical.
CHIPS = {"Posters › Advertising › Aviation": [("air-france", "Air France", ["air france"]), ("pan-am", "Pan Am", ["pan am", "pan american"]),
                                              ("united", "United Air Lines", ["united air lines", "united airlines", "fly united", "united"]),
                                              ("twa", "TWA", ["twa", "trans world", "david klein"]), ("lufthansa", "Lufthansa", ["lufthansa"])],
         "Posters › Advertising › Automotive": [("shell", "Shell", ["shell"])]}


def slugify(s):
    s = s.replace("&", " ").replace("'", "")
    s = re.sub(r"[^a-z0-9]+", "-", s.lower().replace("é", "e").replace("ö", "o").replace("ü", "u"))
    return s.strip("-")


def keyify(s):
    return re.sub(r"[^A-Z0-9]+", "_", s.upper().replace("&", " ")).strip("_")


def dburl():
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    for f in (".env.local", ".env"):
        if Path(f).exists():
            for line in Path(f).read_text().splitlines():
                m = re.match(r"\s*DATABASE_URL\s*=\s*\"?([^\"\s]+)", line)
                if m:
                    return m.group(1)
    sys.exit("DATABASE_URL not set and not in .env.local/.env")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--report", default=str(Path.home() / "notnew-server" / "docs" / BATCH))
    a = ap.parse_args()
    rep = Path(a.report)
    rep.mkdir(parents=True, exist_ok=True)

    # Autocommit, so the --apply block below is one real transaction rather than a savepoint
    # inside the implicit one the reads would open (and that closing would roll back).
    conn = psycopg.connect(dburl(), autocommit=True)
    cur = conn.cursor()
    cur.execute('SELECT key, slug, label, "parentKey", theme FROM "Category"')
    cats = {k: dict(slug=s, label=l, parent=p, theme=th) for k, s, l, p, th in cur.fetchall()}
    cur.execute('SELECT id, category, coalesce(theme, \'\'), array_to_string(subcategories, \',\'), title, status::text FROM "Find"')
    finds = cur.fetchall()
    cur.execute('SELECT id, category, coalesce(theme, \'\'), array_to_string(subcategories, \',\'), title FROM "QueueItem" WHERE status = \'QUEUED\'')
    queued = cur.fetchall()

    def old_path(k):
        parts = []
        while k:
            parts.append(cats[k]["label"])
            k = cats[k]["parent"]
        return SEP.join(reversed(parts))

    keep = dict(KEEP)
    for k in cats:
        if k.startswith("WATCHES_") or k.startswith("CAMERAS_"):
            keep[old_path(k)] = k
    stay = {k: old_path(k) for k in cats if k.startswith(("WATCHES", "CAMERAS", "GUITARS_"))}
    for p, k in list(keep.items()):
        if k.startswith("GUITARS_"):
            stay[k] = p

    def norm(p):
        return stay[p[1:]] if p.startswith("=") else p

    placed, qplaced = {}, {}
    for fid, old, theme, sub, title, status in finds:
        p, s, why = place(old, title, sub, theme)
        placed[fid] = (norm(p), [norm(x) for x in s], why)
    for qid, old, theme, sub, title in queued:
        p, s, why = place(old, title, sub, theme)
        qplaced[qid] = (norm(p), [norm(x) for x in s], why)
    bad = [(fid, v) for fid, v in placed.items() if v[0].startswith("??") or v[0].count(SEP) > 2]
    if bad:
        sys.exit(f"unplaceable: {bad[:5]}")

    # Which nodes exist: families, kept categories and their parents, and
    # anything holding 15 finds counting second-category links.
    under = collections.defaultdict(set)
    for fid, (p, secs, why) in placed.items():
        if why.startswith("DROP"):
            continue
        for path in [p, *secs]:
            parts = path.split(SEP)
            for i in range(1, len(parts) + 1):
                under[SEP.join(parts[:i])].add(fid)
    forced = set()
    for p in list(keep) + list(CHIPS):
        parts = p.split(SEP)
        for i in range(1, len(parts) + 1):
            forced.add(SEP.join(parts[:i]))
    forced |= set(FAMILIES)

    def exists(p):
        return p in forced or len(under[p]) >= MIN

    def eff(p):
        parts = p.split(SEP)
        for i in range(len(parts), 0, -1):
            q = SEP.join(parts[:i])
            if exists(q):
                return q
        sys.exit(f"no family for {p}")

    nodes = sorted({eff(p) for p in under} | forced, key=lambda p: (p.count(SEP), p))
    for p in nodes:
        assert p.split(SEP)[0] in FAMILIES, p

    # Fixed keys: the old key where a category is kept, else made from the parent's.
    key_of = {}
    for p in nodes:
        parts = p.split(SEP)
        if p in keep:
            key_of[p] = keep[p]
        elif len(parts) == 1:
            key_of[p] = FAMILIES[p][2]
        else:
            key_of[p] = key_of[SEP.join(parts[:-1])] + "_" + keyify(parts[-1])
    kept_keys = set(key_of.values()) & set(cats)
    retired = sorted(set(cats) - kept_keys)
    clash = [k for p, k in key_of.items() if k in cats and k not in kept_keys]
    assert not clash, clash
    assert len(set(key_of.values())) == len(key_of), "duplicate keys"

    # Slugs: a kept category keeps its slug unless SLUG renames it; new ones take
    # their label, prefixed with the parent's slug when the bare one is shared or taken.
    slug_of = {}
    for p in nodes:
        k = key_of[p]
        if k in cats:
            slug_of[p] = SLUG.get(k, cats[k]["slug"])
    taken = set(slug_of.values()) | {cats[k]["slug"] for k in cats}
    fresh = [p for p in nodes if p not in slug_of]
    bare = collections.Counter(FAMILY_SLUG.get(p, slugify(p.split(SEP)[-1])) for p in fresh)
    for p in fresh:
        parts = p.split(SEP)
        s = FAMILY_SLUG.get(p, slugify(parts[-1]))
        era = re.fullmatch(r"\d{4}s", parts[-1])
        if era or bare[s] > 1 or s in taken:
            s = slug_of[SEP.join(parts[:-1])] + "-" + s
        assert s not in taken, (p, s)
        taken.add(s)
        slug_of[p] = s

    def axis(p):
        parts = p.split(SEP)
        f = FAMILIES[parts[0]]
        if len(parts) == 1:
            return f[0] or None
        if len(parts) == 2:
            kids = [q for q in nodes if q.startswith(p + SEP)]
            return (f[1] or None) if kids else None
        return None

    path_of_key = {k: p for p, k in key_of.items()}
    redirect = {}
    for k in retired:
        if k in RETIRE_TO:
            redirect[k] = key_of[eff(RETIRE_TO[k])]
        else:
            fam = collections.Counter(eff(placed[r[0]][0]).split(SEP)[0] for r in finds if r[1] == k and not placed[r[0]][2].startswith("DROP"))
            redirect[k] = key_of[fam.most_common(1)[0][0]] if fam else "CURIOSITIES"

    # Second categories: only where they add a place the primary doesn't already cover.
    def resolve(fid, p, secs):
        prim = eff(p)
        out = []
        for s in secs:
            e = eff(s)
            if e == prim or prim.startswith(e + SEP) or e in out:
                continue
            out.append(e)
        return prim, out

    final = {}
    for fid, old, theme, sub, title, status in finds:
        p, secs, why = placed[fid]
        prim, out = resolve(fid, p, secs)
        final[fid] = (key_of[prim], [key_of[e] for e in out], why)
    qfinal = {qid: (key_of[eff(p)], [key_of[e] for e in resolve(qid, p, s)[1]], why) for qid, (p, s, why) in qplaced.items()}

    # ---- Reports -------------------------------------------------------------
    old_of = {r[0]: r for r in finds}
    primary = collections.Counter(v[0] for f, v in final.items() if not v[2].startswith("DROP"))
    second = collections.Counter(k for f, v in final.items() if not v[2].startswith("DROP") for k in v[1])
    moved = [f for f, v in final.items() if v[0] != old_of[f][1] and not v[2].startswith("DROP")]
    dropped = [f for f, v in final.items() if v[2].startswith("DROP")]
    with open(rep / "moves.tsv", "w") as fh:
        fh.write("id\told key\told path\tnew key\tnew path\tsecond categories\trule\told subcategories\ttitle\n")
        for fid, old, theme, sub, title, status in finds:
            k, secs, why = final[fid]
            fh.write("\t".join([fid, old, old_path(old), k, path_of_key[k], "|".join(path_of_key[s] for s in secs), why, sub, title]) + "\n")
    with open(rep / "tree.txt", "w") as fh:
        def tot(p):
            return len({f for f, v in final.items() if not v[2].startswith("DROP") and (path_of_key[v[0]] == p or path_of_key[v[0]].startswith(p + SEP) or any(path_of_key[s] == p or path_of_key[s].startswith(p + SEP) for s in v[1]))})
        for p in sorted(nodes, key=lambda p: [x.lower() for x in p.split(SEP)]):
            k = key_of[p]
            tag = "kept" if k in cats else "new"
            fh.write(f"{'    ' * p.count(SEP)}{p.split(SEP)[-1]}  [{k}, /{slug_of[p]}, {tag}]  {primary[k]} here, {second[k]} also-in, {tot(p)} in all\n")
    with open(rep / "redirects.tsv", "w") as fh:
        fh.write("old slug\told key\tnew key\tnew path\n")
        for k in retired:
            fh.write(f"{cats[k]['slug']}\t{k}\t{redirect[k]}\t{path_of_key[redirect[k]]}\n")
        for p, k in key_of.items():
            if k in cats and cats[k]["slug"] != slug_of[p]:
                fh.write(f"{cats[k]['slug']}\t{k}\t{k}\t{p}\n")
    with open(rep / "dropped.tsv", "w") as fh:
        for f in dropped:
            fh.write(f"{f}\t{old_of[f][1]}\t{old_of[f][4]}\n")
    by_old = collections.defaultdict(collections.Counter)
    for f, v in final.items():
        by_old[old_of[f][1]]["DROPPED" if v[2].startswith("DROP") else path_of_key[v[0]]] += 1
    with open(rep / "by-old-category.txt", "w") as fh:
        for o in sorted(by_old, key=lambda o: -sum(by_old[o].values())):
            fh.write(f"{old_path(o)} [{o}] ({sum(by_old[o].values())}): " + "; ".join(f"{p} {n}" for p, n in by_old[o].most_common()) + "\n")
    qmoved = sum(1 for q, v in qfinal.items() if not v[2].startswith("DROP") and v[0] != next(r[1] for r in queued if r[0] == q))
    qdropped = [q for q, v in qfinal.items() if v[2].startswith("DROP")]
    summary = {
        "finds": len(finds), "moved": len(moved), "stayed": len(finds) - len(moved) - len(dropped), "dropped": len(dropped),
        "with_second": sum(1 for v in final.values() if v[1] and not v[2].startswith("DROP")), "second_links": sum(second.values()),
        "categories_before": len(cats), "categories_after": len(nodes), "new": len([p for p in nodes if key_of[p] not in cats]),
        "kept": len(kept_keys), "retired": len(retired), "families": len(FAMILIES),
        "queued": len(queued), "queued_moved": qmoved, "queued_dropped": len(qdropped),
        "curiosities": primary["CURIOSITIES"],
    }
    json.dump(summary, open(rep / "summary.json", "w"), indent=1)
    print(json.dumps(summary, indent=1))
    print(f"reports in {rep}")
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return

    # ---- Apply, one transaction ----------------------------------------------
    with conn.transaction():
        # Free every slug that changes hands first, so the unique index never trips mid-way.
        for k in cats:
            cur.execute('UPDATE "Category" SET slug = %s WHERE key = %s', (f"tmp-{k.lower()}", k))
        for p in nodes:
            k, parts = key_of[p], p.split(SEP)
            parent = key_of[SEP.join(parts[:-1])] if len(parts) > 1 else None
            if k in cats:
                cur.execute('UPDATE "Category" SET slug = %s, label = %s, "parentKey" = NULL, "childAxis" = %s WHERE key = %s', (slug_of[p], parts[-1], axis(p), k))
            else:
                cur.execute('INSERT INTO "Category" (key, slug, label, "parentKey", "childAxis", "createdByName") VALUES (%s, %s, %s, NULL, %s, %s)',
                            (k, slug_of[p], parts[-1], axis(p), "category-tree.py"))
        for p in nodes:
            parts = p.split(SEP)
            if len(parts) > 1:
                cur.execute('UPDATE "Category" SET "parentKey" = %s WHERE key = %s', (key_of[SEP.join(parts[:-1])], key_of[p]))
        # Finds: primary, second categories, the move log; modern bikes rejected.
        for fid, old, theme, sub, title, status in finds:
            k, secs, why = final[fid]
            drop = why.startswith("DROP")
            if k != old or sub or drop:
                cur.execute('UPDATE "Find" SET category = %s, subcategories = %s' + (", status = 'REJECTED'" if drop else "") + ' WHERE id = %s', (k, [], fid))
            for s in secs:
                cur.execute('INSERT INTO "FindCategory" ("findId", "categoryKey", origin, rule) VALUES (%s, %s, \'AUTOMATED\', %s) ON CONFLICT DO NOTHING', (fid, s, why))
            if k != old or secs or drop:
                cur.execute('INSERT INTO "FindMove" (id, "findId", "fromKey", "toKey", "alsoIn", rule, batch) VALUES (gen_random_uuid()::text, %s, %s, %s, %s, %s, %s)',
                            (fid, old, k, secs, why, BATCH))
        for qid, (k, secs, why) in qfinal.items():
            if why.startswith("DROP"):
                cur.execute('UPDATE "QueueItem" SET status = \'SKIPPED\', category = %s, subcategories = %s WHERE id = %s', (k, [], qid))
            else:
                cur.execute('UPDATE "QueueItem" SET category = %s, "alsoIn" = %s, subcategories = %s WHERE id = %s', (k, secs, [], qid))
        # Everything else that names a retired category follows its redirect.
        for k in retired:
            to = redirect[k]
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE category = %s', (to, k))
            cur.execute('UPDATE "SavedSearch" SET category = %s WHERE category = %s', (to, k))
            for t in ("FavoriteCategory", "MutedCategory"):
                cur.execute(f'INSERT INTO "{t}" ("userId", "categoryKey") SELECT "userId", %s FROM "{t}" WHERE "categoryKey" = %s ON CONFLICT DO NOTHING', (to, k))
            cur.execute('UPDATE "CategoryModel" m SET "categoryKey" = %s WHERE "categoryKey" = %s AND NOT EXISTS (SELECT 1 FROM "CategoryModel" n WHERE n."categoryKey" = %s AND n.slug = m.slug)', (to, k, to))
            cur.execute('UPDATE "CategorySuggestion" SET "categoryKey" = %s WHERE "categoryKey" = %s', (to, k))
            cur.execute('UPDATE "CategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (to, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "targetKey" = %s WHERE "targetKey" = %s', (to, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (to, k))
            th = cats[k]["theme"]
            cur.execute('UPDATE "Category" SET theme = NULL WHERE key = %s', (k,))
            if th:
                cur.execute('UPDATE "Category" SET theme = %s WHERE key = %s AND theme IS NULL AND NOT EXISTS (SELECT 1 FROM "Category" WHERE theme = %s)', (th, to, th))
            cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s)', (cats[k]["slug"], k, to, BATCH))
        for p, k in key_of.items():
            if k in cats and cats[k]["slug"] != slug_of[p]:
                cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s)', (cats[k]["slug"], k, k, BATCH))
        cur.execute('DELETE FROM "Category" WHERE key = ANY(%s)', (retired,))
        for p, chips in CHIPS.items():
            for i, (slug, label, kws) in enumerate(chips):
                cur.execute('INSERT INTO "CategoryModel" ("categoryKey", slug, label, keywords, position, source) VALUES (%s, %s, %s, %s, %s, \'config\') ON CONFLICT DO NOTHING',
                            (key_of[p], slug, label, kws, i))
        # Bikes: Sports > Cycling takes the "bike" theme (so the importer routes there and the
        # suggester stops proposing Automotive > Bicycles), and "road" leaves it (road map, road sign).
        cur.execute('UPDATE "Theme" SET keywords = array_remove(keywords, \'road\') WHERE theme = \'bike\'')
        if "Sports › Cycling" in key_of:
            cur.execute('UPDATE "Category" SET theme = \'bike\' WHERE key = %s AND theme IS NULL AND NOT EXISTS (SELECT 1 FROM "Category" WHERE theme = \'bike\')', (key_of["Sports › Cycling"],))
        cur.execute("UPDATE \"CategorySuggestion\" SET status = 'DISMISSED', \"decidedAt\" = now(), \"decidedByName\" = 'category-tree.py' WHERE theme = 'bike' AND status = 'OPEN'")
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'DISMISS_SUGGESTION\', NULL, %s, \'category-tree.py\')',
                    (json.dumps({"theme": "bike", "why": "Bicycles belong under Sports › Cycling, not Automotive"}),))
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', NULL, %s, \'category-tree.py\')',
                    (json.dumps({**summary, "batch": BATCH, "retired": {k: redirect[k] for k in retired}}),))
    print("applied")


if __name__ == "__main__":
    main()
