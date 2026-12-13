/** Normaliza respuestas para agrupación automática básica. */
export function normalizeAnswer(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ");
}

export function autoGroupKey(text: string): string {
  return normalizeAnswer(text);
}

export function similarityScore(a: string, b: string): number {
  const left = new Set(normalizeAnswer(a).split(" ").filter(Boolean));
  const right = new Set(normalizeAnswer(b).split(" ").filter(Boolean));
  if (!left.size || !right.size) return 0;
  const intersection = [...left].filter((word) => right.has(word)).length;
  return intersection / new Set([...left, ...right]).size;
}
