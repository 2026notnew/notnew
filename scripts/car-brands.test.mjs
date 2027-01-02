import test from "node:test";
import assert from "node:assert/strict";
import { BRANDS, NEW_BRANDS, carBrandRoute } from "../src/lib/car-brands.ts";

const go = (category, title) => carBrandRoute(category, title);
const moved = (category, title) => go(category, title).category;

test("a whole car goes to its brand", () => {
  assert.equal(moved("CARS", "1969 Mercedes-Benz 280SL, one owner"), "CARS_MERCEDES_BENZ");
  assert.equal(moved("CARS", "1963 MGB Roadster, original right-hand drive"), "CARS_MG");
  assert.equal(moved("CARS", "1961 MG MGA 1600 Coupe"), "CARS_MG");
  assert.equal(moved("CARS", "1964 Citroen DS convertible, indigo blue"), "CARS_CITROEN");
  assert.equal(moved("CARS", "1966 Citroën DS 21 Pallas"), "CARS_CITROEN");
  assert.equal(moved("CARS", "Alfa Romeo Giulietta 1.6 (1985)"), "CARS_ALFA_ROMEO");
  assert.equal(moved("CARS", "1942 Ford GPW Jeep"), "CARS_FORD");
  assert.equal(moved("AUTOMOTIVE", "1962 Jaguar E-Type"), "CARS_JAGUAR");
  assert.equal(moved("CARS", "1954 Austin-Healey 100/4 BN1, matching numbers"), "CARS_AUSTIN_HEALEY");
});

test("the make has to come first: an Elva with a BMW engine stays in Cars", () => {
  assert.deepEqual(go("CARS", "1965 Elva Mark 8 BMW sports racer"), { category: "CARS", alsoIn: ["CARS_BMW"], rule: "car brand, also listed: BMW" });
});

test("a Triumph motorcycle is not a Triumph car", () => {
  for (const t of ["1922 Triumph Model H", "1969 Triumph T120R Bonneville"]) assert.equal(go("CARS", t).rule, null, t);
  assert.equal(moved("CARS", "1974 Triumph TR6 Convertible"), "CARS_TRIUMPH");
});

test("brochures, badges and parts keep their category and gain the brand", () => {
  assert.deepEqual(go("AUTOMOBILIA_LITERATURE", "Two Ferrari factory publications for the 308 GTB, 1976").alsoIn, ["CARS_FERRARI"]);
  const v = go("AUTOMOTIVE", "Set Of Three Ford Gold Car Awards");
  assert.deepEqual([v.category, v.alsoIn], ["AUTOMOTIVE", ["CARS_FORD"]]);
  for (const t of ["1968 Alfa Romeo Tipo 33/2 Daytona Coupe blueprint", "1950s Porsche presentation pocket folder"]) assert.equal(moved("AUTOMOTIVE", t), "AUTOMOTIVE", t);
  const b = go("AUTOMOTIVE_AUTOMOBILIA", "1910 Cadillac Model 30 Original Sales Brochure");
  assert.deepEqual([b.category, b.alsoIn], ["AUTOMOTIVE_AUTOMOBILIA", ["CARS_CADILLAC"]]);
});

test("a slogan or a supporting car doesn't count as the brand", () => {
  assert.deepEqual(go("AUTOMOBILIA_DEALER", '1986 Volvo 740 Turbo Wagon "Until Ferrari Builds A Wagon" Advertisement').alsoIn, ["CARS_VOLVO"]);
  assert.deepEqual(go("AUTOMOBILIA_DEALER", "1963 Volvo P1800 feat. Ferrari and Aston Martin Advertisement").alsoIn, ["CARS_VOLVO"]);
  assert.equal(go("AUTOMOBILIA_MASCOTS", "Vintage Car Hood Ornament Emblem w/ Lincoln Mounting Stud").rule, null);
});

test("license plates, posters and other shelves are left alone", () => {
  for (const c of ["AUTOMOBILIA_PLATES", "POSTERS_ADVERTISING_AUTOMOTIVE", "MOTORCYCLES", "GUITARS_FENDER", "CARS_FORD"])
    assert.equal(go(c, "1930 Maine License Plate Auto Tag Ford Model A Year").rule, null, c);
});

test("a brand that isn't on the site yet changes nothing", () => {
  assert.equal(carBrandRoute("CARS", "1981 Ferrari 308 GTBi", new Set(["CARS"])).rule, null);
});

test("35 new brands, no key or address used twice", () => {
  assert.equal(NEW_BRANDS.length, 35);
  for (const f of ["key", "slug", "label"]) assert.equal(new Set(BRANDS.map((b) => b[f])).size, BRANDS.length, f);
});
