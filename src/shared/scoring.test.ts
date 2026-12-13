import { describe, expect, it } from "vitest";
import { computeRoundScoring } from "./scoring.js";

const p = (id: string, cows = 0, pink = false) => ({
  id,
  cowCount: cows,
  hasPinkCow: pink,
});

describe("computeRoundScoring", () => {
  it("mayoría clara: +1 vaca a cada jugador del grupo más grande", () => {
    const groups = [
      { groupId: "a", playerIds: ["1", "2", "3"] },
      { groupId: "b", playerIds: ["4"] },
    ];
    const { updatedPlayers, result } = computeRoundScoring(
      groups,
      [p("1"), p("2"), p("3"), p("4")],
      8,
    );
    expect(result.tiedMajority).toBe(false);
    expect(result.majorityPlayerIds.sort()).toEqual(["1", "2", "3"]);
    expect(updatedPlayers.find((x) => x.id === "1")!.cowCount).toBe(1);
    expect(updatedPlayers.find((x) => x.id === "4")!.cowCount).toBe(0);
  });

  it("empate a la mayoría: nadie gana vaca", () => {
    const groups = [
      { groupId: "a", playerIds: ["1", "2"] },
      { groupId: "b", playerIds: ["3", "4"] },
    ];
    const { updatedPlayers, result } = computeRoundScoring(
      groups,
      [p("1"), p("2"), p("3"), p("4")],
      8,
    );
    expect(result.tiedMajority).toBe(true);
    expect(result.majorityPlayerIds).toEqual([]);
    updatedPlayers.forEach((pl) => expect(pl.cowCount).toBe(0));
  });

  it("Vaca Rosa: un solo jugador con respuesta única la recibe", () => {
    const groups = [
      { groupId: "a", playerIds: ["1", "2", "3"] },
      { groupId: "b", playerIds: ["4"] },
    ];
    const { updatedPlayers, result } = computeRoundScoring(
      groups,
      [p("1"), p("2"), p("3"), p("4", 0, true)],
      8,
    );
    expect(result.pinkCowRecipientId).toBe("4");
    expect(result.pinkCowMoved).toBe(true);
    expect(updatedPlayers.find((x) => x.id === "4")!.hasPinkCow).toBe(true);
    expect(updatedPlayers.find((x) => x.id === "1")!.hasPinkCow).toBe(false);
  });

  it("varias respuestas únicas: la Vaca Rosa no se mueve", () => {
    const groups = [
      { groupId: "a", playerIds: ["1", "2"] },
      { groupId: "b", playerIds: ["3"] },
      { groupId: "c", playerIds: ["4"] },
    ];
    const players = [p("1", 0, true), p("2"), p("3"), p("4")];
    const { updatedPlayers, result } = computeRoundScoring(groups, players, 8);
    expect(result.pinkCowRecipientId).toBeNull();
    expect(result.pinkCowMoved).toBe(false);
    expect(updatedPlayers.find((x) => x.id === "1")!.hasPinkCow).toBe(true);
  });

  it("victoria con 8 vacas sin Vaca Rosa", () => {
    const groups = [{ groupId: "a", playerIds: ["1", "2"] }];
    const { result } = computeRoundScoring(
      groups,
      [p("1", 7), p("2", 5)],
      8,
    );
    expect(result.winners).toEqual(["1"]);
    expect(result.blockedAtTarget).toEqual([]);
  });

  it("8+ vacas con Vaca Rosa: bloqueado hasta perderla", () => {
    const groups = [
      { groupId: "a", playerIds: ["1"] },
      { groupId: "b", playerIds: ["2", "3"] },
    ];
    const { result, updatedPlayers } = computeRoundScoring(
      groups,
      [p("1", 7, true), p("2"), p("3")],
      8,
    );
    expect(updatedPlayers.find((x) => x.id === "1")!.cowCount).toBe(7);
    expect(result.winners).toEqual([]);
    expect(result.blockedAtTarget).toEqual([]);
    expect(result.pinkCowRecipientId).toBe("1");
  });

  it("bloqueado en la meta si tiene la Vaca Rosa", () => {
    const groups = [{ groupId: "a", playerIds: ["1", "2"] }];
    const { result } = computeRoundScoring(
      groups,
      [p("1", 8, true), p("2", 4)],
      8,
    );
    expect(result.winners).toEqual([]);
    expect(result.blockedAtTarget).toEqual(["1"]);
  });

  it("desbloqueo: al pasar la Vaca Rosa, puede ganar", () => {
    const groups = [{ groupId: "a", playerIds: ["1", "2"] }];
    const afterPass = computeRoundScoring(
      groups,
      [p("1", 8, false), p("2", 3, true)],
      8,
    );
    expect(afterPass.result.winners).toEqual(["1"]);
  });
});