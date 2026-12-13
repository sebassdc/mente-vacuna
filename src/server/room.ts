import { v4 as uuidv4 } from "uuid";
import { autoGroupKey, similarityScore } from "../shared/normalize.js";
import { computeRoundScoring } from "../shared/scoring.js";
import { SPANISH_QUESTIONS, shuffleDeck } from "../shared/questions.js";
import {
  DEFAULT_SETTINGS,
  type GamePhase,
  type LobbySettings,
  type RoomPublicState,
  type RoundPublic,
  type ScoringResult,
} from "../shared/types.js";

interface PlayerInternal {
  id: string;
  token: string;
  name: string;
  cowCount: number;
  hasPinkCow: boolean;
  isHost: boolean;
  isBot: boolean;
  connected: boolean;
  notes: string;
  answerText: string | null;
  submitted: boolean;
}

export class GameRoom {
  readonly code: string;
  phase: GamePhase = "lobby";
  settings: LobbySettings = { ...DEFAULT_SETTINGS };
  readonly players: Map<string, PlayerInternal> = new Map();
  private deck: string[] = shuffleDeck(SPANISH_QUESTIONS);
  vaqueroIndex = 0;
  roundQuestion = "";
  phaseEndsAt: number | null = null;
  /** groupId -> playerIds */
  mergeGroups: Map<string, Set<string>> = new Map();
  /** playerId -> groupId */
  playerGroup: Map<string, string> = new Map();
  customQuestionDraft = "";
  lastScoring: ScoringResult | null = null;
  private phaseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(code: string) {
    this.code = code;
  }

  addPlayer(name: string, isHost: boolean): PlayerInternal {
    const token = uuidv4();
    const id = uuidv4();
    const player: PlayerInternal = {
      id,
      token,
      name,
      cowCount: 0,
      hasPinkCow: false,
      isHost,
      isBot: false,
      connected: true,
      notes: "",
      answerText: null,
      submitted: false,
    };
    if (this.players.size === 0) player.isHost = true;
    this.players.set(id, player);
    return player;
  }

  addBot(): void {
    const n = this.players.size + 1;
    const bot = this.addPlayer(`Bot ${n}`, false);
    bot.isBot = true;
  }

  getByToken(token: string): PlayerInternal | undefined {
    for (const p of this.players.values()) {
      if (p.token === token) return p;
    }
    return undefined;
  }

  reconnect(token: string): PlayerInternal | undefined {
    const p = this.getByToken(token);
    if (p) p.connected = true;
    return p;
  }

  setDisconnected(playerId: string): void {
    const p = this.players.get(playerId);
    if (p) p.connected = false;
  }

  removePlayer(playerId: string): boolean {
    const player = this.players.get(playerId);
    if (!player || this.phase !== "lobby") return false;
    const wasHost = player.isHost;
    this.players.delete(playerId);
    if (wasHost) {
      const next = [...this.players.values()].find((p) => !p.isBot) ?? [...this.players.values()][0];
      if (next) next.isHost = true;
    }
    if (this.players.size > 0) this.vaqueroIndex %= this.players.size;
    return true;
  }

  canStart(): boolean {
    return this.players.size >= 3 && this.phase === "lobby";
  }

  getVaquero(): PlayerInternal | undefined {
    const list = [...this.players.values()].filter((p) => p.connected || p.isBot);
    if (!list.length) return undefined;
    return list[this.vaqueroIndex % list.length];
  }

  drawQuestion(custom?: string): string {
    if (custom?.trim()) return custom.trim();
    if (this.deck.length === 0) this.deck = shuffleDeck(SPANISH_QUESTIONS);
    return this.deck.pop() ?? "Algo divertido";
  }

  startRound(customQuestion?: string): boolean {
    const vaquero = this.getVaquero();
    if (!vaquero) return false;
    this.roundQuestion = this.drawQuestion(customQuestion);
    this.phase = "secret_answer";
    this.lastScoring = null;
    this.mergeGroups.clear();
    this.playerGroup.clear();
    for (const p of this.players.values()) {
      p.answerText = null;
      p.submitted = false;
    }
    this.phaseEndsAt = Date.now() + this.settings.roundTimeSeconds * 1000;
    this.schedulePhaseEnd();
    return true;
  }

  private schedulePhaseEnd(): void {
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    if (this.phase === "secret_answer" && this.phaseEndsAt) {
      const ms = Math.max(0, this.phaseEndsAt - Date.now());
      this.phaseTimer = setTimeout(() => this.onSecretPhaseEnd(), ms);
    }
  }

  submitAnswer(playerId: string, text: string): void {
    if (this.phase !== "secret_answer") return;
    const p = this.players.get(playerId);
    if (!p || p.submitted) return;
    p.answerText = text.trim().slice(0, 120);
    p.submitted = true;
    if ([...this.players.values()].every((pl) => pl.submitted || pl.isBot)) {
      this.fillBotAnswers();
      if ([...this.players.values()].every((pl) => pl.submitted)) {
        this.onSecretPhaseEnd();
      }
    }
  }

  private fillBotAnswers(): void {
    const samples = ["perro", "pizza", "azul", "playa", "fútbol", "café", "gato"];
    for (const p of this.players.values()) {
      if (p.isBot && !p.submitted) {
        p.answerText = samples[Math.floor(Math.random() * samples.length)]!;
        p.submitted = true;
      }
    }
  }

  onSecretPhaseEnd(): void {
    if (this.phase !== "secret_answer") return;
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.fillBotAnswers();
    for (const p of this.players.values()) {
      if (!p.submitted) {
        p.answerText = p.answerText ?? "";
        p.submitted = true;
      }
    }
    this.buildAutoGroups();
    this.phase = "reveal_grouping";
    this.phaseEndsAt = null;
  }

  private buildAutoGroups(): void {
    this.mergeGroups.clear();
    this.playerGroup.clear();
    const byKey = new Map<string, string[]>();
    for (const p of this.players.values()) {
      const text = p.answerText ?? "";
      const key = autoGroupKey(text) || `empty-${p.id}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key)!.push(p.id);
    }
    for (const [, ids] of byKey) {
      const gid = uuidv4().slice(0, 8);
      this.mergeGroups.set(gid, new Set(ids));
      for (const id of ids) this.playerGroup.set(id, gid);
    }
  }

  mergeAnswerGroups(sourceGroupIds: string[], targetGroupId: string): boolean {
    if (this.phase !== "reveal_grouping") return false;
    const target = this.mergeGroups.get(targetGroupId);
    if (!target) return false;
    for (const sid of sourceGroupIds) {
      if (sid === targetGroupId) continue;
      const src = this.mergeGroups.get(sid);
      if (!src) continue;
      for (const pid of src) {
        target.add(pid);
        this.playerGroup.set(pid, targetGroupId);
      }
      this.mergeGroups.delete(sid);
    }
    return true;
  }

  splitAnswerGroup(groupId: string, playerIds: string[]): boolean {
    if (this.phase !== "reveal_grouping") return false;
    const group = this.mergeGroups.get(groupId);
    if (!group || playerIds.length === 0 || playerIds.length >= group.size || playerIds.some((id) => !group.has(id))) return false;
    const nextId = uuidv4().slice(0, 8);
    playerIds.forEach((id) => group.delete(id));
    this.mergeGroups.set(nextId, new Set(playerIds));
    playerIds.forEach((id) => this.playerGroup.set(id, nextId));
    return true;
  }

  getSuggestedMerges(): Array<{ groupIds: string[]; confidence: number; reason: string }> {
    const entries = [...this.mergeGroups.entries()];
    const suggestions: Array<{ groupIds: string[]; confidence: number; reason: string }> = [];
    for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
      const a = [...entries[i]![1]].map((id) => this.players.get(id)?.answerText ?? "").join(" ");
      const b = [...entries[j]![1]].map((id) => this.players.get(id)?.answerText ?? "").join(" ");
      const confidence = similarityScore(a, b);
      if (confidence >= 0.5) suggestions.push({ groupIds: [entries[i]![0], entries[j]![0]], confidence: Math.round(confidence * 100), reason: "Comparten palabras clave" });
    }
    return suggestions.sort((a, b) => b.confidence - a.confidence).slice(0, 6);
  }

  confirmScores(): boolean {
    if (this.phase !== "reveal_grouping") return false;
    const groups = [...this.mergeGroups.entries()].map(([groupId, set]) => ({
      groupId,
      playerIds: [...set],
    }));
    const input = [...this.players.values()].map((p) => ({
      id: p.id,
      cowCount: p.cowCount,
      hasPinkCow: p.hasPinkCow,
    }));
    const { updatedPlayers, result } = computeRoundScoring(
      groups,
      input,
      this.settings.targetCows,
    );
    for (const up of updatedPlayers) {
      const pl = this.players.get(up.id);
      if (pl) {
        pl.cowCount = up.cowCount;
        pl.hasPinkCow = up.hasPinkCow;
      }
    }
    this.lastScoring = result;
    this.phase = "round_result";
    if (result.winners.length > 0) {
      this.phase = "game_over";
    }
    return true;
  }

  nextRound(): void {
    if (this.phase !== "round_result") return;
    const list = [...this.players.values()];
    this.vaqueroIndex = (this.vaqueroIndex + 1) % Math.max(1, list.length);
    this.phase = "lobby";
    this.roundQuestion = "";
    this.lastScoring = null;
  }

  playAgain(): void {
    for (const p of this.players.values()) {
      p.cowCount = 0;
      p.hasPinkCow = false;
      p.answerText = null;
      p.submitted = false;
    }
    this.vaqueroIndex = 0;
    this.deck = shuffleDeck(SPANISH_QUESTIONS);
    this.phase = "lobby";
    this.lastScoring = null;
    this.roundQuestion = "";
  }

  toPublic(forPlayerId?: string): RoomPublicState {
    const vaquero = this.getVaquero();
    const players = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      cowCount: p.cowCount,
      hasPinkCow: p.hasPinkCow,
      isHost: p.isHost,
      isVaquero: vaquero?.id === p.id,
      isBot: p.isBot,
      hasSubmitted: p.submitted,
      connected: p.connected,
    }));

    let round: RoundPublic | null = null;
    if (this.phase !== "lobby" || this.roundQuestion) {
      const showAnswers =
        this.phase === "reveal_grouping" ||
        this.phase === "round_result" ||
        this.phase === "game_over";
      const answers = showAnswers
        ? [...this.players.values()].map((p) => ({
            playerId: p.id,
            playerName: p.name,
            text: p.answerText,
            groupId: this.playerGroup.get(p.id) ?? "",
          }))
        : [...this.players.values()].map((p) => ({
            playerId: p.id,
            playerName: p.name,
            text: null,
            groupId: "",
          }));
      round = {
        question: this.roundQuestion,
        phaseEndsAt: this.phaseEndsAt,
        answers,
        mergeGroups: Object.fromEntries(
          [...this.mergeGroups.entries()].map(([k, v]) => [k, [...v]]),
        ),
        lastScoringSummary: this.lastScoring,
        suggestedMerges: this.getSuggestedMerges(),
      };
    } else if (this.lastScoring) {
      round = {
        question: this.roundQuestion,
        phaseEndsAt: null,
        answers: [],
        mergeGroups: {},
        lastScoringSummary: this.lastScoring,
        suggestedMerges: [],
      };
    }

    return {
      code: this.code,
      phase: this.phase,
      settings: this.settings,
      players,
      round,
      vaqueroIndex: this.vaqueroIndex,
      customQuestionDraft: this.customQuestionDraft,
      deckRemaining: this.deck.length,
    };
  }

  getPrivateNotes(playerId: string): string {
    return this.players.get(playerId)?.notes ?? "";
  }

  setPrivateNotes(playerId: string, notes: string): void {
    const p = this.players.get(playerId);
    if (p) p.notes = notes.slice(0, 8000);
  }
}
