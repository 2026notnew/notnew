#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""
Category map v2 (2026-12-19): 16 parents, category = what the object is.

Source: the "notnew category map v2" doc (claude.ai/artifact/P4M8ydVXq3BMtFLmfVj1rb) and
Chris's 12/19 notes: Furniture in Home & Design for now. Artist,
maker, era, format, platform, lens mount, conflict, style and country are filters, so
categories that only named one of those retire into their type (Rock › 1970s into Rock,
Militaria › WWII into the militaria types, Ceramics › Chinese into Ceramics & Pottery).
Makers and series stay nested under their type (Wristwatches › Rolex › Submariner).

Every approved find, queued item and second-category link is placed by fixed word rules
on its title and its current category; nothing asks a model. A sub this file creates
from the doc exists if at least one find lands in it; a sub the script adds on its own
(Clothing › Women's › Tops) needs 15 (docs/categories.md). Otherwise its finds stay in the
parent and the report says so.

Keys never change: a renamed or moved category keeps its key, a changed slug gets a
CategoryRedirect row, and a retired category redirects to where its finds went.

Dry run by default: writes reports to docs/category-map-v2/ and changes nothing.
--apply writes it all in one transaction (back up first), logged as FindMove rows and
CategoryLog under the batch below. Undo: docs/category-map-v2/UNDO.md.

Usage (from the app folder, env loaded): uv run --script scripts/category-map-v2.py [--apply] [--report DIR]
"""
import argparse, collections, json, os, re
from pathlib import Path

import psycopg

BATCH = "category-map-v2-2026-12-19"
MIN = 15


def W(*words):
    return re.compile(r"(?<![a-z0-9])(" + "|".join(words) + r")(?![a-z0-9])", re.I)


# ---- The tree: (key, label, parent). Existing keys are reused; new ones are marked by NEW.
# Order doesn't matter: the site sorts parents and subs alphabetically.
TREE = [
    # 1. Home & Design
    ("HOME_DECOR", "Home & Design", None),
    ("FURNITURE", "Furniture", "HOME_DECOR"),
    ("FURNITURE_DESKS_BUREAUS", "Desks & Bureaus", "FURNITURE"),
    ("FURNITURE_SEATING", "Seating", "FURNITURE"),
    ("FURNITURE_DINING_CHAIRS", "Dining Chairs", "FURNITURE"),
    ("FURNITURE_SEATING_LOUNGE_CHAIRS", "Lounge Chairs", "FURNITURE"),
    ("FURNITURE_SEATING_SOFAS_DAYBEDS", "Sofas & Daybeds", "FURNITURE"),
    ("FURNITURE_STORAGE", "Storage", "FURNITURE"),
    ("FURNITURE_CABINETS", "Cabinets", "FURNITURE"),
    ("FURNITURE_STORAGE_SHELVING_WALL_UNITS", "Shelving & Wall Units", "FURNITURE"),
    ("FURNITURE_SIDEBOARDS", "Sideboards & Credenzas", "FURNITURE"),
    ("FURNITURE_TABLES", "Tables", "FURNITURE"),
    ("FURNITURE_COFFEE_TABLES", "Coffee Tables", "FURNITURE"),
    ("FURNITURE_TABLES_SIDE_TABLES", "Side Tables", "FURNITURE"),
    ("LIGHTING", "Lighting", "HOME_DECOR"),
    ("LIGHTING_CEILING_CHANDELIERS", "Ceiling & Chandeliers", "LIGHTING"),
    ("LIGHTING_FLOOR_LAMPS", "Floor Lamps", "LIGHTING"),
    ("LIGHTING_TABLE_DESK_LAMPS", "Table & Desk Lamps", "LIGHTING"),
    ("CERAMICS", "Ceramics & Pottery", "HOME_DECOR"),
    ("CERAMICS_ROYAL_DOULTON", "Royal Doulton", "CERAMICS"),
    ("CERAMICS_ARABIA", "Arabia", "CERAMICS"),
    ("CERAMICS_ARNE_BANG", "Arne Bang", "CERAMICS"),
    ("DESIGN_GLASS", "Glass", "HOME_DECOR"),
    ("SILVER_METALWARE", "Silver & Metalware", "HOME_DECOR"),
    ("DESIGN_TABLEWARE_BARWARE", "Barware", "HOME_DECOR"),
    ("HOME_DECOR_DECORATIVE_OBJECTS", "Decor & Objects", "HOME_DECOR"),
    ("DESIGN_TEXTILES", "Textiles & Rugs", "HOME_DECOR"),
    ("HOME_DECOR_KITCHENALIA", "Kitchenalia", "HOME_DECOR"),  # not in the doc; Chris approved it 12/17
    # 2. Art & Posters
    ("ART", "Art & Posters", None),
    ("ART_PAINTINGS", "Paintings", "ART"),
    ("ART_PRINTS", "Works on Paper & Prints", "ART"),
    ("ART_PRINTS_JAPANESE_WOODBLOCK", "Japanese Woodblock", "ART_PRINTS"),
    ("ART_SCULPTURE", "Sculpture", "ART"),
    ("TRIBAL_ART", "Folk & Outsider Art", "ART"),
    ("ART_PHOTOGRAPHS", "Photographs", "ART"),  # NEW
    ("POSTERS", "Posters", "ART"),
    ("POSTERS_ADVERTISING_TRAVEL_PLACES", "Travel", "POSTERS"),
    ("POSTERS_ADVERTISING", "Advertising", "POSTERS"),
    ("POSTERS_FILM", "Film", "POSTERS"),
    ("POSTERS_ADVERTISING_AUTOMOTIVE", "Automobilia", "POSTERS"),  # was Motor Racing; racing is a model chip (12/20)
    ("POSTERS_ADVERTISING_AVIATION", "Air Travel", "POSTERS"),
    ("POSTERS_RAIL_TRAVEL", "Rail Travel", "POSTERS"),  # NEW 12/20 (scripts/posters-subject-parents.py)
    ("POSTERS_ROCK", "Music", "POSTERS"),
    ("POSTERS_PROPAGANDA_POLITICAL", "Political", "POSTERS"),
    ("POSTERS_ARTS_EXHIBITIONS", "Exhibitions", "POSTERS"),  # not in the doc's list; kept
    ("POSTERS_SPORTS", "Sports", "POSTERS"),  # not in the doc's list; kept
    # 3. Books, Maps & Comics
    ("BOOKS_PAPER", "Books, Maps & Comics", None),
    ("RARE_BOOKS", "Rare Books", "BOOKS_PAPER"),
    ("MAPS_GLOBES", "Maps & Globes", "BOOKS_PAPER"),
    ("MAPS_GLOBES_ANTIQUE_MAPS", "Antique Maps", "MAPS_GLOBES"),
    ("MAPS_GLOBES_GLOBES", "Globes", "MAPS_GLOBES"),
    ("COMICS", "Comics", "BOOKS_PAPER"),
    ("COMICS_DC", "DC", "COMICS"),
    ("COMICS_BATMAN", "Batman", "COMICS_DC"),
    ("COMICS_MARVEL", "Marvel", "COMICS"),
    ("COMICS_AMAZING_SPIDER_MAN", "Amazing Spider-Man", "COMICS_MARVEL"),
    ("COMICS_MARVEL_FANTASTIC_FOUR", "Fantastic Four", "COMICS_MARVEL"),
    ("COMICS_STRANGE_TALES", "Strange Tales", "COMICS_MARVEL"),
    ("COMICS_X_MEN", "X-Men", "COMICS_MARVEL"),
    ("COMICS_GOLDEN_AGE_OTHER_PUBLISHERS", "Golden Age & Other Publishers", "COMICS"),
    ("BOOKS_PAPER_EPHEMERA", "Ephemera & Autographs", "BOOKS_PAPER"),
    # 4. Collectibles
    ("COLLECTIBLES", "Collectibles", None),  # NEW
    ("TIKI", "Tiki & Hawaiiana", "COLLECTIBLES"),
    ("OFFICE_WRITING", "Pens & Writing", "COLLECTIBLES"),
    ("PENS", "Pens", "OFFICE_WRITING"),
    ("PENS_PARKER", "Parker", "PENS"),
    ("OFFICE_WRITING_TYPEWRITERS", "Typewriters", "OFFICE_WRITING"),
    ("SHAVING", "Shaving & Barbering", "COLLECTIBLES"),
    ("KNIVES", "Knives", "COLLECTIBLES"),
    ("COINS_CURRENCY", "Coins & Currency", "COLLECTIBLES"),
    ("COINS_CURRENCY_COINS", "Coins", "COINS_CURRENCY"),
    ("COINS_CURRENCY_TOKENS_MEDALS", "Tokens & Medals", "COINS_CURRENCY"),
    ("ADVERTISING", "Advertising & Signs", "COLLECTIBLES"),
    ("SIGNS", "Signs", "ADVERTISING"),
    ("ADVERTISING_TINS_PACKAGING", "Tins & Packaging", "ADVERTISING"),
    ("FILM_TV", "Film & TV", "COLLECTIBLES"),
    ("NATURAL_HISTORY", "Natural History", "COLLECTIBLES"),
    ("NATURAL_HISTORY_TAXIDERMY", "Taxidermy", "NATURAL_HISTORY"),
    ("CURIOSITIES", "Curiosities", "COLLECTIBLES"),
    # 5. Watches & Clocks
    ("WATCHES_CLOCKS", "Watches & Clocks", None),  # NEW
    ("WATCHES", "Wristwatches", "WATCHES_CLOCKS"),  # makers and models below stay as they are
    ("WATCHES_POCKET", "Pocket Watches", "WATCHES_CLOCKS"),  # NEW
    ("CLOCKS_INSTRUMENTS", "Clocks", "WATCHES_CLOCKS"),
    ("CLOCKS_MANTEL", "Mantel Clocks", "CLOCKS_INSTRUMENTS"),  # NEW
    ("CLOCKS_WALL", "Wall Clocks", "CLOCKS_INSTRUMENTS"),  # NEW
    ("CLOCKS_TALL_CASE", "Tall Case Clocks", "CLOCKS_INSTRUMENTS"),  # NEW
    ("CLOCKS_MYSTERY_AUTOMATON", "Mystery & Automaton Clocks", "CLOCKS_INSTRUMENTS"),  # NEW
    # 6. Musical Instruments
    ("MUSICAL_INSTRUMENTS", "Musical Instruments", None),
    ("GUITARS", "Guitars", "MUSICAL_INSTRUMENTS"),
    ("GUITARS_EPIPHONE", "Epiphone", "GUITARS"),
    ("GUITARS_FENDER", "Fender", "GUITARS"),
    ("GUITARS_GIBSON", "Gibson", "GUITARS"),
    ("GUITARS_MARTIN", "Martin", "GUITARS"),
    ("GUITARS_RICKENBACKER", "Rickenbacker", "GUITARS"),
    ("MI_BASSES", "Basses", "MUSICAL_INSTRUMENTS"),  # NEW
    ("MI_AMPS", "Amplifiers & Effects", "MUSICAL_INSTRUMENTS"),
    ("MI_FOLK", "Banjos, Mandolins & Ukuleles", "MUSICAL_INSTRUMENTS"),  # NEW
    ("MI_BRASS_WOODWIND", "Brass & Woodwind", "MUSICAL_INSTRUMENTS"),  # NEW
    ("MUSIC_INSTRUMENTS", "Keyboards", "MUSICAL_INSTRUMENTS"),
    ("MI_DRUMS", "Drums & Percussion", "MUSICAL_INSTRUMENTS"),  # NEW
    ("MI_ORCHESTRAL", "Orchestral Strings", "MUSICAL_INSTRUMENTS"),  # not in the doc; what's left of Strings, Brass & Percussion
    # 7. Motoring
    ("AUTOMOTIVE", "Motoring", None),
    ("CARS", "Cars", "AUTOMOTIVE"),
    ("MOTORCYCLES", "Motorcycles, Mopeds & Scooters", "AUTOMOTIVE"),
    ("NAUTICAL", "Boats & Nautical", "AUTOMOTIVE"),
    ("TRANSPORTATION_AVIATION_AIRLINES", "Aviation", "AUTOMOTIVE"),
    ("TRANSPORTATION_RAILROADIANA", "Rail", "AUTOMOTIVE"),
    # Split 12/20 (scripts/split-parts-automobilia.py): Automobilia by type; parts under Cars and Motorcycles.
    ("AUTOMOTIVE_AUTOMOBILIA", "Automobilia", "AUTOMOTIVE"),
    ("AUTOMOBILIA_PLATES", "License Plates & Toppers", "AUTOMOTIVE_AUTOMOBILIA"),
    ("AUTOMOBILIA_LITERATURE", "Brochures, Manuals & Books", "AUTOMOTIVE_AUTOMOBILIA"),
    ("AUTOMOBILIA_MASCOTS", "Hood Ornaments & Mascots", "AUTOMOTIVE_AUTOMOBILIA"),
    ("AUTOMOBILIA_BADGES", "Badges & Emblems", "AUTOMOTIVE_AUTOMOBILIA"),
    ("AUTOMOBILIA_DEALER", "Dealer Items & Advertising", "AUTOMOTIVE_AUTOMOBILIA"),
    ("AUTOMOBILIA_ART", "Photos & Art", "AUTOMOTIVE_AUTOMOBILIA"),
    ("AUTOMOBILIA_GIFTS", "Clubs, Clocks & Gifts", "AUTOMOTIVE_AUTOMOBILIA"),
    ("AUTOMOBILIA_MODELS", "Promo & Styling Models", "AUTOMOTIVE_AUTOMOBILIA"),
    ("CARS_PARTS", "Car Parts", "CARS"),
    ("CARS_PARTS_LIGHTING", "Lighting", "CARS_PARTS"),
    ("CARS_PARTS_WHEELS", "Wheels, Hubcaps & Tires", "CARS_PARTS"),
    ("CARS_PARTS_ENGINE", "Engine & Mechanical", "CARS_PARTS"),
    ("CARS_PARTS_BODY", "Body & Trim", "CARS_PARTS"),
    ("CARS_PARTS_INTERIOR", "Dash, Gauges & Interior", "CARS_PARTS"),
    ("MOTORCYCLES_PARTS", "Motorcycle Parts", "MOTORCYCLES"),
    ("PETROLIANA", "Petroliana", "AUTOMOTIVE"),
    ("PETROLIANA_PUMPS_GLOBES", "Pumps & Globes", "PETROLIANA"),
    # 8. Records
    ("MUSIC_RECORDS", "Records", None),
    ("MUSIC_RECORDS_ROCK_POP", "Rock", "MUSIC_RECORDS"),
    ("MUSIC_RECORDS_JAZZ", "Jazz", "MUSIC_RECORDS"),
    ("MUSIC_RECORDS_SOUL_FUNK_R_B", "Soul & Funk", "MUSIC_RECORDS"),
    ("RECORDS_BLUES", "Blues", "MUSIC_RECORDS"),  # NEW
    ("RECORDS_COUNTRY_FOLK", "Country & Folk", "MUSIC_RECORDS"),  # NEW
    ("RECORDS_HIP_HOP", "Hip Hop", "MUSIC_RECORDS"),  # NEW
    ("MUSIC_RECORDS_ELECTRONIC_DANCE", "Electronic", "MUSIC_RECORDS"),
    ("RECORDS_CLASSICAL", "Classical", "MUSIC_RECORDS"),  # NEW
    ("RECORDS_SOUNDTRACKS", "Soundtracks", "MUSIC_RECORDS"),  # NEW
    ("MUSIC_RECORDS_REGGAE_SKA", "World", "MUSIC_RECORDS"),  # Reggae & Ska folds into World
    ("RECORDS_MEMORABILIA", "Music Memorabilia", "MUSIC_RECORDS"),  # NEW
    # 9. Toys & Games
    ("GAMES_TOYS", "Toys & Games", None),
    ("TOYS_TIN_WINDUP", "Tin & Wind-up", "GAMES_TOYS"),  # NEW
    ("GAMES_TOYS_DIECAST_MODEL_VEHICLES", "Die-cast & Models", "GAMES_TOYS"),
    ("TOYS_BANKS", "Banks", "GAMES_TOYS"),  # NEW
    ("TOYS_PEDAL_CARS", "Pedal Cars", "GAMES_TOYS"),  # NEW
    ("TOYS_CAP_GUNS_WESTERN", "Cap Guns & Western", "GAMES_TOYS"),  # NEW
    ("GAMES_TOYS_RPG", "Board Games", "GAMES_TOYS"),  # Tabletop & RPG widens to Board Games
    ("ARCADE_PINBALL", "Pinball & Arcade", "GAMES_TOYS"),
    ("VIDEO_GAMES", "Video Games & Consoles", "GAMES_TOYS"),
    ("GAMES_TOYS_ACTION_FIGURES", "Action Figures", "GAMES_TOYS"),  # not in the doc; kept
    ("GAMES_TOYS_DOLLS_BEARS", "Dolls & Bears", "GAMES_TOYS"),  # not in the doc; kept
    # 10. Clothing & Jewelry
    ("CLOTHING_FASHION", "Clothing & Jewelry", None),
    ("CLOTHING_MENS", "Men’s", "CLOTHING_FASHION"),  # NEW
    ("CLOTHING_WOMENS", "Women’s", "CLOTHING_FASHION"),  # NEW
    ("CLOTHING_UNISEX", "Unisex", "CLOTHING_FASHION"),  # NEW
    ("CLOTHING_CHILDRENS", "Children’s", "CLOTHING_FASHION"),  # NEW
    ("JEWELRY", "Jewelry", "CLOTHING_FASHION"),
    ("JEWELRY_RINGS", "Rings", "JEWELRY"),
    ("CLOTHING_FOOTWEAR", "Footwear", "CLOTHING_FASHION"),  # NEW 12/20
    ("CLOTHING_FOOTWEAR_SNEAKERS", "Sneakers", "CLOTHING_FOOTWEAR"),  # NEW 12/20: secondary market only (src/lib/sneakers.ts)
    ("CLOTHING_BAGS_ACCESSORIES", "Bags & Accessories", "CLOTHING_FASHION"),  # NEW
    # 11. Tools
    ("GARAGE_TOOLS", "Tools", None),
    ("TOOLS_PLANES", "Hand Planes", "GARAGE_TOOLS"),  # NEW
    ("TOOLS_SAWS", "Saws", "GARAGE_TOOLS"),  # NEW
    ("TOOLS_BRACES_DRILLS", "Braces & Drills", "GARAGE_TOOLS"),  # NEW
    ("TOOLS_MEASURING", "Measuring & Layout", "GARAGE_TOOLS"),  # NEW
    ("TOOLS_AXES_EDGE", "Axes & Edge Tools", "GARAGE_TOOLS"),  # NEW
    ("TOOLS_MACHINIST", "Machinist", "GARAGE_TOOLS"),  # NEW
    ("TOOLS_CHESTS", "Tool Chests", "GARAGE_TOOLS"),  # NEW
    ("TOOLS_CATALOGS", "Catalogs", "GARAGE_TOOLS"),  # NEW
    # 12. Militaria
    ("MILITARIA", "Militaria", None),
    ("MILITARIA_UNIFORMS", "Uniforms & Flight Jackets", "MILITARIA"),  # NEW
    ("MILITARIA_HELMETS", "Helmets", "MILITARIA"),  # NEW
    ("MILITARIA_WWII_MEDALS_INSIGNIA", "Medals & Insignia", "MILITARIA"),
    ("MILITARIA_WWII_FIELD_GEAR", "Field Gear", "MILITARIA"),
    ("MILITARIA_DOCUMENTS", "Documents", "MILITARIA"),  # NEW
    # 13. Science & Technology
    ("SCIENCE_TECHNOLOGY", "Science & Technology", None),
    ("SCIENTIFIC_INSTRUMENTS", "Scientific Instruments", "SCIENCE_TECHNOLOGY"),
    ("SCIENCE_MEDICAL", "Medical", "SCIENCE_TECHNOLOGY"),  # NEW
    ("SCIENCE_CALCULATORS", "Calculators & Computing", "SCIENCE_TECHNOLOGY"),
    ("SPACE", "Space & NASA", "SCIENCE_TECHNOLOGY"),
    ("SCIENCE_NAVIGATION", "Navigation", "SCIENCE_TECHNOLOGY"),  # NEW
    # 14. Sports
    ("SPORTS", "Sports", None),
    ("SPORTS_GOLF", "Golf", "SPORTS"),  # NEW
    ("SPORTS_BASEBALL", "Baseball", "SPORTS"),  # NEW
    ("SPORTS_CYCLING", "Cycling", "SPORTS"),
    ("SPORTS_CYCLING_VINTAGE_BICYCLES", "Bicycles", "SPORTS_CYCLING"),  # Chris 12/20: out of Motoring
    ("SPORTS_FISHING", "Fishing & Hunting", "SPORTS"),
    ("SPORTS_BOXING", "Boxing", "SPORTS"),  # NEW
    ("AUTOMOTIVE_MOTORSPORT", "Motorsport Memorabilia", "SPORTS"),
    # 15. Photography
    ("PHOTOGRAPHY", "Photography", None),  # NEW
    ("CAMERAS", "Cameras", "PHOTOGRAPHY"),  # makers below stay
    ("PHOTO_LENSES", "Lenses", "PHOTOGRAPHY"),  # NEW
    ("PHOTO_MOVIE_CAMERAS", "Movie Cameras", "PHOTOGRAPHY"),  # NEW
    ("PHOTO_FILM", "Film", "PHOTOGRAPHY"),  # NEW
    ("PHOTO_DARKROOM", "Darkroom", "PHOTOGRAPHY"),  # NEW
    # 16. Electronics
    ("ELECTRONICS", "Electronics", None),  # NEW
    ("MUSIC_HIFI", "Hi-Fi & Audio", "ELECTRONICS"),
    ("ELECTRONICS_RADIOS", "Radios", "ELECTRONICS"),  # NEW
    ("ELECTRONICS_TV_VIDEO", "TV & Video", "ELECTRONICS"),  # NEW
    ("ELECTRONICS_TAPE", "Tape & Reel", "ELECTRONICS"),  # NEW
    ("ELECTRONICS_TELEPHONES", "Telephones", "ELECTRONICS"),  # NEW
]

# One line under each parent on /categories (most parents had none, and renamed ones described the old scope).
BLURB = {
    "HOME_DECOR": "Furniture, lighting, ceramics, glass, silver and the things that make a room.",
    "ART": "Paintings, prints, sculpture, photographs and posters.",
    "BOOKS_PAPER": "Rare books, maps and globes, comics, ephemera and autographs.",
    "COLLECTIBLES": "Tiki, pens, shaving, knives, coins, signs, film and natural history.",
    "WATCHES_CLOCKS": "Wristwatches by maker, pocket watches and clocks.",
    "MUSICAL_INSTRUMENTS": "Guitars, basses, amps, keyboards, drums and everything else you play.",
    "AUTOMOTIVE": "Cars, motorcycles, scooters, boats, aviation, rail, parts and petroliana.",
    "MUSIC_RECORDS": "Records by genre, and music memorabilia.",
    "GAMES_TOYS": "Tin toys, die-cast, banks, board games, pinball and video games.",
    "CLOTHING_FASHION": "Vintage clothing for men, women and children, jewelry, bags and accessories.",
    "GARAGE_TOOLS": "Planes, saws, braces, measuring and edge tools, machinist tools and chests.",
    "MILITARIA": "Uniforms, flight jackets, helmets, medals, field gear and documents.",
    "SCIENCE_TECHNOLOGY": "Scientific and medical instruments, calculators, space and navigation.",
    "SPORTS": "Cycling, fishing and hunting, motorsport memorabilia and other sporting collectibles.",
    "PHOTOGRAPHY": "Cameras and lenses by maker, movie cameras and film.",
    "ELECTRONICS": "Hi-fi, radios, TV and video, and tape machines.",
    "CURIOSITIES": "True one-offs: odd, wonderful things with no other home.",
}

# Retired categories: their finds go through the rules for their family first, then here.
RETIRE = {
    # Filters, not categories (era, country, conflict, material, style).
    "MUSIC_RECORDS_ROCK_POP_1960S": "MUSIC_RECORDS_ROCK_POP",
    "MUSIC_RECORDS_ROCK_POP_1970S": "MUSIC_RECORDS_ROCK_POP",
    "MUSIC_RECORDS_ROCK_POP_1980S": "MUSIC_RECORDS_ROCK_POP",
    "CERAMICS_BRITISH_PORCELAIN_POTTERY": "CERAMICS",
    "CERAMICS_CHINESE_CERAMICS": "CERAMICS",
    "CERAMICS_JAPANESE_CERAMICS": "CERAMICS",
    "CERAMICS_SCANDINAVIAN_CERAMICS": "CERAMICS",
    "CERAMICS_SONG_DYNASTIES": "CERAMICS",
    "CERAMICS_STAFFORDSHIRE": "CERAMICS",  # a maker, but 6 finds
    "COINS_CURRENCY_AUSTRALIA": "COINS_CURRENCY_COINS",
    "COINS_CURRENCY_LOWER_CANADA": "COINS_CURRENCY_TOKENS_MEDALS",
    "MILITARIA_WWI": "MILITARIA",
    "MILITARIA_WWII": "MILITARIA",
    "SILVER_METALWARE_COPPER_BRASS_IRON": "SILVER_METALWARE",
    "SILVER_METALWARE_STERLING_SOLID_SILVER": "SILVER_METALWARE",
    "ATOMIC_AGE": "HOME_DECOR_DECORATIVE_OBJECTS",  # becomes the Atomic Age style chip
    "ART_ASIAN_ART": "ART",
    # Folded into a v2 sub.
    "ART_DRAWINGS": "ART_PRINTS",
    "BOOKS_PAPER_AUTOGRAPHS_MANUSCRIPTS": "BOOKS_PAPER_EPHEMERA",
    "POSTERS_ADVERTISING_FOOD_DRINK": "POSTERS_ADVERTISING",
    "HOME_DECOR_MIRRORS": "HOME_DECOR_DECORATIVE_OBJECTS",
    "HOME_DECOR_CAST_IRON": "HOME_DECOR_KITCHENALIA",
    "DESIGN_TABLEWARE": "HOME_DECOR_DECORATIVE_OBJECTS",
    "SPORTS_CYCLING_COMPONENTS": "SPORTS_CYCLING_VINTAGE_BICYCLES",
    "MUSIC_HIFI_PIONEER": "MUSIC_HIFI",
    "GARAGE_TOOLS_HAND_TOOLS": "GARAGE_TOOLS",
    "CLOTHING_FASHION_KIMONO_ASIAN_DRESS": "CLOTHING_WOMENS",
    "CLOTHING_FASHION_SPORTS_TEAM_APPAREL": "CLOTHING_UNISEX",
    "CLOTHING_FASHION_TOPS_KNITWEAR": "CLOTHING_UNISEX",
    "CLOTHING_FASHION_WORKWEAR_DENIM": "CLOTHING_UNISEX",
    "TRANSPORTATION": "AUTOMOTIVE",
    "CAMERAS_ZEISS_IKON": "CAMERAS",  # 5 finds
    "CAMERAS_VOIGTL_NDER": "CAMERAS",  # 9 finds
    "CAMERAS_ROLLEI": "CAMERAS",  # 14 finds
}

# ---- Word rules, tried in order inside a family. First match wins.
R = {
    "WATCHES": [("WATCHES_POCKET", W(r"pocket ?watch", r"hunter case", r"half hunter", r"open face", r"fob watch", r"railroad grade"))],
    "CLOCKS_INSTRUMENTS": [
        ("CLOCKS_MYSTERY_AUTOMATON", W(r"mystery clock", r"automaton")),
        ("CLOCKS_TALL_CASE", W(r"tall ?case", r"long ?case", r"grandfather", r"grandmother clock")),
        ("CLOCKS_WALL", W(r"wall clock", r"regulator", r"banjo clock", r"school ?house", r"cuckoo", r"station clock", r"wall-mounted")),
        ("CLOCKS_MANTEL", W(r"mantel", r"mantle", r"bracket clock", r"carriage clock", r"shelf clock", r"desk clock", r"table clock")),
    ],
    "MUSICAL_INSTRUMENTS": [
        ("MI_AMPS", W(r"amp", r"amplifier", r"combo", r"bass \d{2,3}", r"head")),
        ("MI_BASSES", W(r"bass guitar", r"precision bass", r"jazz bass", r"p-bass", r"j-bass", r"bass(?! drum| amp| cabinet|man| clarinet| trombone| saxophone)", r"4003", r"4001")),
        ("MI_FOLK", W(r"banjo", r"mandolin", r"ukulele", r"uke", r"mandola", r"bouzouki")),
        ("MI_DRUMS", W(r"drums?", r"snare", r"cymbals?", r"percussion", r"xylophone", r"vibraphone", r"marimba", r"tambourine", r"conga", r"bongos?")),
        ("MI_BRASS_WOODWIND", W(r"trumpet", r"trombone", r"saxophone", r"sax", r"clarinet", r"flute", r"cornet", r"flugelhorn", r"french horn", r"tuba", r"oboe", r"bassoon", r"euphonium", r"piccolo", r"harmonica", r"bugle")),
        ("MUSIC_INSTRUMENTS", W(r"piano", r"organ", r"synth\w*", r"rhodes", r"wurlitzer", r"clavinet", r"mellotron", r"harpsichord", r"moog", r"keyboard")),
        ("MI_AMPS", W(r"amp", r"amplifier", r"combo", r"fuzz", r"pedal", r"effects?", r"reverb unit", r"echoplex", r"cabinet")),
    ],
    "MUSIC_RECORDS": [
        ("RECORDS_MEMORABILIA", W(r"signed", r"autograph\w*", r"tour (book|program|programme)", r"programme", r"concert program", r"backstage", r"gold record", r"riaa", r"award")),
        ("RECORDS_SOUNDTRACKS", W(r"soundtrack", r"o\.?s\.?t\.?", r"original motion picture", r"original cast", r"score")),
        ("RECORDS_CLASSICAL", W(r"symphony", r"concerto", r"sonata", r"beethoven", r"mozart", r"bach", r"chopin", r"orchestra", r"philharmonic", r"opera", r"classical")),
        ("RECORDS_BLUES", W(r"blues", r"muddy waters", r"howlin'? wolf", r"b\.? ?b\.? king", r"john lee hooker", r"robert johnson", r"lightnin'? hopkins")),
        ("RECORDS_COUNTRY_FOLK", W(r"country", r"folk", r"bluegrass", r"johnny cash", r"hank williams", r"dolly parton", r"willie nelson", r"bob dylan", r"patsy cline", r"woody guthrie")),
        ("RECORDS_HIP_HOP", W(r"hip[- ]?hop", r"rap", r"run[- ]d\.?m\.?c\.?", r"public enemy", r"wu[- ]tang", r"beastie boys", r"n\.?w\.?a\.?", r"de la soul", r"a tribe called quest")),
        ("MUSIC_RECORDS_REGGAE_SKA", W(r"reggae", r"ska", r"dub", r"afrobeat", r"fela", r"bossa nova", r"calypso", r"highlife", r"latin", r"salsa")),
    ],
    "GAMES_TOYS": [
        ("TOYS_PEDAL_CARS", W(r"pedal car", r"pedal plane", r"pedal tractor")),
        ("TOYS_CAP_GUNS_WESTERN", W(r"cap (gun|pistol|rifle|revolver)", r"toy cap \w+", r"holster set", r"cowboy", r"western", r"hopalong", r"roy rogers", r"lone ranger", r"gene autry")),
        ("TOYS_BANKS", W(r"still bank", r"mechanical bank", r"bank")),
        ("GAMES_TOYS_RPG", W(r"board game", r"game board", r"chess", r"checkers", r"monopoly", r"backgammon", r"dominoes", r"jigsaw", r"puzzle", r"d&d", r"dungeons", r"rpg", r"card game", r"parcheesi", r"cribbage")),
        ("TOYS_TIN_WINDUP", W(r"tin", r"tinplate", r"tin litho", r"wind[- ]?up", r"clockwork", r"friction", r"battery[- ]operated", r"lithographed")),
    ],
    "GARAGE_TOOLS": [
        ("TOOLS_CATALOGS", W(r"catalog\w*", r"catalogue", r"price list", r"trade list")),
        ("TOOLS_CHESTS", W(r"tool ?chest", r"tool ?box", r"tool cabinet", r"machinist chest", r"kennedy", r"gerstner", r"chest")),
        ("TOOLS_PLANES", W(r"planes?", r"jointer", r"jack plane", r"smoothing", r"plow", r"plough", r"rabbet", r"router plane", r"spokeshave", r"moulding plane", r"molding plane", r"bedrock")),
        ("TOOLS_SAWS", W(r"saws?", r"disston", r"dovetail saw", r"backsaw", r"hacksaw")),
        ("TOOLS_BRACES_DRILLS", W(r"brace", r"drill", r"auger", r"bit set", r"bits", r"gimlet", r"breast drill", r"hand drill")),
        ("TOOLS_MACHINIST", W(r"machinist", r"lathe", r"micrometer", r"starrett", r"brown & sharpe", r"indicator", r"vise", r"vice", r"anvil", r"milling", r"tap and die", r"tap & die")),
        ("TOOLS_AXES_EDGE", W(r"axe", r"ax", r"adze", r"hatchet", r"chisels?", r"gouges?", r"draw ?knife", r"slick", r"broad ?axe", r"froe", r"scorp", r"hewing")),
        # tool words only: bare "square", "level", "gauge" and "caliper" filed skillets, glasses, reels and bike brakes here
        ("TOOLS_MEASURING", W(r"(spirit|machinist'?s?|try|combination|carpenter'?s?|framing|steel|engineer'?s?) (level|square)", r"(folding|boxwood|ivory|zig-?zag|slide|two-?foot|log) rule", r"marking gauge", r"mortise gauge", r"plumb bob", r"sliding bevel", r"t-?bevel", r"protractor", r"tape measure", r"dividers?", r"(inside|outside|spring|vernier) calli?pers?", r"theodolite", r"surveyor'?s?")),
    ],
    "MILITARIA": [
        ("MILITARIA_DOCUMENTS", W(r"photographs?", r"photo album", r"documents?", r"letters?", r"certificate", r"discharge", r"pay ?book", r"diary", r"manual", r"map", r"leaflet", r"orders")),
        ("MILITARIA_HELMETS", W(r"helmet", r"stahlhelm", r"pickelhaube", r"brodie", r"morion", r"cabasset", r"sun helmet", r"pith helmet")),
        ("MILITARIA_WWII_MEDALS_INSIGNIA", W(r"medals?", r"insignia", r"badges?", r"patch(es)?", r"wings", r"cap badge", r"order of", r"group of", r"star group", r"cross", r"gorget", r"pin", r"decoration", r"ribbon", r"trio")),
        ("MILITARIA_UNIFORMS", W(r"tunic", r"jacket", r"uniform", r"trousers", r"blouson", r"blouse", r"coat", r"greatcoat", r"shirt", r"flight suit", r"flying suit", r"peaked cap", r"cap", r"visor cap", r"side cap", r"boots", r"battledress")),
        ("MILITARIA_WWII_FIELD_GEAR", W(r"canteen", r"webbing", r"mess kit", r"mess tin", r"belt", r"pouch", r"holster", r"bayonet", r"knife", r"machete", r"entrenching", r"backpack", r"rucksack", r"compass", r"goggles", r"gas mask", r"binoculars", r"field gear", r"ammo", r"shell casing", r"trench art", r"relic", r"rudder", r"parachute")),
    ],
    "SCIENCE_TECHNOLOGY": [
        ("SCIENCE_NAVIGATION", W(r"sextant", r"octant", r"marine chronometer", r"binnacle", r"astrolabe", r"ship'?s compass", r"navigation\w*", r"station pointer", r"log line")),
        ("SCIENCE_MEDICAL", W(r"medical", r"surgical", r"surgeon'?s", r"apothecary", r"anatomical", r"anatomy", r"dental", r"pharmacy", r"pharmaceutical", r"quack", r"phrenology", r"stethoscope", r"bloodletting", r"scarificator", r"amputation", r"aspirator", r"atomizer", r"skeleton")),
        ("SCIENCE_CALCULATORS", W(r"calculator", r"slide rule", r"curta", r"adding machine", r"comptometer", r"computer", r"abacus", r"suanpan", r"arithmometer")),
        ("SPACE", W(r"nasa", r"apollo", r"astronaut", r"space shuttle", r"sputnik", r"cosmonaut", r"gemini", r"mercury capsule")),
    ],
    "SPORTS": [
        ("SPORTS_GOLF", W(r"golf", r"putter", r"niblick", r"mashie", r"cleek", r"caddie", r"gutty", r"featherie")),
        ("SPORTS_BASEBALL", W(r"baseball", r"mlb", r"yankees", r"dodgers", r"red sox", r"giants", r"cardinals", r"babe ruth", r"catcher'?s mitt", r"fielder'?s glove", r"louisville slugger")),
        ("SPORTS_BOXING", W(r"boxing", r"boxer", r"prize ?fight", r"boxing gloves", r"ali", r"heavyweight")),
        ("SPORTS_FISHING", W(r"fishing", r"lure", r"reel", r"fly rod", r"creel", r"decoy", r"hunting", r"tackle", r"heddon", r"hardy")),
        ("SPORTS_CYCLING", W(r"cycling", r"tour de france", r"bicycle", r"velo", r"campagnolo", r"jersey")),
    ],
    "PHOTOGRAPHY": [
        ("PHOTO_MOVIE_CAMERAS", W(r"cine", r"cine camera", r"movie camera", r"super ?8", r"8 ?mm", r"16 ?mm", r"bolex", r"beaulieu", r"arriflex", r"projector")),
        ("PHOTO_DARKROOM", W(r"enlarger", r"darkroom", r"developing tank", r"safelight", r"contact printer")),
        ("PHOTO_FILM", W(r"film roll", r"rolls? of film", r"expired film", r"35mm film", r"120 film", r"slide film")),
        ("PHOTO_LENSES", W(r"lens", r"lenses", r"summicron", r"summilux", r"summaron", r"elmar(it)?", r"noctilux", r"nikkor", r"takumar", r"planar", r"sonnar", r"tessar", r"biogon", r"hektor", r"canon fd", r"ltm lens", r"\d+ ?mm f ?/? ?\d")),
    ],
    "ELECTRONICS": [
        ("ELECTRONICS_TELEPHONES", W(r"telephone", r"phone", r"rotary dial", r"switchboard")),
        ("ELECTRONICS_TV_VIDEO", W(r"television", r"tv", r"vcr", r"video", r"betamax", r"laserdisc")),
        ("ELECTRONICS_TAPE", W(r"reel[- ]to[- ]reel", r"tape deck", r"tape recorder", r"cassette deck", r"revox", r"teac", r"akai", r"nagra", r"8-track")),
        ("ELECTRONICS_RADIOS", W(r"radio", r"transistor", r"tube radio", r"wireless", r"crystal set", r"catalin", r"bakelite radio")),
    ],
    "ART": [
        ("ART_PHOTOGRAPHS", W(r"photographs?", r"albumen", r"gelatin silver", r"silver gelatin", r"daguerreotype", r"tintype", r"ambrotype", r"cabinet card", r"carte de visite", r"cdv", r"platinum print", r"c-print")),
        ("ART_PRINTS_JAPANESE_WOODBLOCK", W(r"woodblock", r"ukiyo-?e", r"hiroshige", r"hokusai", r"kawase hasui", r"yoshida", r"shin hanga", r"utamaro", r"kuniyoshi")),
        ("ART_PRINTS", W(r"prints?", r"lithograph", r"etching", r"engraving", r"screenprint", r"serigraph", r"linocut", r"woodcut", r"drawing", r"watercolou?r", r"gouache", r"pastel", r"sketch", r"aquatint", r"mezzotint")),
        ("ART_PAINTINGS", W(r"painting", r"oil on", r"acrylic on", r"tempera", r"scroll", r"thangka", r"portrait", r"canvas", r"panel painting")),
        ("ART_SCULPTURE", W(r"sculpture", r"bronze", r"buddha", r"bodhisattva", r"statue", r"statuette", r"figure", r"figurine", r"bust", r"carving", r"carved", r"netsuke", r"okimono", r"guardian")),
    ],
    "POSTERS": [
        ("POSTERS_ADVERTISING_AUTOMOTIVE", W(r"grand prix", r"le mans", r"monaco", r"rally", r"racing", r"targa florio", r"mille miglia", r"indianapolis", r"sebring", r"nurburgring", r"motor show", r"car", r"automobile", r"porsche", r"ferrari")),
    ],
    "CLOTHING_FASHION": [
        ("CLOTHING_BAGS_ACCESSORIES", W(r"bag", r"handbag", r"purse", r"clutch", r"tote", r"wallet", r"belt", r"scarf", r"necktie", r"tie", r"bow tie", r"cufflinks", r"gloves", r"sunglasses", r"umbrella", r"luggage", r"suitcase")),
        ("CLOTHING_CHILDRENS", W(r"child'?s", r"children'?s", r"kids?", r"boy'?s", r"girl'?s", r"baby", r"toddler", r"infant", r"youth")),
        ("CLOTHING_MENS", W(r"men'?s", r"mens", r"gentleman'?s", r"gents?'?", r"man'?s")),
        ("CLOTHING_WOMENS", W(r"women'?s", r"womens", r"ladies'?", r"lady'?s", r"woman'?s", r"dress", r"skirt", r"blouse", r"gown", r"kimono", r"obi", r"furisode", r"haori", r"heels", r"brassiere", r"corset")),
    ],
}

# Second level by type inside each Clothing gender (only where it earns 15).
CLOTHING_TYPES = [
    ("FOOTWEAR", "Footwear", W(r"boots?", r"shoes?", r"sneakers?", r"loafers?", r"heels", r"sandals?", r"clogs?")),
    ("HATS", "Hats", W(r"hats?", r"caps?", r"fedora", r"stetson", r"beret", r"bonnet", r"helmet")),
    ("WORKWEAR", "Workwear", W(r"overalls", r"coveralls", r"chore", r"workwear", r"work jacket", r"work shirt", r"denim", r"dungarees", r"carhartt", r"duck")),
    ("DRESSES_SUITS", "Dresses & Suits", W(r"dress", r"suit", r"gown", r"kimono", r"tuxedo", r"furisode", r"obi", r"haori")),
    ("OUTERWEAR", "Outerwear", W(r"jacket", r"coat", r"parka", r"anorak", r"blazer", r"vest", r"cape", r"poncho", r"cardigan")),
    ("BOTTOMS", "Bottoms", W(r"jeans", r"trousers", r"pants", r"shorts", r"skirt", r"slacks", r"chinos")),
    ("TOPS", "Tops", W(r"shirt", r"t-shirt", r"tee", r"sweater", r"sweatshirt", r"jersey", r"knit", r"top", r"blouse", r"polo", r"hoodie", r"jumper")),
]

# Items with no type of their own (Atomic Age, Asian Art, Curiosities, retired parents) are
# tried against these, in order. Default: where RETIRE or the category says.
REHOME = [
    ("RECORDS_MEMORABILIA", W(r"(gold|silver|platinum) (disc|record)", r"disc award", r"riaa")),
    ("KNIVES", W(r"katana", r"swords?", r"tanto", r"wakizashi", r"daggers?", r"dirk", r"bowie")),
    ("CLOTHING_FASHION", W(r"kimono", r"obi", r"haori", r"tomesode", r"furisode", r"nagajuban", r"yukata", r"hanten")),
    ("ART_PRINTS_JAPANESE_WOODBLOCK", W(r"woodblock", r"ukiyo-?e", r"yokohama-e", r"shin hanga")),
    ("MILITARIA", W(r"ww ?ii", r"ww ?i", r"ww ?[12]", r"military", r"army", r"mortar", r"shell casing", r"bayonet")),
    ("ELECTRONICS_RADIOS", W(r"radio", r"transistor")),
    ("ELECTRONICS_TELEPHONES", W(r"telephone", r"rotary phone")),
    ("ELECTRONICS_TV_VIDEO", W(r"television")),
    ("CLOCKS_INSTRUMENTS", W(r"clock")),
    ("WATCHES_POCKET", W(r"pocket ?watch")),
    ("LIGHTING", W(r"lamps?", r"(pendant|wall|ceiling|flush mount|hanging|desk|floor|table) lights?", r"light fixture", r"lighting", r"chandelier", r"sconce", r"lantern", r"pendant light", r"spotlight")),
    ("FURNITURE", W(r"chairs?", r"sofa", r"settee", r"stool", r"bench", r"table", r"desk", r"cabinet", r"credenza", r"sideboard", r"bookcase", r"dresser", r"chest of drawers", r"armoire", r"bureau", r"daybed", r"campaign chest", r"vitrine", r"commode", r"wardrobe")),
    ("DESIGN_TABLEWARE_BARWARE", W(r"cocktail", r"decanter", r"ice bucket", r"bar cart", r"barware", r"shaker", r"martini", r"whiskey", r"whisky", r"bar set", r"corkscrew", r"siphon", r"glasses", r"tumblers?", r"highballs?", r"old fashion\w*", r"goblets?")),
    ("DESIGN_GLASS", W(r"glass(?!es)", r"murano", r"venini", r"crystal", r"lalique")),
    ("ART_SCULPTURE", W(r"sculpture", r"statue", r"bust", r"buddha")),
    ("SCIENCE_CALCULATORS", W(r"abacus", r"suanpan", r"slide rule", r"calculator", r"adding machine")),
    ("CERAMICS", W(r"ceramic", r"porcelain", r"pottery", r"stoneware", r"earthenware", r"vase", r"jar", r"bowl", r"celadon", r"satsuma", r"imari", r"faience", r"majolica", r"teapot")),
    ("GARAGE_TOOLS", W(r"tools?", r"wrench", r"spanner", r"hammer", r"anvil", r"saw", r"plane", r"chisel", r"level")),
    ("SILVER_METALWARE", W(r"silver", r"pewter", r"brass", r"copper", r"bronze tray", r"tray", r"candlestick", r"cloisonne", r"cloisonné")),
    ("TRIBAL_ART", W(r"masks?", r"totem", r"fetish")),
    ("TOYS_TIN_WINDUP", W(r"robot", r"ray gun", r"space gun", r"wind[- ]?up", r"tin toy")),
    ("GAMES_TOYS", W(r"toy", r"doll", r"game")),
    ("ART_PAINTINGS", W(r"painting", r"oil on")),
    ("ART_PRINTS", W(r"print", r"lithograph", r"etching", r"engraving")),
    ("ART_PHOTOGRAPHS", W(r"photograph", r"daguerreotype", r"tintype")),
    ("SCIENCE_MEDICAL", W(r"apothecary", r"anatomical", r"medical", r"surgical")),
    ("SCIENTIFIC_INSTRUMENTS", W(r"microscope", r"telescope", r"barometer", r"thermometer", r"theodolite", r"instrument")),
    ("SCIENCE_NAVIGATION", W(r"sextant", r"octant", r"binnacle")),
    ("SIGNS", W(r"sign", r"neon")),
    ("TRANSPORTATION_RAILROADIANA", W(r"railway", r"railroad", r"locomotive")),
    ("NAUTICAL", W(r"ship", r"nautical", r"maritime", r"porthole", r"diving helmet", r"boat")),
    ("TRANSPORTATION_AVIATION_AIRLINES", W(r"aircraft", r"airplane", r"aeroplane", r"propeller", r"airline", r"aviation")),
    ("CARS", W(r"^(19|20)\d\d\s+\w+.*(coupe|roadster|sedan|saloon|tourer|convertible|spider|spyder)")),
    ("DESIGN_TEXTILES", W(r"rug", r"carpet", r"textile", r"tapestry", r"quilt", r"blanket", r"kilim")),
    ("HOME_DECOR_KITCHENALIA", W(r"kitchen", r"mold", r"mould", r"egg beater", r"rolling pin", r"coffee grinder", r"skillet", r"cast iron pan")),
    ("RARE_BOOKS", W(r"book", r"first edition")),
    ("BOOKS_PAPER_EPHEMERA", W(r"postcard", r"ephemera", r"letter", r"manuscript", r"menu", r"ticket")),
    ("NATURAL_HISTORY", W(r"fossil", r"mineral", r"meteorite", r"skull", r"shell", r"specimen", r"taxidermy", r"antler", r"horn")),
    ("HOME_DECOR_DECORATIVE_OBJECTS", W(r"mirrors?", r"lacquer\w*", r"tea caddy", r"natsume", r"coat ?rack", r"magazine rack", r"planters?", r"plant stand", r"jade", r"snuff bottle", r"incense", r"screen", r"box", r"vessel", r"ornament", r"plaque")),
]

# Which families' rules apply to items whose old category sat in a given part of the tree.
FAMILY_OF_RULES = {
    "WATCHES": "WATCHES", "CLOCKS_INSTRUMENTS": "CLOCKS_INSTRUMENTS",
    "MUSICAL_INSTRUMENTS": "MUSICAL_INSTRUMENTS", "MUSIC_RECORDS": "MUSIC_RECORDS",
    "GAMES_TOYS": "GAMES_TOYS", "GARAGE_TOOLS": "GARAGE_TOOLS", "MILITARIA": "MILITARIA",
    "SCIENCE_TECHNOLOGY": "SCIENCE_TECHNOLOGY", "SPORTS": "SPORTS", "PHOTOGRAPHY": "PHOTOGRAPHY",
    "ELECTRONICS": "ELECTRONICS", "ART": "ART", "POSTERS": "POSTERS", "CLOTHING_FASHION": "CLOTHING_FASHION",
}
# Old categories that are already a precise type: their finds stay put, no rules.
PRECISE = {
    "GUITARS_EPIPHONE", "GUITARS_FENDER", "GUITARS_GIBSON", "GUITARS_MARTIN", "GUITARS_RICKENBACKER",
    "POSTERS_FILM", "POSTERS_ADVERTISING_AVIATION", "POSTERS_ADVERTISING_TRAVEL_PLACES", "POSTERS_ROCK",
    "POSTERS_PROPAGANDA_POLITICAL", "POSTERS_ARTS_EXHIBITIONS", "POSTERS_SPORTS", "POSTERS_ADVERTISING_AUTOMOTIVE", "POSTERS_RAIL_TRAVEL",
    "ART_PRINTS_JAPANESE_WOODBLOCK", "MUSIC_RECORDS_JAZZ", "MUSIC_RECORDS_SOUL_FUNK_R_B", "MUSIC_RECORDS_ELECTRONIC_DANCE",
    "SPORTS_FISHING", "SPACE", "SCIENCE_CALCULATORS", "SPORTS_CYCLING_VINTAGE_BICYCLES", "JEWELRY_RINGS",
    "VIDEO_GAMES", "ARCADE_PINBALL", "GAMES_TOYS_DIECAST_MODEL_VEHICLES", "GAMES_TOYS_ACTION_FIGURES",
    "MILITARIA_WWII_FIELD_GEAR", "MILITARIA_WWII_MEDALS_INSIGNIA",
}
# Where an old key's finds look for a type, when it isn't PRECISE.
RULE_FAMILY = {  # old key -> rules family
    **{k: "WATCHES" for k in ["WATCHES"]},
    "CLOCKS_INSTRUMENTS": "CLOCKS_INSTRUMENTS",
    "MUSICAL_INSTRUMENTS": "MUSICAL_INSTRUMENTS", "MI_ORCHESTRAL": "MUSICAL_INSTRUMENTS", "GUITARS": "MUSICAL_INSTRUMENTS",
    "MI_AMPS": None, "MUSIC_INSTRUMENTS": None,
    "MUSIC_RECORDS": "MUSIC_RECORDS", "MUSIC_RECORDS_ROCK_POP": "MUSIC_RECORDS", "MUSIC_RECORDS_REGGAE_SKA": None,
    "MUSIC_RECORDS_ROCK_POP_1960S": "MUSIC_RECORDS", "MUSIC_RECORDS_ROCK_POP_1970S": "MUSIC_RECORDS", "MUSIC_RECORDS_ROCK_POP_1980S": "MUSIC_RECORDS",
    "GAMES_TOYS": "GAMES_TOYS", "GAMES_TOYS_DOLLS_BEARS": None, "GAMES_TOYS_RPG": None,
    "GARAGE_TOOLS": "GARAGE_TOOLS", "GARAGE_TOOLS_HAND_TOOLS": "GARAGE_TOOLS",
    "MILITARIA": "MILITARIA", "MILITARIA_WWI": "MILITARIA", "MILITARIA_WWII": "MILITARIA",
    "SCIENCE_TECHNOLOGY": "SCIENCE_TECHNOLOGY", "SCIENTIFIC_INSTRUMENTS": "SCIENCE_TECHNOLOGY",
    "SPORTS": "SPORTS", "SPORTS_CYCLING": None,
    "CAMERAS": "PHOTOGRAPHY",
    "MUSIC_HIFI": "ELECTRONICS", "MUSIC_HIFI_PIONEER": None,
    "ART": "ART", "ART_ASIAN_ART": "ART", "ART_PRINTS": None, "ART_DRAWINGS": None, "TRIBAL_ART": None,
    "POSTERS": None, "POSTERS_ADVERTISING": "POSTERS",
    "CLOTHING_FASHION": "CLOTHING_FASHION", "CLOTHING_FASHION_KIMONO_ASIAN_DRESS": "CLOTHING_FASHION",
    "CLOTHING_FASHION_SPORTS_TEAM_APPAREL": "CLOTHING_FASHION", "CLOTHING_FASHION_TOPS_KNITWEAR": "CLOTHING_FASHION",
    "CLOTHING_FASHION_WORKWEAR_DENIM": "CLOTHING_FASHION",
}
# Old keys whose finds have no type yet: tried against REHOME (Curiosities only keeps the misses).
REHOME_FROM = {"ATOMIC_AGE", "ART_ASIAN_ART", "CURIOSITIES", "HOME_DECOR", "TRANSPORTATION", "HOME_DECOR_DECORATIVE_OBJECTS"}
# REHOME targets allowed per source (Decorative Objects only leaves for a clear type).
CAMERA_MAKERS = {"CAMERAS_ZEISS_IKON", "CAMERAS_VOIGTL_NDER", "CAMERAS_ROLLEI"}


def slugify(s):
    s = s.lower().replace("’", "").replace("'", "").replace("&", " ")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--report", default="docs/category-map-v2")
    a = ap.parse_args()
    rep = Path(a.report)
    rep.mkdir(parents=True, exist_ok=True)

    conn = psycopg.connect(os.environ["DATABASE_URL"].split("?")[0], autocommit=True)  # so conn.transaction() below is the real, committed transaction
    cur = conn.cursor()
    cats = {r[0]: {"slug": r[1], "label": r[2], "parent": r[3], "theme": r[4]} for r in cur.execute('SELECT key, slug, label, "parentKey", theme FROM "Category"')}
    tree = {k: (label, parent) for k, label, parent in TREE}
    assert len(tree) == len(TREE), "duplicate key in TREE"
    unknown = [k for k in cats if k not in tree and k not in RETIRE and not k.startswith(("WATCHES_", "CAMERAS_"))]
    # Maker and model children of Wristwatches and Cameras keep their place (WATCHES_ROLEX, CAMERAS_LEICA...).
    for k, c in cats.items():
        if k not in tree and k not in RETIRE and k.startswith(("WATCHES_", "CAMERAS_")):
            tree[k] = (c["label"], c["parent"])
    if unknown:
        raise SystemExit(f"categories with no place in v2: {unknown}")
    for k, to in RETIRE.items():
        assert to in tree, f"{k} retires into unknown {to}"
    parents = [k for k, (_, p) in tree.items() if p is None]
    assert len(parents) == 16, f"{len(parents)} parents"

    def top(k):
        while tree[k][1]:
            k = tree[k][1]
        return k

    camera_body = W(r"camera", r"in (the )?lens", r"point (&|and) shoot", r"slr", r"rangefinder", r"body", r"kit")

    def family_rules(fam, title):
        for to, rx in R.get(fam, []):
            if to == "PHOTO_LENSES" and camera_body.search(title):
                continue
            if rx.search(title):
                return to
        return None

    def place(old, title):
        """(new key, rule, clean) for one item."""
        if old in tree and old not in RULE_FAMILY and old not in REHOME_FROM and old not in RETIRE:
            return old, "same", True
        if old in PRECISE:
            return old, "same", True
        fam = RULE_FAMILY.get(old, "missing")
        if fam not in (None, "missing"):
            to = family_rules(fam, title)
            if to:
                if fam == "CLOTHING_FASHION" and old == "CLOTHING_FASHION_KIMONO_ASIAN_DRESS" and to in ("CLOTHING_MENS", "CLOTHING_CHILDRENS", "CLOTHING_BAGS_ACCESSORIES"):
                    return to, f"rule {fam}", True
                return to, f"rule {fam}", True
        if old in REHOME_FROM:
            for to, rx in REHOME:
                if rx.search(title):
                    if old == "HOME_DECOR_DECORATIVE_OBJECTS" and to in ("HOME_DECOR_DECORATIVE_OBJECTS", "SILVER_METALWARE", "CERAMICS"):
                        continue
                    if to == "CLOTHING_FASHION":
                        return family_rules("CLOTHING_FASHION", title) or "CLOTHING_WOMENS", "rehome", True
                    return family_rules(to, title) or to, "rehome", True
            default = RETIRE.get(old, old)
            return default, "rehome: no type matched", old in ("HOME_DECOR_DECORATIVE_OBJECTS",)
        if old in RETIRE:
            return RETIRE[old], "retired: default", fam in (None, "missing") or old.startswith("MUSIC_RECORDS_ROCK_POP_")
        # Old key with family rules that didn't match: it stays (a parent keeps unsorted items).
        return old, "rule: no match, stays", old not in ("GARAGE_TOOLS", "MILITARIA", "CLOCKS_INSTRUMENTS", "CLOTHING_FASHION", "SPORTS", "SCIENCE_TECHNOLOGY", "ART", "GAMES_TOYS", "MUSICAL_INSTRUMENTS", "MUSIC_RECORDS")

    finds = cur.execute('SELECT id, category, title, status FROM "Find" WHERE status <> \'REJECTED\'').fetchall()
    queued = cur.execute('SELECT id, category, title FROM "QueueItem" WHERE status = \'QUEUED\'').fetchall()
    links = cur.execute('SELECT fc."findId", fc."categoryKey", f.category, f.title FROM "FindCategory" fc JOIN "Find" f ON f.id = fc."findId"').fetchall()

    placed = {fid: place(old, title) for fid, old, title, _ in finds}
    qplaced = {qid: place(old, title) for qid, old, title in queued}

    # Clothing: a second level by type inside each gender, where it earns 15.
    GENDERS = {"CLOTHING_MENS": "Men’s", "CLOTHING_WOMENS": "Women’s", "CLOTHING_UNISEX": "Unisex", "CLOTHING_CHILDRENS": "Children’s"}
    for fid, old, title, _ in finds:
        k, why, clean = placed[fid]
        if k in GENDERS:
            for suffix, label, rx in CLOTHING_TYPES:
                if rx.search(title):
                    sub = f"{k}_{suffix}"
                    tree.setdefault(sub, (label, k))
                    placed[fid] = (sub, why + " + type", clean)
                    break
        elif k == "CLOTHING_FASHION":  # gender unknown: Unisex, by type
            placed[fid] = ("CLOTHING_UNISEX", "clothing: no gender word, Unisex", False)
            for suffix, label, rx in CLOTHING_TYPES:
                if rx.search(title):
                    tree.setdefault(f"CLOTHING_UNISEX_{suffix}", (label, "CLOTHING_UNISEX"))
                    placed[fid] = (f"CLOTHING_UNISEX_{suffix}", "clothing: no gender word, Unisex + type", False)
                    break

    # The doc's own subs stay if any find lands in them; subs this script adds on its own
    # (clothing types) need 15. An empty sub folds: the site shows empty categories as dead ends.
    doc_subs = {k for k, _, p in TREE if p}
    new_keys = {k for k in tree if k not in cats}
    short = {}
    while True:
        counts = collections.Counter(k for k, _, _ in placed.values())
        below = [k for k in new_keys if k not in short and tree[k][1] and counts[k] < (1 if k in doc_subs else MIN) and not any(tree[c][1] == k for c in tree if c not in short)]
        if not below:
            break
        for k in below:
            short[k] = counts[k]
            up = tree[k][1]
            for d in (placed, qplaced):
                for i, (kk, why, clean) in d.items():
                    if kk == k:
                        d[i] = (up, why + f" (folded: {tree[k][0]} had {counts[k]})", clean)
    for k in short:
        del tree[k]
    # The new parents always stay, even if small.
    final_keys = set(tree)

    # Second categories: follow their old key's redirect; drop if it's now the primary.
    newlinks = set()
    for fid, ck, primary, title in links:
        to = ck if ck in tree else RETIRE.get(ck)
        while to and to not in tree:
            to = tree.get(to, (None, None))[1] if to in tree else RETIRE.get(to)
        if to and fid in placed and to != placed[fid][0]:
            newlinks.add((fid, to))

    # Slugs: an unchanged label keeps its slug; a new or renamed one takes its label, parent-prefixed on a clash.
    slug_of = {}
    for k in sorted(tree, key=lambda k: (k not in cats, k)):
        label, parent = tree[k]
        if k in cats and cats[k]["label"] == label:
            s = cats[k]["slug"]
        else:
            s = slugify(label)
            if s in slug_of.values():
                s = f"{slugify(tree[parent][0])}-{s}" if parent else s
        assert s not in slug_of.values(), f"slug clash {s}"
        slug_of[k] = s
    retired = [k for k in cats if k not in tree]
    redirect = {}
    for k in retired:
        to = RETIRE.get(k) or (tree.get(k) or (None, None))[1]
        while to not in tree:
            to = RETIRE.get(to) or cats[to]["parent"]
        redirect[k] = to
    reslugged = {k: (cats[k]["slug"], slug_of[k]) for k in tree if k in cats and cats[k]["slug"] != slug_of[k]}

    # ---- Reports ---------------------------------------------------------------
    path = {}
    def path_of(k):
        if k not in path:
            label, p = tree[k]
            path[k] = f"{path_of(p)} › {label}" if p else label
        return path[k]
    approved = {fid for fid, _, _, st in finds if st == "APPROVED"}
    counts = collections.Counter(placed[f][0] for f in approved)
    sub_total = collections.Counter()
    for k, n in counts.items():
        x = k
        while x:
            sub_total[x] += n
            x = tree[x][1]
    moved = [(fid, old, title) for fid, old, title, _ in finds if placed[fid][0] != old]
    unclean = [(fid, old, placed[fid][0], placed[fid][1], title) for fid, old, title, _ in finds if not placed[fid][2] and fid in approved]

    with open(rep / "tree.md", "w") as fh:
        fh.write(f"# Category map v2: dry run\n\nApproved finds per category after the move ({len(approved)} in all). New: *. Alphabetical, as the site shows them.\n\n")
        def walk(k, depth):
            label = tree[k][0] + (" *" if k not in cats else "")
            fh.write(f"{'  ' * depth}- {label} — {sub_total[k]}" + (f" ({counts[k]} directly)" if counts[k] and any(tree[c][1] == k for c in tree) else "") + "\n")
            for c in sorted((c for c in tree if tree[c][1] == k), key=lambda c: tree[c][0].lower()):
                walk(c, depth + 1)
        for p in sorted(parents, key=lambda p: tree[p][0].lower()):
            walk(p, 0)
    with open(rep / "moves.tsv", "w") as fh:
        fh.write("id\tfrom\tto\trule\ttitle\n")
        for fid, old, title in moved:
            fh.write(f"{fid}\t{old}\t{placed[fid][0]}\t{placed[fid][1]}\t{title}\n")
    with open(rep / "unclean.tsv", "w") as fh:
        fh.write("id\tfrom\tto\twhy\ttitle\n")
        for row in sorted(unclean, key=lambda r: (r[3], r[1])):
            fh.write("\t".join(row) + "\n")
    with open(rep / "redirects.tsv", "w") as fh:
        fh.write("from_slug\tfrom_key\tto_key\tto_slug\twhy\n")
        for k in retired:
            fh.write(f"{cats[k]['slug']}\t{k}\t{redirect[k]}\t{slug_of[redirect[k]]}\tretired\n")
        for k, (o, n) in reslugged.items():
            fh.write(f"{o}\t{k}\t{k}\t{n}\trenamed\n")
    by_rule = collections.Counter(placed[f][1].split(" (folded")[0] for f in approved if placed[f][2] is False)
    summary = {
        "approved_finds": len(approved), "queued": len(queued), "moved": len(moved), "unclean": len(unclean),
        "unclean_by_reason": dict(by_rule.most_common()),
        "per_parent": {tree[p][0]: sub_total[p] for p in sorted(parents, key=lambda p: -sub_total[p])},
        "categories_before": len(cats), "categories_after": len(tree), "new": sorted(k for k in tree if k not in cats),
        "retired": {k: redirect[k] for k in retired}, "reslugged": len(reslugged),
        "new_subs_folded": {k: n for k, n in sorted(short.items())},
        "second_links": len(newlinks),
    }
    json.dump(summary, open(rep / "summary.json", "w"), indent=1, ensure_ascii=False)
    print(json.dumps({k: summary[k] for k in ("approved_finds", "moved", "unclean", "unclean_by_reason", "per_parent", "categories_before", "categories_after", "reslugged")}, indent=1, ensure_ascii=False))
    print(f"reports in {rep}")
    if not a.apply:
        print("dry run: nothing written (--apply to write)")
        return

    # ---- Apply, one transaction --------------------------------------------------
    ordered = sorted(tree, key=lambda k: path_of(k).count(" › "))
    atomic = [fid for fid, old, _, _ in finds if old == "ATOMIC_AGE"]
    with conn.transaction():
        for k in cats:
            cur.execute('UPDATE "Category" SET slug = %s WHERE key = %s', (f"tmp-{k.lower()}", k))
        for k in ordered:
            label, parent = tree[k]
            if k in cats:
                cur.execute('UPDATE "Category" SET slug = %s, label = %s, "parentKey" = %s, "sortOrder" = 0, blurb = COALESCE(%s, blurb) WHERE key = %s',
                            (slug_of[k], label, parent, BLURB.get(k), k))
            else:
                cur.execute('INSERT INTO "Category" (key, slug, label, "parentKey", "sortOrder", blurb, "createdByName") VALUES (%s, %s, %s, %s, 0, %s, %s)',
                            (k, slug_of[k], label, parent, BLURB.get(k, ""), "category-map-v2.py"))
        for fid, old, title, _ in finds:
            k, why, _ = placed[fid]
            if k != old:
                cur.execute('UPDATE "Find" SET category = %s, subcategories = %s WHERE id = %s', (k, [], fid))
                cur.execute('INSERT INTO "FindMove" (id, "findId", "fromKey", "toKey", "alsoIn", rule, batch) VALUES (gen_random_uuid()::text, %s, %s, %s, %s, %s, %s)',
                            (fid, old, k, [], why, BATCH))
        for fid in atomic:
            cur.execute('UPDATE "Find" SET styles = array_append(styles, \'atomic-age\') WHERE id = %s AND NOT (\'atomic-age\' = ANY(styles))', (fid,))
        cur.execute('DELETE FROM "FindCategory" WHERE "categoryKey" = ANY(%s)', (retired,))
        for fid, to in newlinks:
            cur.execute('INSERT INTO "FindCategory" ("findId", "categoryKey", origin, rule) VALUES (%s, %s, \'AUTOMATED\', %s) ON CONFLICT DO NOTHING', (fid, to, BATCH))
        cur.execute('DELETE FROM "FindCategory" fc USING "Find" f WHERE f.id = fc."findId" AND f.category = fc."categoryKey"')
        for qid, (k, _, _) in qplaced.items():
            cur.execute('UPDATE "QueueItem" SET category = %s, subcategories = %s WHERE id = %s', (k, [], qid))
        for k in retired:
            to = redirect[k]
            cur.execute('UPDATE "Find" SET category = %s WHERE category = %s', (to, k))  # rejected finds
            cur.execute('UPDATE "QueueItem" SET category = %s WHERE category = %s', (to, k))
            cur.execute('UPDATE "SavedSearch" SET category = %s WHERE category = %s', (to, k))
            for t in ("FavoriteCategory", "MutedCategory"):
                cur.execute(f'INSERT INTO "{t}" ("userId", "categoryKey") SELECT "userId", %s FROM "{t}" WHERE "categoryKey" = %s ON CONFLICT DO NOTHING', (to, k))
                cur.execute(f'DELETE FROM "{t}" WHERE "categoryKey" = %s', (k,))
            cur.execute('UPDATE "CategoryModel" m SET "categoryKey" = %s WHERE "categoryKey" = %s AND NOT EXISTS (SELECT 1 FROM "CategoryModel" n WHERE n."categoryKey" = %s AND n.slug = m.slug)', (to, k, to))
            cur.execute('DELETE FROM "CategoryModel" WHERE "categoryKey" = %s', (k,))
            cur.execute('UPDATE "CategorySuggestion" SET "categoryKey" = %s WHERE "categoryKey" = %s', (to, k))
            cur.execute('UPDATE "CategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (to, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "targetKey" = %s WHERE "targetKey" = %s', (to, k))
            cur.execute('UPDATE "UserCategorySuggestion" SET "parentKey" = %s WHERE "parentKey" = %s', (to, k))
            th = cats[k]["theme"]
            cur.execute('UPDATE "Category" SET theme = NULL WHERE key = %s', (k,))
            if th:
                cur.execute('UPDATE "Category" SET theme = %s WHERE key = %s AND theme IS NULL AND NOT EXISTS (SELECT 1 FROM "Category" WHERE theme = %s)', (th, to, th))
            cur.execute('UPDATE "CategoryRedirect" SET "toKey" = %s WHERE "toKey" = %s', (to, k))
            cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO UPDATE SET "toKey" = EXCLUDED."toKey", batch = EXCLUDED.batch',
                        (cats[k]["slug"], k, to, BATCH))
        for k, (old_slug, _) in reslugged.items():
            cur.execute('INSERT INTO "CategoryRedirect" ("fromSlug", "fromKey", "toKey", batch) VALUES (%s, %s, %s, %s) ON CONFLICT ("fromSlug") DO UPDATE SET "toKey" = EXCLUDED."toKey", batch = EXCLUDED.batch',
                        (old_slug, k, k, BATCH))
        # A live category's own slug must never redirect away.
        cur.execute('DELETE FROM "CategoryRedirect" r USING "Category" c WHERE r."fromSlug" = c.slug')
        cur.execute('DELETE FROM "Category" WHERE key = ANY(%s)', (retired,))
        cur.execute('INSERT INTO "CategoryLog" (id, action, "categoryKey", detail, "actorName") VALUES (gen_random_uuid()::text, \'APPLY_TREE\', NULL, %s, \'category-map-v2.py\')',
                    (json.dumps({**summary, "batch": BATCH}, ensure_ascii=False),))
    print("applied")


if __name__ == "__main__":
    main()
