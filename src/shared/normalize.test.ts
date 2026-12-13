import { describe, expect, it } from "vitest";
import { normalizeAnswer, similarityScore } from "./normalize.js";

describe("normalización y sugerencias", () => {
  it("ignora mayúsculas, tildes y espacios", () => {
    expect(normalizeAnswer("  Café   AZÚCAR ")).toBe("cafe azucar");
  });
  it("detecta respuestas con palabras compartidas", () => {
    expect(similarityScore("pizza de queso", "queso pizza")).toBeGreaterThanOrEqual(0.5);
    expect(similarityScore("playa", "montaña")).toBe(0);
  });
});
