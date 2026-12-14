import { describe, expect, it } from "vitest";
import { answerMatch, normalizeAnswer, questionKey, similarityScore } from "./normalize.js";

describe("normalización y sugerencias", () => {
  it("ignora mayúsculas, tildes y espacios", () => {
    expect(normalizeAnswer("  Café   AZÚCAR ")).toBe("cafe azucar");
  });
  it("detecta respuestas con palabras compartidas", () => {
    expect(similarityScore("pizza de queso", "queso pizza")).toBeGreaterThanOrEqual(0.5);
    expect(similarityScore("playa", "montaña")).toBe(0);
  });
  it("distingue la ñ y evita sugerir números o palabras cortas por una sola letra", () => {
    expect(normalizeAnswer("año")).not.toBe(normalizeAnswer("ano"));
    expect(answerMatch("2025", "2026")).toBeUndefined();
    expect(answerMatch("sol", "sal")).toBeUndefined();
    expect(answerMatch("el carro", "auto")?.reason).toContain("sinónimos");
    expect(answerMatch("playa", "palya")?.reason).toContain("escritura");
  });

  it("detecta reformulaciones frecuentes de una pregunta", () => {
    expect(questionKey("¿Cuál es tu comida preferida?")).toBe(questionKey("Tu comida favorita"));
    expect(questionKey("Nombra un color de carro")).toBe(questionKey("Un color de coche"));
  });
});
