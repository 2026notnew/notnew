/** A hold's id and its reason in plain words, e.g. "R9: Raider Moto (sold stock?)" or "P3: photo didn't load at import". */
export function holdWords(reason: string): { id: string; words: string } {
  const id = reason.split(":")[0];
  if (id === "P3") return { id, words: "Photo didn't load when it was imported (the shop may have refused or timed out). Check the listing's photo, then release or reject." };
  const rest = reason.slice(id.length + 1).trim();
  return { id, words: rest || reason };
}

/** Short label for a row: "Held: photo didn't load". */
export function holdLabel(reason: string): string {
  const id = reason.split(":")[0];
  if (id === "P3") return "Held: photo didn't load";
  return `Held ${id}`;
}

