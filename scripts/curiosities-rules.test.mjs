import test from "node:test";
import assert from "node:assert/strict";
import { curiositiesRoute } from "../src/lib/curiosities-rules.ts";

// Real titles from the live Curiosities dry run of 2027-01-01 that the first version of the rules misfiled.
const CASES = [
  ["Griffin Militaria", "WWII Chinese Nationalist Air Force Officer's Dress Dagger with Carrying Pouch", "MILITARIA"],
  ["Legacy Collectibles", "Lt. John Duffey Presentation Sword and Period Documents, 1897", "MILITARIA"],
  ["Expedition Antiques", "Operation Deep Freeze USN VXE-6 Pilot's Grouping", "MILITARIA"],
  ["Legacy Collectibles", "Very Rare 1930s Pan Am Airways Mechanics Pin", "TRANSPORTATION_AVIATION_AIRLINES_BADGES_WINGS"],
  ["International Military Antiques", "NASA Apollo-era quality assurance smock", "SPACE_SIGNED_FLOWN_ITEMS"],
  ["The Vintage Tool Shoppe", "Douglass Mfg. Co. Swan Patent Hollow Augers / Tenon Cutters, set of five", "TOOLS_BRACES_DRILLS"],
  ["Antiquities Warehouse", "Antique Dress Form (Decor)", undefined],
  ["S16 Home", "c.1900 French Brass Opera Glasses", undefined],
  ["1stDibs", "Sonic chrome jet fighter table lighter, 1950s", undefined],
  ["Urban Remains Chicago", "original alford and weary company pencil drawing for noel state bank (1920)", undefined],
  ["Urban Remains Chicago", "rare early 20th century real photo post card of purcell and elmslie's first state bank", undefined],
  ["Griffin Trading", "Sacred Ape Sideshow Banner", undefined],
  ["Exquisite Dark Curio", "Sideshow Pitch Card, Charles S. Porter", undefined],
  ["Hordern House", "Gold vesta matchbox, Sydney Jewish Sabbath School souvenir, 1905", undefined],
  ["MA39", "Miguel Berrocal Mini-David, Opus 107, Puzzle Sculpture, c. 1970", undefined],
  ["Jim Bode Tools", "Signed and Dated Bronze of a Blacksmith by Hans Guradze", undefined],
  ["Louche Milieu", "Pink bark cloth sewing basket, 1940s", undefined],
  ["Vinyl Bay 777", "The Art of Tom & Jerry Volume 2 three-LaserDisc box set (1993)", undefined],
  ["Rockaway Records", "USA Tour 1987", undefined],
  ["Rockaway Records", "Derek Taylor, Fifty Years Adrift, 1984 Genesis limited edition signed by George Harrison", undefined],
  ["Antique Mystique", "Vickers Gas & Oil Service Station Receipt Register", undefined],
  ["Golden Age Posters", "1975 Waikiki Play Map Pictorial Map, Sun Planning", undefined],
  // Neighbours that must keep working.
  ["Bombshell Bettys Vintage", "1950s Sunny Yellow Fit and Flare Hawaiian Dress", "CLOTHING_WOMENS_DRESSES_SUITS"],
  ["Smiles From The Past", "1897 Columbia Grey Iron State Penny Still Bank", "TOYS_BANKS"],
  ["Doughboy Military Collectables", "WWI Army Hard Bread (Hardtack) Ration", "MILITARIA_WWII_FIELD_GEAR"],
  ["Mid Century Barware", "Georges Briard Gold Medallion Whiskey Glasses (Set of 4)", "DESIGN_TABLEWARE_BARWARE_BARWARE_GLASSES"],
  ["Vireo Vinyl", "Kenny Burrell - Asphalt Canyon Suite (1969 original, Verve)", "RECORDS_VINYL"],
];

for (const [shop, title, want] of CASES) {
  test(`${title} -> ${want ?? "stays"}`, () => assert.equal(curiositiesRoute(title, shop)?.category, want));
}
