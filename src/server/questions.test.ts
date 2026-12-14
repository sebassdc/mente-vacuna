import { afterEach, describe, expect, it, vi } from "vitest";
import { questionKey } from "../shared/normalize.js";
import { QuestionDeck } from "./questionDeck.js";
import { GameRoom } from "./room.js";
import type { GameAI } from "./openrouter.js";

function setup(overrides: Partial<GameAI> = {}) {
  const ai: GameAI = {
    questions: vi.fn(async () => ["¿Qué llevarías de paseo?", "¿Qué te da risa?"]),
    synonyms: vi.fn(async () => []),
    ...overrides,
  };
  const changed = vi.fn();
  const room = new GameRoom("TEST1", ai, changed);
  const players = ["Ana", "Beto", "Carla"].map((name, i) => room.addPlayer(name, i === 0));
  const answer = (...texts: string[]) => texts.forEach((text, i) => room.submitAnswer(players[i].id, text));
  room.setAI(true);
  return { room, players, answer, ai, changed };
}

afterEach(() => vi.useRealTimers());

describe("historial de la sala", () => {
  it("agota el mazo sin reciclar cartas y permite seguir con una pregunta propia", () => {
    const deck = new QuestionDeck();
    const seen = new Set<string>();
    while (deck.remaining > 0) {
      const q = questionKey(deck.draw()!);
      expect(seen.has(q)).toBe(false);
      seen.add(q);
    }
    expect(seen.size).toBeGreaterThan(60);
    expect(deck.draw()).toBeUndefined();
    expect(deck.draw("¿Qué llevarías a Marte?")).toBeTruthy();
  });

  it("retira equivalentes del mazo, de las preguntas propias y del lote", () => {
    const deck = new QuestionDeck();
    const initial = deck.remaining;
    expect(deck.draw("¿Nombra un océano?")).toBeTruthy();
    expect(deck.remaining).toBe(initial - 1);
    expect(deck.draw("  UN OCEANO! ")).toBeUndefined();
    deck.addBatch(["Nombre un océano", "¿Qué comerías en la playa?", "¿Qué comerías en la playa hoy?"]);
    expect(deck.draw(undefined, true)).toBe("¿Qué comerías en la playa?");
    expect(deck.hasGenerated).toBe(false);
  });

  it("conserva el historial al volver a jugar y no revela el lote pendiente", async () => {
    const { room, ai, answer } = setup();
    room.settings.targetCows = 1;
    room.startRound("¿Un color?");
    answer("rojo", "rojo", "rojo");
    room.confirmScores();
    room.playAgain();
    expect(room.startRound("Color")).toBe(false);
    expect(room.toPublic().questionError).toContain("ya salió");
    expect(room.startRound()).toBe(true);
    expect(room.startRound()).toBe(false);
    expect(room.phaseEndsAt).toBeNull();
    await Promise.resolve();
    expect(ai.questions).toHaveBeenCalledWith(["¿Un color?"]);
    expect(room.roundQuestion).toBe("¿Qué llevarías de paseo?");
    expect(JSON.stringify(room.toPublic())).not.toContain("risa");
    answer("pan", "pan", "pan");
    room.confirmScores();
    room.playAgain();
    room.startRound();
    expect(room.roundQuestion).toBe("¿Qué te da risa?");
    expect(ai.questions).toHaveBeenCalledTimes(1);
    room.onSecretPhaseEnd();
  });

  it("usa una carta sin repetir si falla la generación", async () => {
    const { room } = setup({ questions: async () => { throw new Error("timeout"); } });
    room.startRound();
    await Promise.resolve();
    expect(room.toPublic().round?.usedFallback).toBe(true);
    expect(room.phase).toBe("secret_answer");
    room.onSecretPhaseEnd();
  });

  it("espera a tener tres participantes y no consume la pregunta si alguien sale", async () => {
    const { room, players } = setup();
    room.startRound();
    room.removePlayer(players[2].id);
    await Promise.resolve();
    expect(room.toPublic()).toMatchObject({ phase: "lobby", generating: false, questionsAsked: 0 });
  });
});

describe("revisión de respuestas", () => {
  it("sin IA reconoce erratas y sinónimos sin modificar puntajes ni grupos", () => {
    const { room, ai, answer } = setup();
    room.setAI(false);
    room.startRound();
    answer("carro", "caror", "auto");
    expect(room.mergeGroups.size).toBe(3);
    const matches = room.getSuggestedMerges();
    expect(matches).toHaveLength(2);
    room.dismissSuggestion(...matches[0].groupIds);
    expect(room.getSuggestedMerges()).toHaveLength(1);
    expect(ai.questions).not.toHaveBeenCalled();
    expect(ai.synonyms).not.toHaveBeenCalled();
    room.confirmScores();
    expect(room.lastScoring?.majorityPlayerIds).toEqual([]);
  });

  it("solo envía texto revelado, una vez por ronda, incluso si se agota el tiempo", async () => {
    vi.useFakeTimers();
    const { room, players, answer, ai, changed } = setup();
    room.setPrivateNotes(players[0].id, "secreto");
    room.startRound("¿Una fruta?");
    answer("frutilla", "fresa");
    expect(ai.synonyms).not.toHaveBeenCalled();
    expect(JSON.stringify(room.toPublic())).not.toContain("frutilla");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(changed).toHaveBeenCalled();
    expect(room.toPublic().phase).toBe("reveal_grouping");
    room.onSecretPhaseEnd();
    expect(ai.synonyms).toHaveBeenCalledTimes(1);
    expect(ai.synonyms).toHaveBeenCalledWith("¿Una fruta?", ["frutilla", "fresa"]);
  });

  it("descarta resultados tardíos después de una edición y al cambiar de ronda", async () => {
    let finish!: (pairs: [number, number][]) => void;
    const { room, answer } = setup({ synonyms: () => new Promise(resolve => { finish = resolve; }) });
    room.startRound("¿Una fruta?");
    answer("frutilla", "fresa", "pera");
    const [a, , c] = [...room.mergeGroups.keys()];
    room.mergeAnswerGroups([c], a);
    finish([[0, 1]]);
    await Promise.resolve();
    expect(room.getSuggestedMerges()).toEqual([]);
    room.confirmScores();
    room.nextRound();
    room.startRound("¿Un postre?");
    answer("pastel", "torta", "helado");
    const old = finish;
    room.confirmScores();
    room.nextRound();
    room.startRound("¿Una bebida?");
    answer("agua", "soda", "café");
    old([[0, 1]]);
    await Promise.resolve();
    expect(room.getSuggestedMerges()).toEqual([]);
    finish([[0, 1], [1, 0]]);
    await Promise.resolve();
    expect(room.getSuggestedMerges()).toHaveLength(1);
  });

  it("mantiene las sugerencias locales y la puntuación si falla OpenRouter", async () => {
    const { room, answer } = setup({ synonyms: async () => { throw new Error(); } });
    room.startRound("¿Una comida?");
    answer("piza", "pizza", "pan");
    await Promise.resolve();
    expect(room.toPublic().round?.synonymStatus).toBe("unavailable");
    const [a, b] = room.getSuggestedMerges()[0].groupIds;
    room.mergeAnswerGroups([b], a);
    room.confirmScores();
    expect(room.lastScoring?.majorityPlayerIds).toHaveLength(2);
  });
});
