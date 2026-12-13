import type { ScoringResult } from "./types.js";

export interface PlayerScoreInput {
  id: string;
  cowCount: number;
  hasPinkCow: boolean;
}

export interface GroupForScoring {
  groupId: string;
  playerIds: string[];
}

/**
 * Reglas oficiales de Mente Vacuna / Herd Mentality.
 * @param groups grupos confirmados por el vaquero (cada grupo = respuestas equivalentes)
 */
export function computeRoundScoring(
  groups: GroupForScoring[],
  players: PlayerScoreInput[],
  targetCows: number,
): { updatedPlayers: PlayerScoreInput[]; result: ScoringResult } {
  const sizes = groups.map((g) => ({ groupId: g.groupId, size: g.playerIds.length }));
  const maxSize = sizes.length ? Math.max(...sizes.map((s) => s.size)) : 0;
  const topGroups = sizes.filter((s) => s.size === maxSize && maxSize > 0);
  const tiedMajority = topGroups.length > 1;

  const updated = players.map((p) => ({ ...p }));
  const byId = new Map(updated.map((p) => [p.id, p]));

  let majorityPlayerIds: string[] = [];
  if (!tiedMajority && maxSize > 0) {
    const winGroup = topGroups[0]!;
    const winGroupFull = groups.find((g) => g.groupId === winGroup.groupId)!;
    majorityPlayerIds = [...winGroupFull.playerIds];
    for (const pid of majorityPlayerIds) {
      const pl = byId.get(pid);
      if (pl) pl.cowCount += 1;
    }
  }

  const uniqueGroups = groups.filter((g) => g.playerIds.length === 1);
  const pinkCowRecipientId =
    uniqueGroups.length === 1 ? uniqueGroups[0]!.playerIds[0]! : null;
  let pinkCowMoved = false;
  if (pinkCowRecipientId) {
    for (const p of updated) {
      if (p.hasPinkCow) p.hasPinkCow = false;
    }
    const recipient = byId.get(pinkCowRecipientId);
    if (recipient) {
      recipient.hasPinkCow = true;
      pinkCowMoved = true;
    }
  }

  const winners: string[] = [];
  const blockedAtTarget: string[] = [];
  for (const p of updated) {
    if (p.cowCount >= targetCows && !p.hasPinkCow) {
      winners.push(p.id);
    } else if (p.cowCount >= targetCows && p.hasPinkCow) {
      blockedAtTarget.push(p.id);
    }
  }

  return {
    updatedPlayers: updated,
    result: {
      majorityGroupIds: tiedMajority ? [] : topGroups.map((t) => t.groupId),
      majorityPlayerIds,
      tiedMajority,
      pinkCowRecipientId,
      pinkCowMoved,
      winners,
      blockedAtTarget,
    },
  };
}