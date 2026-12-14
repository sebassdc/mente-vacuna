import { html, nothing, render as patch } from "lit-html";
import { repeat } from "lit-html/directives/repeat.js";
import { keyed } from "lit-html/directives/keyed.js";
import { cow, icon, pinkCow, wordmark } from "./art";
import { RoundMotion, measureCards, reduced, sound, syncClock, toggleSound, unlockAudio } from "./motion";
import { MAX_PLAYERS, type RoomPublicState } from "../shared/types";

interface PrivateState {
  playerId: string;
  token: string;
  notes?: string;
  myAnswer?: string | null;
}

interface AppState {
  connected: boolean;
  room: RoomPublicState | null;
  private: PrivateState | null;
  screen: "home" | "game";
  error: string | null;
  mergeSelected: Set<string>;
  customQuestion: string;
}

const STORAGE_KEY = "mente-vacuna-session";

interface Session { code: string; token: string }

// Cada pestaña conserva su propia sesión al recargar. Migra la sesión compartida antigua una sola vez.
function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const { code, token } = JSON.parse(raw);
    if (typeof code !== "string" || typeof token !== "string") return null;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ code, token }));
    localStorage.removeItem(STORAGE_KEY);
    return { code, token };
  } catch {
    return null;
  }
}

let session = loadSession();

function notesStorageKey(code: string): string {
  return `mente-vacuna-notas-${code}-${session?.token}`;
}

function rememberSession(next: Session | null): void {
  session = next;
  try {
    if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* El juego también funciona si el navegador bloquea el almacenamiento. */ }
}

let ws: WebSocket | null = null;
const motion = new RoundMotion(render);
let restoring = false;
let pending: "create" | "join" | null = null;
let copied = false;
let copyTimeout: number;
reduced.addEventListener("change", () => { if (reduced.matches) motion.skip(); });
document.addEventListener("pointerdown", unlockAudio);
document.addEventListener("keydown", unlockAudio);
let reconnectTimer: number | null = null;
let connectAttempt = 0;
let notesDebounce: number;

const state: AppState = {
  connected: false,
  room: null,
  private: null,
  screen: "home",
  error: null,
  mergeSelected: new Set(),
  customQuestion: "",
};

const app = document.getElementById("app")!;

function wsUrl(): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}`;
}

function connectSocket(): void {
  if (ws?.readyState === WebSocket.OPEN) return;
  if (ws?.readyState === WebSocket.CONNECTING) return;
  ws = new WebSocket(wsUrl());
  const socket = ws;
  const connectionTimeout = window.setTimeout(() => {
    if (socket.readyState === WebSocket.CONNECTING) socket.close();
  }, 8000);
  ws.onopen = () => {
    window.clearTimeout(connectionTimeout);
    if (socket !== ws) return;
    connectAttempt = 0;
    state.connected = true;
    if (session) {
      send("reconnect", { code: session.code, token: session.token });
    } else {
      render();
    }
  };
  ws.onclose = (event) => {
    window.clearTimeout(connectionTimeout);
    if (socket !== ws) return;
    state.connected = false;
    pending = null;
    restoring = true;
    motion.reset();
    if (event.code === 4001) {
      returnHome("Tu partida sigue en otra pestaña.", true);
    } else render();
    const delay = Math.min(10000, 1000 * 2 ** Math.min(connectAttempt++, 4));
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connectSocket, delay);
  };
  ws.onerror = () => socket.close();
  ws.onmessage = (ev) => {
    if (socket !== ws) return;
    const msg = JSON.parse(ev.data as string) as { type: string; payload: Record<string, unknown> };
    handleServerMessage(msg);
  };
}

function send(type: string, payload?: Record<string, unknown>): boolean {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
    return true;
  }
  state.error = "La conexión aún no está lista. Espera un momento y vuelve a intentarlo.";
  render();
  return false;
}

function returnHome(message: string | null = null, moved = false): void {
  window.clearTimeout(notesDebounce);
  motion.reset();
  pending = null;
  copied = false;
  restoring = false;
  if (session && !moved) {
    try { localStorage.removeItem(notesStorageKey(session.code)); } catch { /* Sin almacenamiento */ }
  }
  rememberSession(null);
  state.customQuestion = "";
  state.mergeSelected.clear();
  state.room = null;
  state.private = null;
  state.screen = "home";
  state.error = message;
  document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach(d => d.close());
  if (location.pathname.startsWith("/join/")) history.replaceState(null, "", "/");
  render();
  window.scrollTo(0, 0);
}

function leaveRoom(): void {
  // Aislar el socket anterior evita que un estado tardío vuelva a abrir la sala.
  const previous = ws;
  ws = null;
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  state.connected = false;
  returnHome();
  try {
    if (previous?.readyState === WebSocket.OPEN) previous.send(JSON.stringify({ type: "leave_room" }));
  } finally {
    previous?.close();
    connectSocket();
  }
}

function confirmAction(title: string, detail: string, label: string, action: () => void): void {
  const dialog = document.createElement("dialog");
  dialog.className = "modal";
  dialog.setAttribute("aria-labelledby", "confirm-title");
  patch(html`
    <h2 id="confirm-title">${title}</h2>
    <p>${detail}</p>
    <div class="row">
      <button class="btn ghost" autofocus>Cancelar</button>
      <button class="btn danger" id="confirm-action">${label}</button>
    </div>`, dialog);
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.querySelector(".ghost")!.addEventListener("click", () => dialog.close());
  dialog.querySelector("#confirm-action")!.addEventListener("click", () => {
    dialog.close();
    action();
  });
  dialog.showModal();
}

function askToLeave(force = false): void {
  confirmAction("¿Salir de la sala?", force
    ? "Volverás al inicio sin esperar al servidor. Tu puesto se liberará al vencer la reserva."
    : "Volverás al inicio y perderás tu puesto en esta partida.",
    force ? "Forzar salida" : "Salir de la sala", leaveRoom);
}

function handleServerMessage(msg: { type: string; payload: Record<string, unknown> }): void {
  if (msg.type === "error") {
    pending = null;
    state.error = String(msg.payload.message ?? "Error");
    if (session && /Sala no encontrada|Sesión no encontrada/i.test(state.error)) {
      returnHome(state.error);
      return;
    }
    render();
    setTimeout(() => {
      state.error = null;
      render();
    }, 3500);
    return;
  }
  if (msg.type === "joined") {
    pending = null;
    const code = String(msg.payload.code);
    const token = String(msg.payload.token);
    rememberSession({ code, token });
    state.error = null;
    state.screen = "game";
    state.private = {
      playerId: String(msg.payload.playerId),
      token,
    };
    try {
      const savedNotes = localStorage.getItem(notesStorageKey(code));
      if (savedNotes !== null) {
        state.private.notes = savedNotes;
        send("update_notes", { notes: savedNotes });
      }
    } catch { /* Las notas también se reciben del servidor. */ }
    return;
  }
  if (msg.type === "left_room") {
    returnHome(msg.payload.message ? String(msg.payload.message) : null);
    return;
  }
  if (msg.type === "state") {
    const incoming = msg.payload.public as RoomPublicState;
    const priv = msg.payload.private as PrivateState | undefined;
    if (!session || incoming.code !== session.code || priv?.token !== session.token) return;
    if (incoming.phase !== "lobby") state.customQuestion = "";
    for (const id of state.mergeSelected) {
      if (incoming.phase !== "reveal_grouping" || !incoming.round?.mergeGroups[id]) state.mergeSelected.delete(id);
    }
    const animateCards = !motion.dealing && state.room?.phase === "reveal_grouping" &&
      incoming.phase === "reveal_grouping" && !incoming.paused && !state.room.paused &&
      Object.keys(incoming.round!.mergeGroups).join() !== Object.keys(state.room.round!.mergeGroups).join()
        ? measureCards() : null;
    motion.update(restoring ? null : state.room, incoming, priv.playerId);
    restoring = false;
    const changedPhase = state.room?.phase !== incoming.phase;
    state.room = incoming;
    state.private = { ...priv, notes: state.private?.notes ?? priv.notes };
    render();
    animateCards?.();
    if (changedPhase && !document.querySelector("dialog[open]") && scrollY > 80)
      window.scrollTo({ top: 0, behavior: reduced.matches ? "instant" : "smooth" });
  }
}

function me() {
  if (!state.room || !state.private) return null;
  return state.room.players.find((p) => p.id === state.private!.playerId) ?? null;
}

function isVaqueroOrHost(): boolean {
  const p = me();
  return !!p && (p.isVaquero || p.isHost);
}

function rules() {
  return html`<dialog class="modal" id="rules" aria-labelledby="rules-title">
    <h2 id="rules-title">¿Cómo se juega?</h2>
    <ol>
      <li>El Vaquero lee la pregunta. Escribe lo que crees que responderá la mayoría.</li>
      <li>Cuando todos respondan o se acabe el tiempo, se voltean las cartas.</li>
      <li>El anfitrión o el Vaquero agrupa las respuestas equivalentes antes de puntuar.</li>
      <li>Cada persona del grupo más grande suma una vaca. Si hay empate, nadie suma.</li>
      <li>Si solo hay una persona con una respuesta única, se lleva la Vaca Rosa.</li>
      <li>Gana quien llegue a la meta sin la Vaca Rosa.</li>
    </ol>
    <form method="dialog"><button class="btn primary" id="close-rules">Entendido</button></form>
  </dialog>`;
}

function tools(game = false) {
  return html`<div class="tools">
    ${game ? html`<button id="notes-fab" class="round-btn" aria-label="Mis notas" title="Mis notas"
      @click=${() => document.querySelector<HTMLDialogElement>("#notes-drawer")!.showModal()}>
      ${icon("notes")}<span>Mis notas</span></button>` : nothing}
    <button class="round-btn icon-only" id="sound" @click=${() => { toggleSound(); render(); }}
      aria-label="Sonido" aria-pressed=${String(sound)} title=${sound ? "Silenciar" : "Activar sonido"}>
      ${icon(sound ? "sound" : "mute")}</button>
    <button class=${game ? "round-btn icon-only" : "round-btn"} id=${game ? "btn-rules-game" : "btn-rules"} aria-label="¿Cómo se juega?"
      @click=${() => document.querySelector<HTMLDialogElement>("#rules")!.showModal()}>
      ${icon("book")}${game ? nothing : html`<span>Cómo jugar</span>`}</button>
    ${game ? html`<button class="round-btn exit" id="btn-leave" @click=${() => askToLeave(!state.connected)}>
      ${icon("leave")} Salir</button>` : nothing}
  </div>`;
}

function enter(action: "create" | "join") {
  if (pending || !state.connected) return;
  const name = document.querySelector<HTMLInputElement>("#name-input")!;
  const code = document.querySelector<HTMLInputElement>("#code-input")!;
  if (!name.value.trim() || (action === "join" && !code.value.trim())) {
    const target = name.value.trim() ? code : name;
    target.focus();
    state.error = target === name ? "Escribe tu nombre para jugar." : "Escribe el código de la sala.";
  } else {
    state.error = null;
    pending = action;
    send(action + "_room", { name: name.value.trim(), code: code.value.trim() });
  }
  render();
}

function home() {
  if (session) return html`<section class="card restore">
    ${cow()}<h2>Volviendo a la sala ${session.code}…</h2>
    <p>Reservamos tu puesto durante 90 segundos.</p>
    <button class="btn danger" id="force-leave" @click=${() => askToLeave(true)}>Forzar salida</button>
  </section>`;
  const invite = location.pathname.match(/^\/join\/([A-Za-z0-9]{5})$/)?.[1]?.toUpperCase() ?? "";
  const disabled = !state.connected || !!pending;
  return html`<main class="home">
    <header class="home-bar">
      <span class="capacity">${icon("people")} 3–${MAX_PLAYERS} jugadores</span>
      ${tools()}
    </header>
    <div class="home-body">
      <div class="poster">
        <div class="sun"></div>
        <div class="mascot">${cow()}</div>
        ${wordmark()}
        <p>Piensa como la manada.<br>¡Evita a la <strong>Vaca Rosa</strong>!</p>
      </div>
      <section class="ticket card" aria-labelledby="play-title">
        <div class="stamp">${icon("star")}<h2 id="play-title">${invite ? "¡Te invitaron!" : "¡A jugar!"}</h2>${icon("star")}</div>
        <form @submit=${(e: Event) => { e.preventDefault(); enter(invite ? "join" : "create"); }}>
          <label for="name-input">Tu nombre</label>
          <input id="name-input" maxlength="24" placeholder="Ej. Ana" autocomplete="nickname" />
          ${invite ? html`<input id="code-input" type="hidden" .value=${invite} />` : nothing}
          <button class="btn primary full" type="submit" id=${invite ? "btn-join" : "btn-create"} ?disabled=${disabled}>
            ${pending === "create" ? "Creando sala…" : invite ? (pending ? "Entrando…" : "Unirme a " + invite) : "Crear sala"} ${icon("right")}</button>
        </form>
        ${invite ? html`<a class="other-room" href="/">Crear otra sala</a>` : html`
          <div class="divider"><span>o únete con un código</span></div>
          <form class="join" @submit=${(e: Event) => { e.preventDefault(); enter("join"); }}>
            <input id="code-input" aria-label="Código de sala" maxlength="5" placeholder="ABCDE"
              autocomplete="off" autocapitalize="characters" spellcheck="false" />
            <button class="btn gold" type="submit" id="btn-join" ?disabled=${disabled}>${pending === "join" ? "Entrando…" : "Unirse"}</button>
          </form>`}
        <div class="message" role="status">${state.connected ? state.error : "Conectando con la manada…"}</div>
      </section>
    </div>
  </main>`;
}

async function copyLink() {
  const code = state.room!.code;
  const url = `${location.origin}/join/${code}`;
  try {
    await navigator.clipboard.writeText(url);
    if (state.room?.code !== code) return;
    copied = true;
    render();
    clearTimeout(copyTimeout);
    copyTimeout = window.setTimeout(() => { copied = false; render(); }, 2000);
  } catch {
    window.prompt("Copia el enlace de la sala", url);
  }
}

function notes() {
  return html`<dialog class="modal" id="notes-drawer" aria-label="Mis notas">
      <form method="dialog" class="between"><h2>Mis notas</h2>
        <button class="round-btn icon-only" id="notes-close" aria-label="Cerrar notas">${icon("close")}</button>
      </form>
      <p>${icon("lock")} Solo tú puedes leerlas.</p>
      <textarea id="notes-area" maxlength="8000" rows="10" placeholder="Apuntes sobre la manada…"
        aria-label="Mis notas" .value=${state.private?.notes ?? ""} @input=${saveNotes}></textarea>
    </dialog>`;
}

function saveNotes(e: Event) {
  if (!state.private || !state.room) return;
  const text = (e.target as HTMLTextAreaElement).value;
  state.private.notes = text;
  try { localStorage.setItem(notesStorageKey(state.room.code), text); } catch { /* Sin almacenamiento */ }
  clearTimeout(notesDebounce);
  notesDebounce = window.setTimeout(() => {
    if (state.connected) send("update_notes", { notes: text });
  }, 400);
}

function manage(room: RoomPublicState) {
  return html`<details class="manage">
    <summary>Administrar sala</summary>
    ${repeat(room.players.filter(p => !p.isHost), p => p.id, p => html`
      <div class="between"><b>${p.name}</b>
        <button class="text-btn kick" @click=${() => confirmAction(`¿Expulsar a ${p.name}?`,
          p.isBot ? "El bot dejará la partida y perderá sus vacas." : "Perderá su puesto y sus vacas. Podrá volver a entrar con el código.",
          "Expulsar", () => send("kick_player", { playerId: p.id }))}>Expulsar</button>
      </div>`)}
    <button class="btn ghost full" id="restart-game" @click=${() => confirmAction("¿Reiniciar la partida?",
      "Todos volverán a la sala de espera con cero vacas. Se conservarán las notas y el historial de preguntas.",
      "Reiniciar", () => send("restart_game"))}>Reiniciar partida</button>
    <button class="btn danger full" id="close-room" @click=${() => confirmAction("¿Cerrar la sala para todos?",
      "La partida terminará y nadie podrá volver con este código.", "Cerrar sala", () => send("close_room"))}>
      Cerrar sala para todos</button>
  </details>`;
}

function board(room: RoomPublicState) {
  const playing = room.phase === "secret_answer";
  return html`<aside class="card board">
    <div class="between"><h2>La manada</h2>
      <span class="count">${icon("people")} ${room.players.filter(p => p.connected).length}/${MAX_PLAYERS}</span>
    </div>
    <div class="players-grid">
      ${repeat(room.players, p => p.id, p => html`
        <div class="player-chip ${p.hasPinkCow ? "pink" : ""} ${p.connected ? "" : "offline"}">
          <span class="avatar" aria-hidden="true">${p.isBot ? cow(false) : Array.from(p.name)[0]?.toUpperCase()}</span>
          <div class="who">
            <strong>${p.name}</strong>${p.id === state.private?.playerId ? html`<span class="you-badge">Tú</span>` : nothing}
            <small>${!p.connected ? "Puesto reservado" : playing ? (p.hasSubmitted ? "✓ Listo" : "Pensando…")
              : [p.isHost && "Anfitrión", p.isVaquero && "Vaquero", p.isBot && "Bot"].filter(Boolean).join(" · ") || "Jugador"}</small>
          </div>
          <div class="points" aria-label=${p.cowCount + " vacas" + (p.hasPinkCow ? ", con la Vaca Rosa" : "")}>
            ${p.hasPinkCow ? pinkCow() : icon("star")}
            ${keyed(p.cowCount, html`<b class=${motion.celebrate && room.round?.lastScoringSummary?.majorityPlayerIds.includes(p.id) ? "pop" : ""}>${p.cowCount}</b>`)}
          </div>
        </div>`)}
    </div>
    ${me()?.isHost ? manage(room) : nothing}
  </aside>`;
}

function bots() {
  return html`<button class="btn ghost" id="btn-bots" @click=${() => send("add_bots")}>Completar con bots</button>`;
}

function lobby(room: RoomPublicState) {
  const count = room.players.filter(p => p.connected).length;
  const busy = room.generating;
  const ai = room.settings.aiEnabled;
  const host = me()?.isHost;
  const settings = (settings: object) => send("update_settings", { settings });
  return html`<section class="card lobby">
    <span class="kicker">Ronda ${room.questionsAsked + 1}</span>
    <h2>Sala de espera</h2>
    <div class="lobby-status between">
      <strong role="status">${count < 3 ? count === 1 ? "Faltan dos para jugar" : "Falta uno para jugar" : "¡Ya pueden jugar!"}</strong>
      ${host && count < 4 && room.players.length < MAX_PLAYERS ? bots() : nothing}
    </div>
    ${host ? html`<div class="settings-grid">
      <div><label for="set-time">Tiempo por ronda</label>
        <select id="set-time" ?disabled=${busy}
          @change=${(e: Event) => settings({ roundTimeSeconds: Number((e.target as HTMLSelectElement).value) })}>
          ${[30,45,60,90].map(t => html`<option value=${t} .selected=${room.settings.roundTimeSeconds === t}>${t} segundos</option>`)}
        </select>
      </div>
      <div><label for="set-target">Vacas para ganar</label>
        <input type="number" id="set-target" min="4" max="20" .value=${String(room.settings.targetCows)}
          ?disabled=${busy} @change=${(e: Event) => {
            const el = e.target as HTMLInputElement;
            if (el.value && el.validity.valid) settings({ targetCows: Number(el.value) });
            else el.value = String(room.settings.targetCows);
          }}/>
      </div>
    </div>` : html`<p>${room.settings.roundTimeSeconds} segundos por ronda · Meta de ${room.settings.targetCows} vacas</p>`}
    <div class="deck-info">
      ${room.aiAvailable && host ? html`<label class="ai-toggle">
        <input id="set-ai" type="checkbox" .checked=${ai} ?disabled=${busy}
          @change=${(e: Event) => settings({ aiEnabled: (e.target as HTMLInputElement).checked })}/>
        Usar IA para preguntas y sinónimos</label>` : nothing}
      ${ai || (room.aiAvailable && host) ? html`<p>Con IA, OpenRouter recibe las últimas 30 preguntas y las respuestas reveladas. Tus notas son privadas.</p>` : nothing}
      ${!ai && (!room.deckRemaining || !room.aiAvailable || !host) ? html`<p>${room.deckRemaining ? `Mazo en español · ${room.deckRemaining} cartas disponibles` : "Se acabaron las cartas. Escribe una pregunta nueva."}</p>` : nothing}
    </div>
    ${isVaqueroOrHost() ? html`<form @submit=${(e: Event) => {
      e.preventDefault();
      if (count >= 3 && !busy) send("start_round", { customQuestion: state.customQuestion });
    }}>
      <label for="custom-q">Tu propia pregunta <small>(opcional)</small></label>
      <input id="custom-q" maxlength="160" placeholder=${ai ? "En blanco para usar la IA" : "En blanco para sacar una carta"}
        .value=${state.customQuestion} ?disabled=${busy}
        @input=${(e: Event) => {
          state.customQuestion = (e.target as HTMLInputElement).value;
          if (room.questionError) { room.questionError = null; render(); }
        }}/>
      ${room.questionError ? html`<p role="alert" class="question-error">${room.questionError}</p>` : nothing}
      <button class="btn primary full" id="btn-start" ?disabled=${count < 3 || busy}>
        ${busy ? "Preparando la pregunta…" : "Empezar ronda"} ${icon("right")}</button>
    </form>` : html`<p role="status">${busy ? "Preparando la pregunta…" : "Espera a que empiece la ronda."}</p>`}
  </section>`;
}

function answer(room: RoomPublicState) {
  const submitted = me()?.hasSubmitted;
  const players = room.players.filter(p => p.connected && !p.isBot);
  return html`<section class="card question">
    <div class="between">
      <span class="kicker">Ronda ${room.questionsAsked}</span>
      <span class="count" role="status">${icon("tick")} ${players.filter(p => p.hasSubmitted).length}/${players.length} respuestas</span>
    </div>
    <h2>${room.round!.question}</h2>
    <div id="timer-wrap">
      <div class="between">${icon("time")} <strong>${room.paused ? "En pausa" : "Tiempo restante"}</strong>
        <span id="timer-label" role="timer"></span></div>
      <div class="timer-bar"><div id="timer-fill"></div></div>
    </div>
    ${submitted ? html`<div class="locked" role="status">
      <div>${icon("lock")} Respuesta guardada</div><p>Esperando a la manada…</p></div>`
    : html`<form @submit=${(e: Event) => {
      e.preventDefault();
      const input = document.querySelector<HTMLInputElement>("#answer-input")!;
      if (!input.value.trim()) return input.focus();
      send("submit_answer", { text: input.value });
    }}>
      <label for="answer-input">Tu respuesta secreta</label>
      <input id="answer-input" maxlength="120" autocomplete="off" placeholder="Escribe aquí…" required />
      <button id="btn-submit" class="btn primary full">${icon("lock")} Bloquear respuesta</button>
    </form>`}
    ${room.round?.usedFallback ? html`<p class="hint">Usamos una carta del mazo porque la IA no encontró otra pregunta.</p>` : nothing}
    ${room.settings.aiEnabled ? html`<p class="hint">Al revelar, OpenRouter revisará las respuestas para sugerir sinónimos.</p>` : nothing}
  </section>`;
}

function merge(ids: string[]) {
  if (ids.length < 2) return;
  send("merge_groups", { targetGroupId: ids[0], sourceGroupIds: ids.slice(1) });
  state.mergeSelected.clear();
}

function review(room: RoomPublicState) {
  const round = room.round!;
  const admin = isVaqueroOrHost();
  const groups = Object.entries(round.mergeGroups).map(([id, members]) => ({
    id, items: members.map(pid => round.answers.find(a => a.playerId === pid)!),
  }));
  const labels = new Map(groups.map(g => [g.id, g.items[0].text || "Sin respuesta"]));
  const status = round.synonymStatus === "loading" ? "Buscando sinónimos… Puedes seguir agrupando."
    : round.synonymStatus === "unavailable" ? "La IA no respondió. Sigues teniendo las sugerencias locales."
    : !round.suggestedMerges.length ? "Puedes seleccionar varias cartas para unirlas." : "";
  const dealing = motion.dealing;
  return html`<section class="card review">
    <div class="between review-header">
      <span class="kicker" role="status">${dealing ? "¿Quién coincidió?" : "Respuestas"}</span>
      ${dealing ? html`<button id="skip-reveal" class="text-btn" @click=${() => motion.skip()}>Saltar ${icon("skip")}</button>`
        : html`<span class="count">${groups.length} ${groups.length === 1 ? "grupo" : "grupos"}</span>`}
    </div>
    <h2>${round.question}</h2>
    <div class="answer-grid" id="answer-grid" ?inert=${dealing}>
      ${repeat(groups, g => g.id, ({id, items}, i) => {
        const selected = state.mergeSelected.has(id);
        const hidden = motion.isHidden(id);
        return html`<div class="answer-card ${selected ? "selected-merge" : ""} ${hidden ? "face-down" : ""}"
          style=${`--delay:${Math.min(i * 45, 190)}ms`}>
          <div class="card-back" aria-hidden="true">${cow(false)}</div>
          <div class="card-front" aria-hidden=${String(hidden)}>
            <button class="group-toggle" data-gid=${id} aria-pressed=${String(selected)} ?disabled=${!admin}
              @click=${() => {
                if (selected) state.mergeSelected.delete(id);
                else state.mergeSelected.add(id);
                render();
              }}>
              <strong>${labels.get(id)}</strong>
              <span class="group-tag ${items.length > 1 ? "match" : ""}">${items.length}</span>
            </button>
            ${repeat(items, item => item.playerId, item => html`<div class="member">
              <span>${item.playerName}${items.length > 1 && item.text !== labels.get(id) ? " · " + (item.text || "Sin respuesta") : ""}</span>
              ${admin && items.length > 1 ? html`<button class="split text-btn" aria-label=${"Separar a " + item.playerName}
                @click=${() => send("split_group", { groupId: id, playerIds: [item.playerId] })}>Separar</button>` : nothing}
            </div>`)}
          </div>
        </div>`;
      })}
    </div>
    ${!dealing ? html`<div class="review-controls">
      ${admin ? html`<div class="suggestions">
        ${repeat(round.suggestedMerges, s => s.groupIds.join(), ({ groupIds: [a, b], reason }) => html`
          <div class="pair">
            <div><small>${reason}</small><strong>«${labels.get(a)}» y «${labels.get(b)}»</strong></div>
            <div class="row">
              <button class="btn primary suggest-merge" @click=${() => merge([a,b])}>Unir</button>
              <button class="btn ghost dismiss" @click=${() => send("dismiss_suggestion", { first:a, second:b })}>Descartar</button>
            </div>
          </div>`)}
        ${status ? html`<div role="status" class="hint">${status}</div>` : nothing}
      </div>
      <div class="row review-actions">
        <button class="btn ghost" id="btn-merge" ?disabled=${state.mergeSelected.size < 2}
          @click=${() => merge([...state.mergeSelected])}>Unir seleccionados (${state.mergeSelected.size})</button>
        <button class="btn primary" id="btn-confirm" @click=${() => send("confirm_scores")}>Confirmar puntajes</button>
      </div>` : html`<p>La manada está revisando las respuestas…</p>`}
    </div>` : nothing}
  </section>`;
}

function results(room: RoomPublicState) {
  const round = room.round!;
  const { winners, pinkCowRecipientId, majorityPlayerIds, tiedMajority, blockedAtTarget } = round.lastScoringSummary!;
  const names = (ids: string[]) => ids.map(id => round.resultNames[id]).join(", ");
  const over = room.phase === "game_over";
  const recipient = pinkCowRecipientId && round.resultNames[pinkCowRecipientId];
  return html`<section class="card result-card ${motion.celebrate ? "celebrate" : ""}">
    ${over ? html`<div class="victory" aria-hidden="true">${icon("star")}${cow()}${icon("star")}</div>` : nothing}
    <span class="kicker">${over ? "Fin de la partida" : "Resultado · Ronda " + room.questionsAsked}</span>
    <h2>${over ? `¡${names(winners)} ${winners.length > 1 ? "ganan" : "gana"}!` :
      tiedMajority ? "¡Empate!" : majorityPlayerIds.length === Object.keys(round.resultNames).length ? "¡Toda la manada!" : "¡Hay mayoría!"}</h2>
    ${tiedMajority ? html`<p>Nadie suma vacas esta ronda.</p>` : html`
      <strong class="earned">${icon("star")} +1 vaca · ${majorityPlayerIds.length} jugadores</strong>
      <p>${names(majorityPlayerIds)}</p>`}
    ${recipient ? html`<div class="pink-moment">
      <div class="cow-arrival" role="img" aria-label="Un cerdito disfrazado de vaca con un cuerno torcido">${pinkCow()}</div>
      <div>
        <span class="eyebrow">Vaca Rosa</span>
        ${motion.previousOwner ? html`<small>De ${motion.previousOwner} para</small>` : nothing}
        <strong>${recipient}</strong>
      </div>
    </div>` : nothing}
    ${blockedAtTarget.length ? html`<p>La Vaca Rosa impide ganar a ${names(blockedAtTarget)}.</p>` : nothing}
    ${isVaqueroOrHost() ? html`<button class="btn primary full" id=${over ? "btn-replay" : "btn-next"}
      @click=${() => send(over ? "play_again" : "next_round")}>${over ? "Jugar de nuevo" : "Siguiente ronda"} ${icon("right")}</button>`
      : html`<p>Espera a que el anfitrión o el Vaquero continúe.</p>`}
  </section>`;
}

function game(room: RoomPublicState) {
  const phase = room.phase === "lobby" ? lobby(room) : room.phase === "secret_answer" ? answer(room) :
    room.phase === "reveal_grouping" ? review(room) : results(room);
  return html`<main class="game">
    <header class="game-bar">
      ${wordmark()}
      <div class="room-link">Sala <strong class="room-code">${room.code}</strong>
        <button class="text-btn" id="copy-link" aria-label="Copiar enlace" @click=${copyLink}>
          ${icon(copied ? "tick" : "copy")} ${copied ? "¡Copiado!" : "Copiar enlace"}</button>
      </div>
      ${tools(true)}
    </header>
    <div class="play-area">
      <div class="stage">
        ${!state.connected ? html`<div class="card pause" role="status">
          <strong>Sin conexión. Intentando volver…</strong>
          <p>Reservamos tu puesto durante 90 segundos.</p>
          <button class="btn danger" id="force-leave" @click=${() => askToLeave(true)}>Forzar salida</button>
        </div>` : nothing}
        ${room.paused ? html`<section class="card pause" role="status">
          <h2>Partida en pausa</h2>
          <p>Necesitamos tres jugadores en línea. Comparte el enlace o espera a que vuelvan.</p>
          <p>${room.phase === "secret_answer" ? "Guardamos las respuestas y el tiempo restante."
            : "Si entra alguien nuevo, descartaremos esta ronda sin puntuar porque las respuestas ya son públicas."}</p>
          ${me()?.isHost && room.players.length < MAX_PLAYERS ? bots() : nothing}
        </section>` : nothing}
        <div ?inert=${room.paused || !state.connected}>${keyed(room.phase + room.questionsAsked, phase)}</div>
      </div>
      ${board(room)}
    </div>
    ${notes()}
    ${state.error ? html`<div class="toast" role="status">${state.error}</div>` : nothing}
  </main>`;
}

function render() {
  patch(html`${state.screen === "home" || !state.room ? home() : game(state.room)}${rules()}`, app);
  syncClock(state.room);
}

connectSocket();
render();
