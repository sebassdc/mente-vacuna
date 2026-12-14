import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameRoom, RECONNECT_MS } from "./room.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

function setup(size: number) {
  const changed = vi.fn();
  const room = new GameRoom("PRUEB", undefined, changed);
  const players = Array.from({ length: size }, (_, i) => room.addPlayer("Persona " + i, i === 0));
  return { room, players, changed };
}

describe.each([3, 5, 20, 30])("salas de %i jugadores", size => {
  it.each(["lobby", "secret_answer", "reveal_grouping", "round_result", "game_over"])(
    "deja salir al anfitrión y al resto en %s", phase => {
      const { room, players } = setup(size);
      if (phase === "game_over") room.settings.targetCows = 1;
      if (phase !== "lobby") room.startRound("¿Qué fruta?");
      if (phase !== "lobby" && phase !== "secret_answer") {
        for (const p of players) room.submitAnswer(p.id, "mango");
        if (phase !== "reveal_grouping") room.confirmScores();
      }
      expect(room.phase).toBe(phase);
      const summary = structuredClone(room.lastScoring);
      for (const [i, player] of players.entries()) {
        expect(player.isHost).toBe(true);
        expect(room.removePlayer(player.id)).toBe(true);
        expect(room.removePlayer(player.id)).toBe(false);
        expect(room.reconnect(player.token)).toBeUndefined();
        expect(room.playerGroup.has(player.id)).toBe(false);
        for (const group of room.mergeGroups.values()) {
          expect(group.size).toBeGreaterThan(0);
          expect(group.has(player.id)).toBe(false);
        }
        expect(room.lastScoring).toEqual(summary);
        if (summary) {
          expect(room.toPublic().round?.resultNames[player.id]).toBe(player.name);
          expect(players.slice(i + 1).every(p => p.cowCount === 1)).toBe(true);
        }
      }
      expect(room.humanCount).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });

  it("reserva puestos, cancela el vencimiento al volver y limpia abandonos simultáneos", () => {
    const { room, players } = setup(size);
    room.startRound();
    for (const p of players) room.setDisconnected(p.id);
    expect(room.paused).toBe(true);
    vi.advanceTimersByTime(RECONNECT_MS - 1);
    expect(room.players.size).toBe(size);
    const last = players.at(-1)!;
    expect(room.reconnect(last.token)?.isHost).toBe(true);
    vi.advanceTimersByTime(1);
    expect(room.players.size).toBe(1);
    expect(room.reconnect(players[0].token)).toBeUndefined();
    expect(last.connected).toBe(true);
    room.setDisconnected(last.id);
    vi.advanceTimersByTime(RECONNECT_MS);
    expect(room.players.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("congela el tiempo y las respuestas hasta que vuelva la tercera persona", () => {
  const { room, players: [a, b, c] } = setup(3);
  room.startRound();
  room.submitAnswer(a.id, "uno");
  vi.advanceTimersByTime(15_000);
  room.setDisconnected(b.id);
  expect(room.phaseEndsAt).toBeNull();
  room.submitAnswer(c.id, "dos");
  expect(c.submitted).toBe(false);
  vi.advanceTimersByTime(70_000);
  expect(room.phase).toBe("secret_answer");
  room.reconnect(b.token);
  expect(room.phaseEndsAt).toBe(Date.now() + 45_000);
  vi.advanceTimersByTime(45_000);
  expect(room.phase).toBe("reveal_grouping");
  expect(a.answerText).toBe("uno");
});

it("revela al salir la última persona pendiente y respeta las fusiones tras otra salida", () => {
  const { room, players: [a, b, c, d, e] } = setup(5);
  room.startRound();
  for (const [p, text] of [[a, "pizza"], [b, "piza"], [c, "pan"], [d, "pan"]] as const)
    room.submitAnswer(p.id, text);
  room.removePlayer(e.id);
  expect(room.phase).toBe("reveal_grouping");
  const [first, second] = room.getSuggestedMerges()[0].groupIds;
  room.mergeAnswerGroups([first], second);
  room.removePlayer(c.id);
  expect(room.getSuggestedMerges()).toEqual([]);
  expect(room.confirmScores()).toBe(true);
  expect(room.lastScoring?.pinkCowRecipientId).toBe(d.id);
  expect(a.cowCount).toBe(1);
  expect(b.cowCount).toBe(1);
});

it("pausa la revisión, permite reconectar y descarta la ronda si entra un reemplazo", () => {
  const { room, players: [a, b, c] } = setup(3);
  room.startRound();
  room.onSecretPhaseEnd();
  room.setDisconnected(a.id);
  expect(room.confirmScores()).toBe(false);
  room.reconnect(a.token);
  expect(room.paused).toBe(false);
  room.removePlayer(c.id);
  expect(room.paused).toBe(true);
  b.cowCount = 3;
  room.addBot();
  expect(room.phase).toBe("lobby");
  expect(room.toPublic().round).toBeNull();
  expect(b.cowCount).toBe(3);
  expect(room.canStart()).toBe(true);
});

it("nunca deja la sala a cargo de un bot y cancela temporizadores al cerrarla", () => {
  const { room, players: [host] } = setup(1);
  room.addBot();
  room.addBot();
  const other = room.addPlayer("Ana", false);
  room.startRound();
  room.setDisconnected(host.id);
  expect(other.isHost).toBe(true);
  expect(room.getVaquero()).toBe(other);
  room.dispose();
  expect(vi.getTimerCount()).toBe(0);
  expect(room.players.size).toBe(0);
});

it("ignora generaciones pendientes tras reiniciar o cerrar la sala", async () => {
  const changed = vi.fn();
  const room = new GameRoom("TEST1", {
    questions: async () => ["¿Qué fruta?"],
    synonyms: async () => [],
  }, changed);
  const a = room.addPlayer("Ana", true);
  room.addBot();
  room.addBot();
  room.setAI(true);
  room.setPrivateNotes(a.id, "privado");
  room.startRound();
  room.restart();
  await Promise.resolve();
  expect(room.getPrivateNotes(a.id)).toBe("privado");
  expect(room.canStart()).toBe(true);
  room.startRound();
  room.dispose();
  await Promise.resolve();
  expect(changed).not.toHaveBeenCalled();
  expect(room.phase).toBe("lobby");
  expect(vi.getTimerCount()).toBe(0);
});

it("una reserva sin respuesta no bloquea la revelación ni recibe la Vaca Rosa", () => {
  const { room, players } = setup(5);
  room.startRound();
  room.submitAnswer(players[0].id, "uva");
  room.setDisconnected(players[0].id);
  for (const p of players.slice(1, 4)) room.submitAnswer(p.id, "uva");
  expect(room.phase).toBe("secret_answer");
  room.setDisconnected(players[4].id);
  expect(room.phase).toBe("reveal_grouping");
  expect(room.playerGroup.has(players[4].id)).toBe(false);
  expect(room.confirmScores()).toBe(true);
  expect(players[0].cowCount).toBe(1);
  expect(room.lastScoring?.pinkCowRecipientId).toBeNull();
  expect(room.reconnect(players[4].token)?.cowCount).toBe(0);
});
