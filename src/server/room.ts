import { v4 as uuidv4 } from "uuid";
import { autoGroupKey, answerMatch } from "../shared/normalize.js";
import { computeRoundScoring } from "../shared/scoring.js";
import { QuestionDeck } from "./questionDeck.js";
import type { GameAI } from "./openrouter.js";
import {
  DEFAULT_SETTINGS,
  type GamePhase,
  type MergeSuggestion,
  type LobbySettings,
  type RoomPublicState,
  type RoundPublic,
  type ScoringResult,
} from "../shared/types.js";

export const RECONNECT_MS = 90_000;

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
  private deck = new QuestionDeck();
  private generating = false;
  private questionError: string | null = null;
  private usedFallback = false;
  private synonymStatus: RoundPublic["synonymStatus"] = "idle";
  private suggestions: (MergeSuggestion & { dismissed?: boolean })[] = [];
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

  private readonly reservations = new Map<string, ReturnType<typeof setTimeout>>();
  private remainingMs = 0;
  private generation = 0;
  private resultNames: Record<string, string> = {};
  paused = false;

  constructor(
    code: string,
    private readonly ai?: GameAI,
    private readonly changed: (room: GameRoom) => void = () => {},
  ) {
    this.code = code;
  }

  addPlayer(name: string, isHost: boolean, isBot = false): PlayerInternal {
    const token = uuidv4();
    const id = uuidv4();
    const player: PlayerInternal = {
      id,
      token,
      name,
      cowCount: 0,
      hasPinkCow: false,
      isHost,
      isBot,
      connected: true,
      notes: "",
      answerText: null,
      submitted: false,
    };
    // Nadie puede contestar una pregunta después de ver las respuestas.
    if (this.paused && this.phase === "reveal_grouping") this.resetRound();
    this.players.set(id, player);
    this.syncRoster();
    return player;
  }

  addBot(): void {
    let n = this.players.size + 1;
    while ([...this.players.values()].some(p => p.name === `Bot ${n}`)) n++;
    this.addPlayer(`Bot ${n}`, false, true);
  }

  getByToken(token: string): PlayerInternal | undefined {
    for (const p of this.players.values()) {
      if (p.token === token) return p;
    }
    return undefined;
  }

  reconnect(token: string): PlayerInternal | undefined {
    const p = this.getByToken(token);
    if (!p || p.isBot) return;
    this.cancelReservation(p.id);
    p.connected = true;
    this.syncRoster();
    return p;
  }

  private cancelReservation(id: string): void {
    clearTimeout(this.reservations.get(id));
    this.reservations.delete(id);
  }

  setDisconnected(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p?.connected || p.isBot) return;
    p.connected = false;
    this.reservations.set(playerId, setTimeout(() => {
      if (!p.connected && this.removePlayer(playerId)) this.changed(this);
    }, RECONNECT_MS).unref());
    this.syncRoster();
  }

  removePlayer(playerId: string): boolean {
    if (!this.players.delete(playerId)) return false;
    this.cancelReservation(playerId);
    const groupId = this.playerGroup.get(playerId);
    if (groupId) {
      this.playerGroup.delete(playerId);
      const group = this.mergeGroups.get(groupId);
      group?.delete(playerId);
      if (!group?.size) this.mergeGroups.delete(groupId);
      this.suggestions = this.suggestions.filter(s => !s.groupIds.includes(groupId));
    }
    this.syncRoster();
    return true;
  }

  get humanCount(): number {
    return [...this.players.values()].filter(p => !p.isBot).length;
  }

  get onlineCount(): number {
    return [...this.players.values()].filter(p => p.connected).length;
  }

  private syncRoster(): void {
    const humans = [...this.players.values()].filter(p => !p.isBot);
    const host = humans.find(p => p.isHost && p.connected) ?? humans.find(p => p.connected)
      ?? humans.find(p => p.isHost) ?? humans[0];
    for (const p of this.players.values()) p.isHost = p === host;
    this.vaqueroIndex %= Math.max(1, this.players.size);
    if (this.phase !== "secret_answer" && this.phase !== "reveal_grouping") return;
    const pause = !host?.connected || this.onlineCount < 3;
    if (pause && !this.paused) {
      this.remainingMs = Math.max(0, (this.phaseEndsAt ?? 0) - Date.now());
      this.phaseEndsAt = null;
      this.schedulePhaseEnd();
    } else if (!pause && this.paused && this.phase === "secret_answer") {
      this.phaseEndsAt = Date.now() + this.remainingMs;
      this.schedulePhaseEnd();
    }
    this.paused = pause;
    this.revealIfReady();
  }

  private resetRound(): void {
    this.generation++;
    this.generating = false;
    this.paused = false;
    this.phase = "lobby";
    this.phaseEndsAt = null;
    this.schedulePhaseEnd();
    this.roundQuestion = "";
    this.questionError = null;
    this.lastScoring = null;
    this.resultNames = {};
    this.mergeGroups.clear();
    this.playerGroup.clear();
    this.suggestions = [];
    this.synonymStatus = "idle";
    for (const p of this.players.values()) {
      p.answerText = null;
      p.submitted = false;
    }
  }

  restart(): void {
    this.resetRound();
    this.vaqueroIndex = 0;
    for (const p of this.players.values()) {
      p.cowCount = 0;
      p.hasPinkCow = false;
    }
  }

  dispose(): void {
    this.resetRound();
    for (const id of this.reservations.keys()) this.cancelReservation(id);
    this.players.clear();
  }

  canStart(): boolean {
    return this.phase === "lobby" && !this.generating &&
      this.onlineCount >= 3 && [...this.players.values()].some(p => p.connected && !p.isBot);
  }

  getVaquero(): PlayerInternal | undefined {
    const list = [...this.players.values()].filter((p) => p.connected && !p.isBot);
    if (!list.length) return undefined;
    return list[this.vaqueroIndex % list.length];
  }

  setAI(enabled: boolean): void {
    if (this.phase === "lobby" && !this.generating) this.settings.aiEnabled = enabled && !!this.ai;
  }

  startRound(custom?: string): boolean {
    if (!this.canStart() || !this.getVaquero()) return false;
    this.questionError = null;
    this.usedFallback = false;
    if (!custom?.trim() && this.settings.aiEnabled && this.ai && !this.deck.hasGenerated) {
      this.generating = true;
      void this.prepareQuestions(this.ai);
      return true;
    }
    return this.beginAnswering(custom);
  }

  private async prepareQuestions(ai: GameAI): Promise<void> {
    const generation = ++this.generation;
    try {
      const questions = await ai.questions(this.deck.recent);
      if (generation !== this.generation) return;
      this.deck.addBatch(questions);
    } catch {
      // No retries or provider errors in the public room.
    }
    if (generation !== this.generation) return;
    this.generating = false;
    if (this.canStart()) {
      this.usedFallback = !this.deck.hasGenerated;
      this.beginAnswering();
    }
    this.changed(this);
  }

  private beginAnswering(custom?: string): boolean {
    const question = this.deck.draw(custom, this.settings.aiEnabled);
    if (!question) {
      this.questionError = custom?.trim()
        ? "Esa pregunta ya salió o no es válida. Prueba con otra de hasta 160 caracteres."
        : "No quedan cartas nuevas. Escribe una pregunta para continuar.";
      return false;
    }
    this.roundQuestion = question;
    this.synonymStatus = "idle";
    this.suggestions = [];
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
    this.phaseTimer = null;
    if (this.phase === "secret_answer" && this.phaseEndsAt) {
      const ms = Math.max(0, this.phaseEndsAt - Date.now());
      this.phaseTimer = setTimeout(() => {
        this.onSecretPhaseEnd();
        this.changed(this);
      }, ms);
    }
  }

  submitAnswer(playerId: string, text: string): void {
    if (this.paused || this.phase !== "secret_answer") return;
    const p = this.players.get(playerId);
    if (!p?.connected || p.submitted || !text.trim()) return;
    if (this.phaseEndsAt !== null && Date.now() >= this.phaseEndsAt) {
      this.onSecretPhaseEnd();
      return;
    }
    p.answerText = text.trim().slice(0, 120);
    p.submitted = true;
    this.revealIfReady();
  }

  private revealIfReady(): void {
    if (this.paused || this.phase !== "secret_answer") return;
    if ([...this.players.values()].every(p => p.isBot || !p.connected || p.submitted)) {
      this.onSecretPhaseEnd();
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
    if (this.paused || this.phase !== "secret_answer") return;
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.fillBotAnswers();
    for (const p of this.players.values()) {
      if (!p.connected && !p.submitted) continue;
      if (!p.submitted) {
        p.answerText = p.answerText ?? "";
        p.submitted = true;
      }
    }
    this.buildAutoGroups();
    this.phase = "reveal_grouping";
    this.phaseEndsAt = null;
    this.prepareSuggestions();
  }

  private buildAutoGroups(): void {
    this.mergeGroups.clear();
    this.playerGroup.clear();
    const byKey = new Map<string, string[]>();
    for (const p of this.players.values()) {
      // La reserva conserva el asiento sin inventar una respuesta para quien perdió la conexión.
      if (!p.submitted) continue;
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
    if (this.paused || this.phase !== "reveal_grouping") return false;
    const target = this.mergeGroups.get(targetGroupId);
    if (!target || !sourceGroupIds.length || new Set(sourceGroupIds).size !== sourceGroupIds.length || sourceGroupIds.some(id =>
      id === targetGroupId || !this.mergeGroups.has(id))) return false;
    this.suggestions = this.suggestions.filter(s => !s.groupIds.includes(targetGroupId));
    for (const sid of sourceGroupIds) {
      const src = this.mergeGroups.get(sid)!;
      for (const pid of src) {
        target.add(pid);
        this.playerGroup.set(pid, targetGroupId);
      }
      this.mergeGroups.delete(sid);
    }
    return true;
  }

  splitAnswerGroup(groupId: string, playerIds: string[]): boolean {
    if (this.paused || this.phase !== "reveal_grouping") return false;
    const group = this.mergeGroups.get(groupId);
    if (!group || playerIds.length === 0 || playerIds.length >= group.size || playerIds.some((id) => !group.has(id))) return false;
    if (new Set(playerIds).size !== playerIds.length) return false;
    this.suggestions = this.suggestions.filter(s => !s.groupIds.includes(groupId));
    const nextId = uuidv4().slice(0, 8);
    playerIds.forEach((id) => group.delete(id));
    this.mergeGroups.set(nextId, new Set(playerIds));
    playerIds.forEach((id) => this.playerGroup.set(id, nextId));
    return true;
  }

  private prepareSuggestions(): void {
    const groups = [...this.mergeGroups].map(([id, members]) => ({
      id, text: this.players.get([...members][0])?.answerText ?? "", members: [...members],
    })).filter(g => g.text);
    for (const [i, a] of groups.entries()) {
      for (const b of groups.slice(i + 1)) {
        const match = answerMatch(a.text, b.text);
        if (match) this.suggestions.push({ groupIds: [a.id, b.id], ...match });
      }
    }
    if (!this.settings.aiEnabled || !this.ai || groups.length < 2) return;

    const round = this.deck.count;
    this.synonymStatus = "loading";
    const current = () => this.phase === "reveal_grouping" && this.deck.count === round;
    void this.ai.synonyms(this.roundQuestion, groups.map(g => g.text)).then(pairs => {
      if (!current()) return;
      this.synonymStatus = "ready";
      for (const [i, j] of pairs) {
        const a = groups[i], b = groups[j];
        if (!a || !b || a === b) continue;
        const unchanged = [a, b].every(g => {
          const members = this.mergeGroups.get(g.id);
          return members?.size === g.members.length && g.members.every(id => members.has(id));
        });
        if (!unchanged || this.suggestions.some(s => s.groupIds.includes(a.id) && s.groupIds.includes(b.id))) continue;
        this.suggestions.push({ groupIds: [a.id, b.id], reason: "Posibles sinónimos · IA" });
      }
      this.changed(this);
    }, () => {
      if (!current()) return;
      this.synonymStatus = "unavailable";
      this.changed(this);
    });
  }

  dismissSuggestion(a: string, b: string): void {
    if (this.paused || this.phase !== "reveal_grouping") return;
    const suggestion = this.suggestions.find(s => s.groupIds[0] === a && s.groupIds[1] === b);
    if (suggestion) suggestion.dismissed = true;
  }

  getSuggestedMerges(): MergeSuggestion[] {
    if (this.paused || this.phase !== "reveal_grouping") return [];
    return this.suggestions.filter(s => !s.dismissed &&
      s.groupIds.every(id => this.mergeGroups.has(id))).slice(0, 6);
  }

  confirmScores(): boolean {
    if (this.paused || this.phase !== "reveal_grouping") return false;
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
    this.synonymStatus = "idle";
    this.resultNames = Object.fromEntries([...this.players.values()].map(p => [p.id, p.name]));
    this.lastScoring = result;
    this.phase = "round_result";
    if (result.winners.length > 0) {
      this.phase = "game_over";
    }
    return true;
  }

  nextRound(): void {
    if (this.phase !== "round_result") return;
    const humans = [...this.players.values()].filter(p => p.connected && !p.isBot);
    this.vaqueroIndex = (this.vaqueroIndex + 1) % Math.max(1, humans.length);
    this.resetRound();
  }

  playAgain(): void {
    if (this.phase === "game_over") this.restart();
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
        resultNames: this.resultNames,
        lastScoringSummary: this.lastScoring,
        suggestedMerges: this.getSuggestedMerges(),
        synonymStatus: this.synonymStatus,
        usedFallback: this.usedFallback,
      };
    }

    return {
      code: this.code,
      phase: this.phase,
      paused: this.paused,
      settings: this.settings,
      players,
      round,
      vaqueroIndex: this.vaqueroIndex,
      customQuestionDraft: this.customQuestionDraft,
      deckRemaining: this.deck.remaining,
      questionsAsked: this.deck.count,
      aiAvailable: !!this.ai,
      generating: this.generating,
      questionError: this.questionError,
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
