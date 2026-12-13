import { describe, expect, it } from "vitest";
import { GameRoom } from "./room.js";

describe("agrupación de sala", () => {
  it("permite salir en lobby y reasigna anfitrión", () => {
    const room = new GameRoom("TEST2");
    const host = room.addPlayer("Host", true);
    const guest = room.addPlayer("Guest", false);
    expect(room.removePlayer(host.id)).toBe(true);
    expect(room.players.has(host.id)).toBe(false);
    expect(room.players.get(guest.id)?.isHost).toBe(true);
  });

  it("sugiere fusionar respuestas parecidas y permite separar", () => {
    const room = new GameRoom("TEST1");
    const a = room.addPlayer("A", true);
    const b = room.addPlayer("B", false);
    const c = room.addPlayer("C", false);
    room.startRound("Pregunta");
    room.submitAnswer(a.id, "pizza de queso");
    room.submitAnswer(b.id, "queso pizza");
    room.submitAnswer(c.id, "montaña");
    room.onSecretPhaseEnd();
    const suggestion = room.getSuggestedMerges()[0];
    expect(suggestion?.confidence).toBeGreaterThanOrEqual(50);
    const [first, second] = suggestion!.groupIds;
    expect(room.mergeAnswerGroups([second!], first!)).toBe(true);
    const merged = room.mergeGroups.get(first!);
    expect(merged?.size).toBe(2);
    expect(room.splitAnswerGroup(first!, [a.id])).toBe(true);
    expect(room.mergeGroups.size).toBe(3);
  });
});
