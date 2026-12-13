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