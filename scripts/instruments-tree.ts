/**
 * One-off (2026-12-14): Musical Instruments becomes a top-level tree (eBay's
 * split between playing music and listening to it). Guitars moves under it as
 * Guitars & Basses with its makers (now third level); Music's Instruments
 * becomes Keyboards & Synths; Amps & Effects and Strings, Brass & Percussion
 * are new; Martin joins the guitar makers. Music is renamed Records & Audio.
 * Items in old Instruments go to the top of the new tree and are re-sorted by
 * refile-themed afterwards. Old URLs redirect (src/app/categories/resolve.ts).
 *
 * Usage: npx tsx scripts/instruments-tree.ts [--apply]
 */
const AMPS = ["amp", "amps", "guitar amp", "bass amp", "amplifier head", "amp head", "combo amp", "tweed amp", "cabinet speaker", "effects pedal", "effect pedal", "pedal", "overdrive", "over drive", "fuzz", "fuzz face", "distortion", "wah", "delay pedal", "chorus pedal", "reverb unit", "tube screamer", "big muff", "deluxe reverb", "twin reverb", "vibroverb", "vibro champ", "bassman", "princeton reverb", "ac30", "ac15", "marshall", "hiwatt", "orange amp", "echoplex", "space echo"];
const ORCHESTRAL = ["violin", "viola", "cello", "double bass", "upright bass", "ukulele", "banjo", "mandolin", "harp", "trumpet", "cornet", "saxophone", "sax", "trombone", "clarinet", "flute", "oboe", "french horn", "tuba", "bugle", "drum", "drums", "drum kit", "snare", "cymbal", "cymbals", "timpani", "harmonica", "accordion", "concertina", "xylophone", "glockenspiel", "theremin", "sitar", "pitch pipe"];

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const { addThemes, loadThemes } = await import("../src/lib/themes-db");
  const actor = "NotNew Staff";
  const say = (s: string) => console.log((apply ? "" : "(dry) ") + s);
  if (await prisma.category.findUnique({ where: { key: "MUSICAL_INSTRUMENTS" } })) return console.log("already done");
  if (!apply) {
    say("create Musical Instruments; Guitars -> Guitars & Basses under it; Instruments -> Keyboards & Synths; + Amps & Effects, Strings Brass & Percussion, Martin; Music -> Records & Audio");
    return prisma.$disconnect();
  }
  await addThemes(prisma, [{ theme: "amps effects", keywords: AMPS }, { theme: "orchestral instruments", keywords: ORCHESTRAL }, { theme: "martin", keywords: ["martin", "c.f. martin"] }], "staff");
  await prisma.$transaction(async (tx) => {
    const log = (action: string, categoryKey: string, detail: object) => tx.categoryLog.create({ data: { action, categoryKey, actorName: actor, detail } });
    await tx.category.create({ data: { key: "MUSICAL_INSTRUMENTS", slug: "musical-instruments", label: "Musical Instruments", blurb: "Guitars, basses, amps, keyboards, synths and everything else you play.", createdByName: actor } });
    await log("CREATE", "MUSICAL_INSTRUMENTS", { label: "Musical Instruments" });
    await tx.category.update({ where: { key: "GUITARS" }, data: { parentKey: "MUSICAL_INSTRUMENTS", label: "Guitars & Basses", sortOrder: 1 } });
    await log("NEST", "GUITARS", { from: null, to: "MUSICAL_INSTRUMENTS", label: "Guitars & Basses" });
    await tx.category.update({ where: { key: "MUSIC_INSTRUMENTS" }, data: { parentKey: "MUSICAL_INSTRUMENTS", slug: "keyboards-synths", label: "Keyboards & Synths", sortOrder: 3 } });
    await log("NEST", "MUSIC_INSTRUMENTS", { from: "MUSIC", to: "MUSICAL_INSTRUMENTS", label: "Keyboards & Synths", slug: "keyboards-synths" });
    for (const [key, slug, label, theme, parentKey, sortOrder] of [
      ["MI_AMPS", "amps-effects", "Amps & Effects", "amps effects", "MUSICAL_INSTRUMENTS", 2],
      ["MI_ORCHESTRAL", "strings-brass-percussion", "Strings, Brass & Percussion", "orchestral instruments", "MUSICAL_INSTRUMENTS", 4],
      ["GUITARS_MARTIN", "martin", "Martin", "martin", "GUITARS", 0],
    ] as const) {
      await tx.category.create({ data: { key, slug, label, theme, parentKey, sortOrder, createdByName: actor } });
      await log("CREATE", key, { label, slug, parentKey, theme });
    }
    const f = await tx.find.updateMany({ where: { category: "MUSIC_INSTRUMENTS" }, data: { category: "MUSICAL_INSTRUMENTS" } });
    const q = await tx.queueItem.updateMany({ where: { category: "MUSIC_INSTRUMENTS" }, data: { category: "MUSICAL_INSTRUMENTS" } });
    await log("MOVE_ITEMS", "MUSICAL_INSTRUMENTS", { from: "MUSIC_INSTRUMENTS", why: "re-sorted into the new tree by refile-themed", finds: f.count, queue: q.count });
    await tx.category.update({ where: { key: "MUSIC" }, data: { slug: "records-audio", label: "Records & Audio" } });
    await log("RENAME", "MUSIC", { from: "Music", to: "Records & Audio", slug: "records-audio" });
    await tx.categorySuggestion.updateMany({ where: { theme: { in: ["MUSIC/Gibson", "MUSIC/Fender", "GUITARS/Martin", "MUSIC/Martin"] }, status: "OPEN" }, data: { status: "DISMISSED" } });
  });
  // Match order: amps before keyboards, guitars and hi-fi ("guitar amp" isn't a guitar, "amplifier" stays hi-fi).
  const all = await prisma.theme.findMany({ orderBy: { position: "asc" } });
  const first = ["amps effects", "orchestral instruments"];
  const kb = all.findIndex((t) => t.theme === "keyboards");
  const rest = all.map((t) => t.theme).filter((t) => !first.includes(t));
  const order = [...rest.slice(0, kb), ...first, ...rest.slice(kb)];
  for (const [pos, theme] of order.entries()) await prisma.theme.update({ where: { theme }, data: { position: 100_000 + pos } });
  for (const [pos, theme] of order.entries()) await prisma.theme.update({ where: { theme }, data: { position: pos } });
  // Guitars' own theme no longer claims amps and pedals.
  const g = await prisma.theme.findUnique({ where: { theme: "guitars" } });
  if (g) await prisma.theme.update({ where: { theme: "guitars" }, data: { keywords: g.keywords.filter((k) => !/\b(amp|amplifier|pedal)\b/.test(k)) } });
  await loadThemes(prisma, { fresh: true });
  say("done");
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
export {};
