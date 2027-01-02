/**
 * One category per car brand under Motoring & Transportation > Cars.
 * A whole car is filed in its brand. A brochure, badge, part or dealer item keeps its own category
 * and is listed in the brand as well. Title words only, no AI, so the importer and the one-off move
 * (scripts/car-brands.ts) decide the same way.
 */
export type CarBrand = { key: string; label: string; slug: string; re: RegExp; not?: RegExp };

const B = (key: string, label: string, slug: string, re: RegExp, not?: RegExp): CarBrand => ({ key: `CARS_${key}`, label, slug, re, not });

/** Already on the site before this change. */
export const OLD_BRANDS: CarBrand[] = [
  B("PORSCHE", "Porsche", "porsche", /\bporsche\b/i),
  B("FORD", "Ford", "ford", /\bford\b/i, /\b(henry|gerald|harrison|betty|tom|judge) ford\b/i),
  B("CHEVROLET", "Chevrolet", "chevrolet", /\b(chevrolet|chevy|corvettes?|camaro)\b/i),
];

export const NEW_BRANDS: CarBrand[] = [
  B("ALFA_ROMEO", "Alfa Romeo", "alfa-romeo", /\balfa\b/i),
  B("ASTON_MARTIN", "Aston Martin", "aston-martin", /\baston martin\b/i),
  B("AUSTIN_HEALEY", "Austin-Healey", "austin-healey", /\baustin[- ]healey\b/i),
  B("BENTLEY", "Bentley", "bentley", /\bbentley\b/i),
  B("BMW", "BMW", "bmw", /\bbmw\b/i, /\bR ?\d{2,3}\b|motorcycle/i),
  B("BUGATTI", "Bugatti", "bugatti", /\bbugatti\b/i),
  B("BUICK", "Buick", "buick", /\bbuick\b/i),
  B("CADILLAC", "Cadillac", "cadillac", /\bcadillac\b/i),
  B("CHRYSLER", "Chrysler", "chrysler", /\bchrysler\b/i),
  B("CITROEN", "Citroën", "citroen", /\bcitro[eë]n(?![a-zë])/i),
  B("DODGE", "Dodge", "dodge", /\bdodge\b/i, /dodge city/i),
  B("FERRARI", "Ferrari", "ferrari", /\bferrari\b/i),
  B("FIAT", "Fiat", "fiat", /\bfiat\b/i),
  B("GMC", "GMC", "gmc", /\bgmc\b/i),
  B("JAGUAR", "Jaguar", "jaguar", /\bjaguar\b/i),
  B("JEEP_WILLYS", "Jeep & Willys", "jeep-willys", /\b(jeep|willys)\b/i),
  B("LAMBORGHINI", "Lamborghini", "lamborghini", /\blamborghini\b/i),
  B("LANCIA", "Lancia", "lancia", /\blancia\b/i),
  B("LAND_ROVER", "Land Rover", "land-rover", /\b(land|range) rover\b/i),
  B("LINCOLN", "Lincoln", "lincoln", /\blincoln\b/i, /\babraham\b|lincoln (mounting|highway|nebraska|park)/i),
  B("MASERATI", "Maserati", "maserati", /\bmaserati\b/i),
  B("MERCEDES_BENZ", "Mercedes-Benz", "mercedes-benz", /\b(mercedes|benz)\b/i),
  B("MERCURY", "Mercury", "mercury", /\bmercury\b/i, /outboard|mercury (glass|switch|dime|capsule)|thermometer|barometer|\bnasa\b/i),
  B("MG", "MG", "mg", /\b(MG|MG[ABC]|MG-?T[A-F])\b/),
  B("OLDSMOBILE", "Oldsmobile", "oldsmobile", /\boldsmobile\b/i),
  B("PACKARD", "Packard", "packard", /\bpackard\b/i, /hewlett/i),
  B("PLYMOUTH", "Plymouth", "plymouth", /\bplymouth\b/i, /plymouth (rock|indiana|massachusetts|mass|devon)\b/i),
  B("PONTIAC", "Pontiac", "pontiac", /\bpontiac\b/i, /pontiac,? (michigan|mich)\b/i),
  B("RENAULT", "Renault", "renault", /\brenault\b/i),
  B("ROLLS_ROYCE", "Rolls-Royce", "rolls-royce", /\brolls[- ]royce\b/i, /aircraft|aero engine|merlin/i),
  B("SHELBY", "Shelby & Cobra", "shelby-cobra", /\b(shelby|cobra)\b/i, /cobra jet/i),
  B("TOYOTA", "Toyota", "toyota", /\btoyota\b/i),
  // The motorcycles have their own Triumph page, which holds the plain address.
  B("TRIUMPH", "Triumph", "triumph-cars", /\btriumph\b/i, /motorcycle|model h\b|\bT ?\d{3}|bonneville|tiger|trophy|trident|thunderbird|speed twin/i),
  B("VOLKSWAGEN", "Volkswagen", "volkswagen", /\b(volkswagen|vw)\b/i),
  B("VOLVO", "Volvo", "volvo", /\bvolvo\b/i),
];

export const BRANDS = [...OLD_BRANDS, ...NEW_BRANDS];

/** The object's own category stays; the brand is added. License plates are left out: "Ford Model A Year" and town names aren't cars. */
const KEEPS_OWN = /^(CARS_PARTS(_.+)?|AUTOMOTIVE|AUTOMOTIVE_AUTOMOBILIA|AUTOMOBILIA_(ART|BADGES|DEALER|GIFTS|LITERATURE|MASCOTS|MODELS)|PETROLIANA(_.+)?)$/;
/** A title that starts like a car ("1940 Ford ...") but is something else. */
const NOT_A_CAR = /\b(blueprints?|folder|magazine|page|brochures?|catalogu?e?s?|manual (?:for|and)|booklet|poster|print|photo(graph)?s?|painting|badges?|emblems?|ornaments?|mascot|gauge|lamps?|headlamps?|wheels|hubcaps?|sign|advertisement|ad|model with box|promotional|radiator|fuel tank|key ?ring|watch|press kit|collection of|lot of)\b/i;
/** Text in quotes is a slogan ("Until Ferrari builds a wagon"), and "feat." or "w/" introduces someone else's car. */
const subject = (title: string) => title.replace(/["“][^"“”]{8,}["”]/g, " ").split(/\bfeat\.|\bw\/ /i)[0];

const brandsIn = (text: string) => BRANDS.filter((b) => b.re.test(text) && !b.not?.test(text));

export type CarVerdict = { category: string; alsoIn: string[]; rule: string | null };

export function carBrandRoute(category: string, title: string, valid?: Set<string>): CarVerdict {
  const none: CarVerdict = { category, alsoIn: [], rule: null };
  const cars = category === "CARS";
  if (!cars && !KEEPS_OWN.test(category)) return none;
  const text = subject(title);
  const found = brandsIn(text).filter((b) => !valid || valid.has(b.key));
  if (!found.length) return none;

  const year = /^(c\.? ?)?(18|19|20)\d\d(½|s)?[ ,]+/i;
  const start = text.replace(year, "");
  // The make comes first in a car's title, so "Elva Mark 8 BMW" is not a BMW.
  const make = found.find((b) => start.search(b.re) === 0);
  if (make && !NOT_A_CAR.test(text) && (cars || (category === "AUTOMOTIVE" && year.test(text)))) {
    return { category: make.key, alsoIn: [], rule: `car brand: ${make.label}` };
  }
  return { category, alsoIn: found.map((b) => b.key), rule: `car brand, also listed: ${found.map((b) => b.label).join(", ")}` };
}
