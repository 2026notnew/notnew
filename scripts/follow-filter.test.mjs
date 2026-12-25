// Following a category filter (models and styles) as a saved search.
//   npm run test:follow-filter
import { test } from "node:test";
import assert from "node:assert/strict";
import { followKey, followLabel, parseSearch } from "../src/lib/search.ts";

const parse = (p) => parseSearch(p, "US");

test("model and style chips ride along in the search", () => {
  const f = parse({ cat: "rolex", model: "submariner,gmt-master", style: "art-deco" });
  assert.deepEqual(f.models, ["submariner", "gmt-master"]);
  assert.deepEqual(f.styles, ["art-deco"]);
  assert.deepEqual(parse({ cat: "rolex" }).models, []);
});

test("the same filter in any order is one followed search", () => {
  const a = followKey(parse({ cat: "rolex", model: "submariner,gmt-master" }));
  const b = followKey(parse({ cat: "rolex", model: "gmt-master,submariner" }));
  assert.equal(a, b);
  assert.equal(a, "cat=rolex&model=gmt-master%2Csubmariner");
});

test("a different model is a different follow", () => {
  assert.notEqual(followKey(parse({ cat: "rolex", model: "daytona" })), followKey(parse({ cat: "rolex" })));
});

test("the label names the category and the chips", () => {
  const f = parse({ cat: "rolex", model: "submariner,gmt-master" });
  assert.equal(followLabel(f, ["Rolex"], "USD", ["Submariner", "GMT-Master"]), "Rolex · Submariner, GMT-Master");
  assert.equal(followLabel(parse({ cat: "rolex" }), ["Rolex"], "USD"), "Rolex");
});
