/**
 * Where a find that would otherwise land in Curiosities really belongs.
 * The finder's "focus" batches send a theme but no category, and the keyword
 * rules in config/import-finds.json miss most of them, so they used to pile up
 * in Curiosities until someone sorted them by hand. Ordered rules, first match
 * wins: a rule needs its `shop` (regex on the shop name) and/or its `title`
 * (regex on the title) to match, and `not` vetoes it. Only existing categories
 * are used; nothing here creates, merges or rolls up a category.
 * Shared by scripts/refile-curiosities.ts (the one-off) and the importer.
 */
export type CRule = { id: string; to: string; shop?: RegExp; title?: RegExp; not?: RegExp };

const R = (id: string, to: string, o: { shop?: RegExp; title?: RegExp; not?: RegExp }): CRule => ({ id, to, ...o });
const i = (s: string) => new RegExp(s, "i");

const TOOL_SHOPS = i("^(bench & chisel|michael rouillard antique tools|the vintage tool shoppe|falcon-wood old tools|fine tool journal store|jim bode tools|ted dawson antique tools|the antique tool source|tool bazaar|tool exchange( australia)?|tooltique|vintage vials|vinty|oldtools\\.co\\.uk|olde trade tools)$");
const MIL_SHOPS = i("^(fitzkee militaria|militaria 1911|doughboy military collectables|expedition antiques|legacy collectibles|epic artifacts|griffin militaria|chasing militaria|damn yankee militaria|international military antiques|british military badges|liverpool medals|stephen wheeler medals|collectors firearms|black swan antique|the militaria shop|gettysburg museum of history)$");
const MAP_SHOPS = i("^(altea gallery|carta historica|neatline antique maps|mostly maps|geographicus|antique maps and prints|antique print & map room)$");
const CYCLE_SHOPS = i("^(baxter cycle|bennett motor sales|morrie's place( cycle)?)$");
const CAR_SHOPS = i("^(aventura motors|motoring investments|hagerty marketplace)$");
const FURN_SHOPS = i("^(mod city mad|mid century mobler|furnish me vintage|vintage supply store|grandview mercantile|vintage modern revival|garden court antiques|troc leuven|the design ark|rarify|morentz|antiques to buy|merchant and found|chairish|1stdibs|the apartment|urban americana|rex haus|loppis|southwest spirit antiques|americas attic)$");
const CERAMIC_SHOPS = i("^(that retro piece|windsor vintage|molna vintage|the vintage hub|bungalowbill|deco daze( antiques)?|dEN los angeles|cynthia findlay antiques|divine style french antiques|hamel20)$");
const TIKI_SHOPS = i("^(hot rod tiki vintage|the tiki hunter|adventure room|ethel 20th century living|the cary collection)$");

export const CURIOSITIES_RULES: CRule[] = [
  // Cars and motorcycles
  R("motorcycle shops: Triumph", "MOTORCYCLES_TRIUMPH", { shop: CYCLE_SHOPS, title: i("\\btriumph\\b") }),
  R("motorcycle shops: Honda", "MOTORCYCLES_HONDA", { shop: CYCLE_SHOPS, title: i("\\bhonda\\b") }),
  R("motorcycle shops: BSA", "MOTORCYCLES_BSA", { shop: CYCLE_SHOPS, title: i("\\bbsa\\b") }),
  R("motorcycle shops", "MOTORCYCLES", { shop: CYCLE_SHOPS }),
  R("car dealers: Porsche", "CARS_PORSCHE", { shop: CAR_SHOPS, title: i("porsche") }),
  R("car dealers: Ford", "CARS_FORD", { shop: CAR_SHOPS, title: i("\\bford\\b|mustang|thunderbird") }),
  R("car dealers: Chevrolet", "CARS_CHEVROLET", { shop: CAR_SHOPS, title: i("chevrolet|corvette|camaro") }),
  R("car dealers", "CARS", { shop: CAR_SHOPS }),
  R("car: Mercedes", "CARS", { title: i("^(19\\d\\d\\s+)?mercedes(-benz)?\\s+\\d{3}\\s*(sl|se|s)\\b|mercedes-benz \\d{3}sl") }),
  R("Ferrari body fragment", "CARS_PARTS_BODY", { title: i("ferrari.*(fender|bumper|hood|door)\\b.*(fragment|panel)?|fender fragment") }),
  R("mascots", "AUTOMOBILIA_MASCOTS", { title: i("\\bmascot\\b|hood ornament") }),
  R("petrol signs", "PETROLIANA_SIGNS", { shop: i("^(automobilia-uk|automobilia magpie|mignoli milano|inside the motorsport)$"), title: i("\\b(bp|shell|national benzole|pratts|duckhams|agip|esso|mobil|texaco|castrol|gulf)\\b"), not: i("lightbox") }),
  R("tyre and marque signs", "AUTOMOBILIA_DEALER", { shop: i("^(automobilia-uk|automobilia magpie|inside the motorsport|mignoli milano)$"), title: i("sign|lightbox|michelin|thermometer|enamel") }),
  R("oil cans and drums", "PETROLIANA_OIL_CANS", { shop: i("^(antique mystique|david calleja trading|grumps garage|modern2historic|industrial artifacts|mantiques|flying tiger antiques)$"), title: i("\\b(oil|grease|lubricant|lube|gallon|drum|tin)\\b"), not: i("pin|jacket|paperweight|pumpjack|derrick|receipt|register") }),
  R("pump globes", "PETROLIANA_PUMPS_GLOBES", { title: i("gas pump|pump globe|globe with lenses") }),
  R("petroliana pins and badges", "PETROLIANA_BADGES", { shop: i("^(antique mystique|flying tiger antiques|rhodons collectables)$"), title: i("\\bpin\\b|badge|paperweight") }),
  R("car emblems", "AUTOMOBILIA_BADGES", { shop: i("^(grumps garage|cycle warehouse|vintage white antiques|the vintage motorco)$"), title: i("emblem|medallion|badge|patch") }),
  R("car literature", "AUTOMOBILIA_LITERATURE", { title: i("(sales|showroom|dealer'?s?).*(catalog|catalogue|folder|brochure)|sales catalog|press (photo|introduction|kit)|postcard.*(ferrari|factory)") }),
  R("marque gifts", "AUTOMOBILIA_GIFTS", { shop: i("^(sir jack's|baroli automobilia)$") }),
  R("automotive shop tools", "TOOLS_AUTOMOTIVE", { shop: i("^grumps garage$"), title: i("belt|length finder|tool") }),
  R("race-worn", "AUTOMOTIVE_MOTORSPORT_HELMETS_RACE_WORN", { title: i("helmet") , shop: i("^(hof collection|motorsport collectors|500 legends)$") }),
  R("race-used suits", "AUTOMOTIVE_MOTORSPORT", { shop: i("^(500 legends|motorsport collectors)$") }),
  R("motoring posters", "POSTERS_ADVERTISING_AUTOMOTIVE", { shop: i("^affiche passion$") }),
  // Toys
  R("Star Wars, He-Man and 1980s figures", "GAMES_TOYS_ACTION_FIGURES", { title: i("star wars|kenner|masters of the universe|he-man|thundercats|bravestar|g\\.?i\\.? joe|\\bmego\\b|transformers|super powers|shogun warriors|six million dollar|sofubi|skeletor|gatchaman|action figure|black hole|buck rogers|snoopy astronaut|\\bjawa\\b|\\bewoks?\\b"), not: i("puzzle|\\bkite\\b|radio controlled|banner|pitch card|sideshow") }),
  R("tin space toys", "TOYS_TIN_WINDUP_ROBOTS_SPACE_TOYS", { shop: i("^(dockerills|tobias toys & trains)$"), not: i("battery") }),
  R("battery-operated tin", "TOYS_TIN_WINDUP_BATTERY_OPERATED", { title: i("battery[- ]op") }),
  R("die-cast models", "GAMES_TOYS_DIECAST_MODEL_VEHICLES", { shop: i("^(andrew clark models|bricabock)$") }),
  R("cast iron banks", "TOYS_BANKS", { title: i("\\b(still |mechanical |registering |savings )?bank\\b") , not: i("piggy|bank of|banking|drawing|photo|post ?card") }),
  R("tin toys", "TOYS_TIN_WINDUP", { title: i("tin (plate|litho)|wind-?up|clockwork"), not: i("banks?\\b") }),
  R("video games", "VIDEO_GAMES", { shop: i("^(genx of america|power up gaming|7 bucks a pop)$") }),
  R("vintage computers", "SCIENCE_CALCULATORS", { shop: i("^(bonus life computers|vintage apple computer)$") }),
  R("toy vehicles and kits", "GAMES_TOYS", { title: i("pedal car|tricycle|model kit|erector set|lunch box|jalopy|puzzle|\\bmatchbox\\b|tri-ang|aurora .* (kit|model)|carousel truck"), not: i("vesta|souvenir|sculpture") }),
  R("games", "GAMES_TOYS_GAMES", { title: i("bagatelle") }),
  // Clothing, shoes, jewelry
  R("sneaker shops", "CLOTHING_FOOTWEAR_SNEAKERS", { shop: i("^(nojo kicks|sole supremacy|grail nation|retro-star)$") }),
  R("hats and team jerseys", "CLOTHING_UNISEX", { shop: i("^(team sold out vintage|mr\\. throwback)$") }),
  R("Hawaiian dresses", "CLOTHING_WOMENS_DRESSES_SUITS", { title: i("\\bdress\\b|muumuu|holoku"), not: i("dagger|sword|dress (form|uniform|shirt|boots)") }),
  R("Hawaiian shirts", "CLOTHING_MENS", { title: i("hawaiian.*shirt|shirt") , shop: i("^(go home gabriela's)$") }),
  R("jewelry: rings", "JEWELRY_RINGS", { shop: i("^(black diamond curio|louche milieu|bloomsbury antiques|sedgwicks|dsf antique jewelry|erie basin)$"), title: i("\\bring\\b|solitaire") }),
  R("jewelry: earrings", "JEWELRY_EARRINGS", { title: i("earrings?|\\bdrops\\b"), shop: i("^(bloomsbury antiques|sedgwicks|louche milieu|dsf antique jewelry)$") }),
  R("jewelry: brooches", "JEWELRY_BROOCHES", { title: i("brooch|\\bclips?\\b|\\bpin\\b"), shop: i("^(bloomsbury antiques|sedgwicks|louche milieu|dsf antique jewelry|erie basin)$") }),
  R("jewelry: necklaces", "JEWELRY_NECKLACES_PENDANTS", { title: i("necklace|pendant|locket|chain|guard|beads?") , shop: i("^(bloomsbury antiques|sedgwicks|louche milieu|long beach antiques|dsf antique jewelry)$"), not: i("pendant (light|lamp)") }),
  R("jewelry shops", "JEWELRY", { shop: i("^(bloomsbury antiques|sedgwicks|louche milieu|dsf antique jewelry|erie basin)$"), not: i("basket|sewing") }),
  // Tools
  R("tools: moulding planes", "TOOLS_WOODWORKING_MOULDING_PLANES_CUTTERS", { shop: TOOL_SHOPS, title: i("moulding|fillister|filletster|\\bbead plane|center bead|hollow|rabbet|rebate"), not: i("auger") }),
  R("tools: planes", "TOOLS_PLANES", { shop: TOOL_SHOPS, title: i("\\bplane\\b|jack plane") }),
  R("tools: saws", "TOOLS_SAWS", { shop: TOOL_SHOPS, title: i("\\bsaws?\\b|saw set|tenon saw") }),
  R("tools: braces and drills", "TOOLS_BRACES_DRILLS", { shop: TOOL_SHOPS, title: i("\\bbrace\\b|\\bbits?\\b|auger|hand drill|drill") }),
  R("tools: squares and bevels", "TOOLS_MEASURING_SQUARES_BEVELS", { shop: TOOL_SHOPS, title: i("bevel|\\bsquare\\b") }),
  R("tools: gauges", "TOOLS_MEASURING_GAUGES", { shop: TOOL_SHOPS, title: i("gauge|calipers|trammels") }),
  R("tools: measuring", "TOOLS_MEASURING", { shop: TOOL_SHOPS, title: i("\\blevel\\b|\\brule\\b|measure|compass") }),
  R("tools: axes and edge tools", "TOOLS_AXES_EDGE", { shop: TOOL_SHOPS, title: i("\\baxe\\b|drawknife|chisel|\\badze|\\bknife\\b|router|gouge|carving tools") }),
  R("tools: hammers", "TOOLS_WOODWORKING_HAMMERS", { shop: TOOL_SHOPS, title: i("hammer") }),
  R("tools: blacksmith", "TOOLS_BLACKSMITH", { shop: TOOL_SHOPS, title: i("blacksmith|farrier|bead roller|tinsmith") , not: i("bronze of") }),
  R("tool shops", "GARAGE_TOOLS", { shop: TOOL_SHOPS, not: i("bronze of|sculpture|pressure gauge|chest") }),
  R("ship instruments", "NAUTICAL_NAVIGATION_INSTRUMENTS", { title: i("pelorus|sextant|binnacle|ship's compass") }),
  R("airline pins and wings", "TRANSPORTATION_AVIATION_AIRLINES_BADGES_WINGS", { title: i("\\b(pan am|pan american|twa|airways|airlines?)\\b.*\\b(pin|wings?|badge)\\b") }),
  // Militaria, knives, space, sports
  R("knives", "KNIVES", { shop: i("^(old pocket knives|st\\. croix blades)$") }),
  R("medals and insignia", "MILITARIA_WWII_MEDALS_INSIGNIA", { shop: MIL_SHOPS, title: i("medal|patch|insignia|\\bpin\\b|badge|dog tag|ribbon|star trio") }),
  R("uniforms", "MILITARIA_UNIFORMS", { shop: MIL_SHOPS, title: i("jacket|uniform|\\bcap\\b|beret|boots|parka|coat|tracksuit|smock"), not: i("\\bnasa\\b") }),
  R("field gear", "MILITARIA_WWII_FIELD_GEAR", { shop: MIL_SHOPS, title: i("gas mask|mess kit|\\brations?\\b|oxygen|kit\\b|canteen|pouch"), not: i("sword|dagger") }),
  R("military documents", "MILITARIA_DOCUMENTS", { shop: MIL_SHOPS, title: i("letter|document|\\bflag\\b"), not: i("sword|dagger") }),
  R("military and relic shops", "MILITARIA", { shop: MIL_SHOPS, not: i("golf|medal bar|\\bnasa\\b") }),
  R("space flown and signed", "SPACE_SIGNED_FLOWN_ITEMS", { shop: i("^(apollo space|astro artifacts|been in space|orbital artifacts)$") }),
  R("space items from dealers", "SPACE_SIGNED_FLOWN_ITEMS", { title: i("apollo|skylab|\\bnasa\\b|\\bsts-\\d|soyuz|vostok|astronaut|moonwalker") }),
  R("fishing rods", "SPORTS_FISHING", { shop: i("^(freestone vintage tackle|classic tackle purveyor)$") }),
  R("golf", "SPORTS", { title: i("\\bgolf|\\bcolf\\b|hickory") , shop: i("^(old sport gallery|sport antiques|old world hickory golf|stonegate antiques .*)$") }),
  R("skate and surf", "SPORTS", { shop: i("^(chubby surf|conflict skates|skateboarding hall of fame)$") }),
  R("team pennants and programs", "SPORTS", { shop: i("^(d\\.king gallery|card & coin|finding nostalgia)$") }),
  R("bicycles", "SPORTS_CYCLING_VINTAGE_BICYCLES", { shop: i("^(bicycle bones|luxlow|the foundry)$"), title: i("bicycle|\\bbike\\b|schwinn|aerocycle"), not: i("tricycle|light|tank(?! model)") }),
  R("bicycle parts", "SPORTS_CYCLING_COMPONENTS_PARTS", { shop: i("^bicycle bones$") }),
  // Music, audio, cameras, pens, comics, books, maps
  R("telephones", "ELECTRONICS_TELEPHONES", { shop: i("^old phone works$") }),
  R("speakers", "MUSIC_HIFI_SPEAKERS", { shop: i("^wall star graphics$") }),
  R("hi-fi shops", "MUSIC_HIFI", { shop: i("^(vintage audio exchange|skyfi audio|hq audios|the turntable store)$") }),
  R("turntables", "MUSIC_HIFI_TURNTABLES", { title: i("tourne-disque|record player|turntable") }),
  R("studio gear", "MI_AMPS", { shop: i("^vintage king$") }),
  R("bass guitars", "MI_BASSES", { shop: i("^the music zoo$") }),
  R("drums", "MI_DRUMS", { shop: i("^parkway music$") }),
  R("music awards", "RECORDS_MEMORABILIA", { shop: i("^music goldmine$") }),
  R("records", "RECORDS_VINYL", { shop: i("^(vireo vinyl|rockaway records|orbit records|vinyl bay 777)$"), not: i("laserdisc|\\btour\\b|fifty years adrift|\\bbook\\b") }),
  R("cameras: Olympus", "CAMERAS_OLYMPUS", { shop: i("^brooklyn film camera$"), title: i("olympus") }),
  R("cameras: Mamiya", "CAMERAS_MAMIYA", { title: i("mamiya") }),
  R("cameras", "CAMERAS", { shop: i("^(brooklyn film camera|cameratique|peek a boo camera japan)$") }),
  R("pens: Parker", "PENS_PARKER", { shop: i("^gopens$"), title: i("parker") }),
  R("pens", "PENS", { shop: i("^gopens$") }),
  R("comics", "COMICS", { shop: i("^captain canuck comics$") }),
  R("film posters", "POSTERS_FILM", { shop: i("^reel poster gallery$") }),
  R("rail posters", "POSTERS_RAIL_TRAVEL", { shop: i("^poster museum.*$"), title: i("sncf") }),
  R("air travel posters", "POSTERS_ADVERTISING_AVIATION", { shop: i("^timmons vintage posters$") }),
  R("antique maps", "MAPS_GLOBES_ANTIQUE_MAPS", { shop: MAP_SHOPS }),
  R("natural history prints", "ART_PRINTS_BOTANICAL_NATURAL_HISTORY_PRINTS", { title: i("audubon|birds of america") }),
  R("rare books", "RARE_BOOKS", { shop: i("^(james cummins bookseller.*|roger middleton.*|shapero rare books|high ridge books.*|tavistock books.*|bayliss rare books|mystery pier books)$"), not: i("catalog|catalogue") }),
  // Natural history, tiki, lighting, ceramics, glass, silver, furniture
  R("fossils, amber", "NATURAL_HISTORY_FOSSILS_METEORITES", { shop: i("^(fossilera|earthwonders.*|weinrich minerals)$"), title: i("osteoderm|claw|amber|fossil|meteorite|ammonite|trilobite|tooth") }),
  R("minerals", "NATURAL_HISTORY", { shop: i("^(fossilera|earthwonders.*|weinrich minerals)$") }),
  R("tiki records", "RECORDS_VINYL", { shop: TIKI_SHOPS, title: i("\\b78\\b|\\blp\\b|exotica") }),
  R("tiki", "TIKI", { shop: TIKI_SHOPS, not: i("culver|paint by number|jigger") }),
  R("tiki: anywhere", "TIKI", { title: i("tiki|trader vic|mai-kai|polynesian|orchids of hawaii|waikiki|hawaiian tapa"), not: i("\\bmap\\b") }),
  R("wall lights", "LIGHTING_WALL_LIGHTS_SCONCES", { title: i("wall light|wall lamp|sconce|applique|appliqu") , not: i("clock|plaque|panel") }),
  R("pendants and chandeliers", "LIGHTING_CEILING_CHANDELIERS", { title: i("pendant|chandelier|flush[- ]?mount|ceiling|sputnik|hugger") , not: i("necklace|bud vase") }),
  R("floor lamps", "LIGHTING_FLOOR_LAMPS", { title: i("floor lamp") }),
  R("table lamps", "LIGHTING_TABLE_DESK_LAMPS", { title: i("table lamp|desk lamp|lampada|lampe") , not: i("clock|hanging") }),
  R("barware glasses", "DESIGN_TABLEWARE_BARWARE_BARWARE_GLASSES", { title: i("\\bglasses\\b|hiball|old fashioned|whiskey|cocktail set|barware|punch bowl|cups") , shop: i("^(retro solstice|mid century barware|ethel 20th century living|s16 home)$"), not: i("(opera|field|eye) ?glasses") }),
  R("ceramic vases", "CERAMICS_VASES", { shop: CERAMIC_SHOPS, title: i("vase|\\bjar\\b|pitcher") }),
  R("ceramics", "CERAMICS", { shop: CERAMIC_SHOPS, title: i("ceramic|keramik|pottery|bitossi|stoneware|plate|plaque|bowl|planter|dish|platter|figur|bull|bird|vase"), not: i("enamel on copper") }),
  R("silver and metalware", "SILVER_METALWARE", { shop: i("^silver spoon antiques$") }),
  R("aviation models and memorabilia", "TRANSPORTATION_AVIATION_AIRLINES", { title: i("\\b(air france|pan am|pan american|twa|klm|alitalia|swissair|lufthansa|braniff|qantas|sabena|boac|bwia|british airways|united airlines|eastern airlines|american airlines|western airlines)\\b|concorde|\\bdc-?3\\b|constellation|boeing|airplane|aircraft|propeller|airline") , not: i("chair|lounge|table|clock|books?\\b|\\blot\\b") }),
  R("space-age clocks", "CLOCKS_INSTRUMENTS", { shop: FURN_SHOPS, title: i("\\bclock\\b") }),
  R("dining chairs", "FURNITURE_DINING_CHAIRS", { shop: FURN_SHOPS, title: i("dining (chairs?|set)|tolix"), not: i("patio") }),
  R("lounge chairs", "FURNITURE_SEATING_LOUNGE_CHAIRS", { shop: FURN_SHOPS, title: i("lounge chairs?|armchairs?|swivel chairs?|ball chair|pastil chair|rocking chair"), not: i("patio|stool|stacking|sofa|cabinet|bentwood") }),
  R("sofas", "FURNITURE_SEATING_SOFAS_DAYBEDS", { shop: FURN_SHOPS, title: i("sofa|daybed|canap") }),
  R("side tables", "FURNITURE_TABLES_SIDE_TABLES", { shop: FURN_SHOPS, title: i("side tables?|end tables?") }),
  R("tables", "FURNITURE_TABLES", { shop: FURN_SHOPS, title: i("\\btables?\\b|\\bbar cart\\b"), not: i("tablemats|table (lamp|sculpture|game|lighter)|tabletop") }),
  R("desks", "FURNITURE_DESKS_BUREAUS", { shop: FURN_SHOPS, title: i("\\bdesk\\b|bureau") , not: i("desk (lamp|model)") }),
  R("sideboards and dressers", "FURNITURE_SIDEBOARDS", { shop: FURN_SHOPS, title: i("sideboard|credenza|dresser|highboy|highboard|buffet") }),
  R("cabinets", "FURNITURE_CABINETS", { shop: FURN_SHOPS, title: i("cabinet|cupboard|wardrobe") }),
  R("shelving", "FURNITURE_STORAGE_SHELVING_WALL_UNITS", { shop: FURN_SHOPS, title: i("shelv|bookcase|wall unit|shelf") }),
  R("storage", "FURNITURE_STORAGE", { shop: FURN_SHOPS, title: i("\\bchest\\b|trunk|hope chest|magazine rack") }),
  R("mirrors", "HOME_DECOR_DECORATIVE_OBJECTS_MIRRORS", { title: i("\\bmirror\\b") , shop: FURN_SHOPS }),
  R("ashtrays and decor objects", "HOME_DECOR_DECORATIVE_OBJECTS", { title: i("ashtray|sculpture|candlestick|bookends") , shop: i("^(chairish|the apartment|1stdibs|mid century maddist|jensen silver|curtis jere.*)$") }),
  // Leftovers read out of the 500 that stayed after the 2027-01-02 refile. Kept last, so they only see what nothing above placed.
  R("leftover: Star Wars and D&D figures", "GAMES_TOYS_ACTION_FIGURES", { title: i("luke skywalker|princess leia|dungeons (and|&) dragons"), not: i("poster|photo|signed|book|module") }),
  R("leftover: Star Wars R/C and kites", "GAMES_TOYS", { title: i("star wars.*(radio controlled|\\bkite\\b)") }),
  R("leftover: watches", "WATCHES", { shop: i("^(hairspring|vintage watch studio)$") }),
  R("leftover: paintings", "ART_PAINTINGS", { shop: i("^rau antiques$"), title: i("\\bby (camille pissarro|pierre bonnard|louis valtat|paul klee|jean metzinger)\\b") }),
  R("leftover: flight jacket", "MILITARIA_UNIFORMS", { title: i("\\ba-2\\b.*flight jacket") }),
  R("leftover: LPs", "RECORDS_VINYL", { title: i("\\bimpulse\\b.*stereo") }),
  R("leftover: dealer signs", "AUTOMOBILIA_DEALER", { title: i("(chevrolet|harley-davidson).*(showroom|dealer).*\\bsign\\b") }),
  R("leftover: weathervanes", "SALVAGE_WEATHERVANES", { title: i("weathervane") }),
  R("leftover: windows, shutters, corbels", "ARCH_SALVAGE", { shop: i("^antiquities warehouse$"), title: i("\\b(shutters?|corbels?|french windows?|wood(en)? windows?|window panel|dormer window|barn vent|architectural)\\b") }),
  R("leftover: barographs and surveying", "SCIENTIFIC_INSTRUMENTS", { title: i("barograph|surveyor'?s? compass|reflecting circle") }),
  R("leftover: medicine chests", "SCIENCE_MEDICAL", { title: i("medicine chest") }),
  R("leftover: postcards and stereoviews", "BOOKS_PAPER_EPHEMERA", { shop: i("^(urban remains chicago|the antiquarium)$"), title: i("post ?cards?\\b|stereoview") }),
  R("leftover: Urban Remains books", "BOOKS_PAPER", { shop: i("^urban remains chicago$"), title: i("staple-bound|softbound|\\(ed\\.\\)|narrative of events|hand-book") }),
  R("leftover: books", "BOOKS_PAPER", { shop: i("^(eco depot montreal|curiosit.s henry|the apartment|black market antiques|l'art et l'automobile)$"), title: i("\\bbooks?\\b|hardcover|volume (hardcover )?set|\\b1st ed|flaubert|goethe|by elizabeth e\\. miller|by mark l\\. dees|aperture monograph"), not: i("playmat") }),
];

/** The category a find belongs in, or null to leave it (Curiosities stays correct for genuine oddities). */
export function curiositiesRoute(title: string, shop: string | null | undefined, valid?: Set<string>): { category: string; rule: string } | null {
  const t = title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&amp;/g, "&");
  const s = (shop ?? "").trim();
  for (const r of CURIOSITIES_RULES) {
    if (!r.shop && !r.title) continue;
    if (r.shop && !r.shop.test(s)) continue;
    if (r.title && !r.title.test(t)) continue;
    if (r.not && r.not.test(t)) continue;
    if (valid && !valid.has(r.to)) continue;
    return { category: r.to, rule: r.id };
  }
  return null;
}
