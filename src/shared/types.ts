export const MAX_PLAYERS = 30;

export type GamePhase =
  | "lobby"
  | "secret_answer"
  | "reveal_grouping"
  | "round_result"
  | "game_over";

export interface LobbySettings {
  roundTimeSeconds: number;
  targetCows: number;
  useSpanishDeck: boolean;
  aiEnabled: boolean;
}

export interface PlayerPublic {
  id: string;
  name: string;
  cowCount: number;
  hasPinkCow: boolean;
  isHost: boolean;
  isVaquero: boolean;
  isBot: boolean;
  hasSubmitted: boolean;
  connected: boolean;
}

export interface AnswerPublic {
  playerId: string;
  playerName: string;
  text: string | null;
  groupId: string;
}

export interface MergeSuggestion {
  groupIds: [string, string];
  confidence?: number;
  reason: string;
}

export interface RoundPublic {
  question: string;
  phaseEndsAt: number | null;
  answers: AnswerPublic[];
  mergeGroups: Record<string, string[]>;
  resultNames: Record<string, string>;
  lastScoringSummary: ScoringResult | null;
  suggestedMerges: MergeSuggestion[];
  synonymStatus: "idle" | "loading" | "ready" | "unavailable";
  usedFallback: boolean;
}

export interface ScoringResult {
  majorityGroupIds: string[];
  majorityPlayerIds: string[];
  tiedMajority: boolean;
  pinkCowRecipientId: string | null;
  pinkCowMoved: boolean;
  winners: string[];
  blockedAtTarget: string[];
}

export interface RoomPublicState {
  code: string;
  phase: GamePhase;
  paused: boolean;
  settings: LobbySettings;
  players: PlayerPublic[];
  round: RoundPublic | null;
  vaqueroIndex: number;
  customQuestionDraft: string;
  deckRemaining: number;
  questionsAsked: number;
  aiAvailable: boolean;
  generating: boolean;
  questionError: string | null;
}

export interface ClientMessage {
  type: string;
  payload?: unknown;
}

export const DEFAULT_SETTINGS: LobbySettings = {
  roundTimeSeconds: 60,
  targetCows: 8,
  useSpanishDeck: true,
  aiEnabled: false,
};
