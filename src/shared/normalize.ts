/** Las vocales con tilde suelen variar al escribir. La ñ es una letra distinta. */
export function normalizeAnswer(text: string): string {
  return text.trim().toLowerCase().normalize("NFC")
    .replace(/[áéíóúü]/g, c => c.normalize("NFD")[0])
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

const aliases = [
  ["carro", "auto", "automovil", "coche"],
  ["celular", "movil", "telefono movil", "telefono celular"],
  ["computador", "computadora", "ordenador"],
  ["nevera", "refrigerador", "heladera"],
  ["gafas", "anteojos", "lentes"],
  ["aguacate", "palta"],
  ["maiz", "choclo"],
  ["perro", "can"],
  ["futbol", "balompie"],
  ["autobus", "bus", "colectivo"],
];

function words(text: string): string {
  return normalizeAnswer(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// Admit one insertion, deletion, substitution or adjacent transposition.
function oneEdit(a: string, b: string): boolean {
  if (a.length > b.length) return oneEdit(b, a);
  if (a.length < 4 || b.length - a.length > 1 || /\d/.test(a + b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

export function answerMatch(left: string, right: string) {
  const a = words(left).replace(/^(el|la|los|las|un|una) /, "");
  const b = words(right).replace(/^(el|la|los|las|un|una) /, "");
  if (!a || !b) return;
  if (a === b) return { reason: "Mismas palabras", confidence: 100 };
  if (aliases.some(set => set.includes(a) && set.includes(b))) {
    return { reason: "Posibles sinónimos", confidence: 95 };
  }
  if (oneEdit(a, b)) return { reason: "Posible error de escritura", confidence: 85 };
  const score = similarityScore(a, b);
  if (score >= 0.65) return { reason: "Palabras en común", confidence: Math.round(score * 100) };
}

export function questionKey(question: string): string {
  return words(question)
    .replace(/^(?:dime|nombra|nombre|menciona|di|elige|cual es|que es) /, "")
    .replace(/^(?:un|una|el|la) /, "")
    .replace(/\b(?:preferida|preferido)\b/g, "favorito")
    .replace(/\bfavorita\b/g, "favorito")
    .split(" ").map(word => aliases.find(set => set.includes(word))?.[0] ?? word).join(" ");
}

export function similarQuestion(a: string, b: string): boolean {
  return a === b || similarityScore(a, b) >= 0.8;
}
