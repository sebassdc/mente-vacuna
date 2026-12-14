import type { RoomPublicState } from "../shared/types";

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
let timerInterval: number | null = null;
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
  if (timerInterval) window.clearInterval(timerInterval);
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
  document.querySelector("dialog")?.remove();
  document.querySelector(".modal-backdrop")?.remove();
  if (location.pathname.startsWith("/join/")) history.replaceState(null, "", "/");
  render();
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
  dialog.innerHTML = `
    <h2 id="confirm-title">${escapeHtml(title)}</h2>
    <p>${escapeHtml(detail)}</p>
    <div class="row">
      <button class="btn btn-ghost" autofocus>Cancelar</button>
      <button class="btn btn-danger" id="confirm-action">${escapeHtml(label)}</button>
    </div>`;
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.querySelector(".btn-ghost")!.addEventListener("click", () => dialog.close());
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
    state.room = incoming;
    const localNotes = document.querySelector<HTMLTextAreaElement>("#notes-area")?.value;
    state.private = { ...priv, notes: localNotes ?? state.private?.notes ?? priv.notes };
    render();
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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderHome(): void {
  if (session) {
    app.innerHTML = `<section class="card">
      <h2>Volviendo a la sala ${escapeHtml(session.code)}…</h2>
      <p>Si perdiste la conexión, tu puesto se reserva durante 90 segundos.</p>
      <button class="btn btn-danger" id="force-leave">Forzar salida</button>
    </section>`;
    document.getElementById("force-leave")!.onclick = () => askToLeave(true);
    return;
  }
  const name = document.querySelector<HTMLInputElement>("#name-input")?.value ?? "";
  const joinCode = document.querySelector<HTMLInputElement>("#code-input")?.value ?? location.pathname.match(/\/join\/([A-Za-z0-9]+)/)?.[1]?.toUpperCase() ?? "";
  app.innerHTML = `
    <div class="logo-row">
      <span class="logo">🐄</span>
      <div>
        <h1>Mente Vacuna</h1>
        <p class="subtitle">Piensa como la manada… ¡o agárrate la Vaca Rosa!</p>
      </div>
    </div>
    <div class="card">
      <div class="field">
        <label for="name-input">Tu nombre</label>
        <input id="name-input" value="${escapeHtml(name)}" maxlength="24" placeholder="Ej. Ana" autocomplete="nickname" />
      </div>
      <div class="row">
      <button type="button" class="btn btn-primary" id="btn-create" ${!state.connected ? "disabled" : ""}>Crear sala</button>
      </div>
      <hr style="margin:1.25rem 0;border:none;border-top:2px dashed #dfe6e9" />
      <div class="field">
        <label for="code-input">Código de sala</label>
        <input id="code-input" maxlength="6" placeholder="ABCDE" value="${escapeHtml(joinCode)}" />
      </div>
      <button type="button" class="btn btn-secondary" id="btn-join" style="width:100%" ${!state.connected ? "disabled" : ""}>Unirse</button>
      <p style="margin-top:1rem;font-size:0.9rem;opacity:0.8">
        <button class="btn btn-ghost" type="button" id="btn-rules" style="padding:0.4rem 0.8rem;font-size:0.85rem">¿Cómo se juega?</button>
      </p>
    </div>
    ${state.error ? `<div class="toast">${escapeHtml(state.error)}</div>` : ""}
    ${!state.connected ? `<div class="connection-status" role="status"><span class="connection-dot"></span>Sin conexión. Reintentando…</div>` : ""}
  `;
  let createHandledAt = 0;
  const createRoom = (event?: Event) => {
    event?.preventDefault();
    if (Date.now() - createHandledAt < 500) return;
    createHandledAt = Date.now();
    const name = (document.getElementById("name-input") as HTMLInputElement).value.trim();
    if (!name) {
      state.error = "Escribe tu nombre";
      render();
      return;
    }
    if (send("create_room", { name })) {
      state.error = "Creando sala…";
      render();
    }
  };
  const createButton = document.getElementById("btn-create")!;
  createButton.addEventListener("click", createRoom);
  createButton.addEventListener("pointerup", createRoom);
  createButton.addEventListener("touchend", createRoom, { passive: false });
  document.getElementById("btn-join")!.onclick = () => {
    const name = (document.getElementById("name-input") as HTMLInputElement).value.trim();
    const code = (document.getElementById("code-input") as HTMLInputElement).value.trim();
    if (!name || !code) {
      state.error = "Nombre y código obligatorios";
      render();
      return;
    }
    send("join_room", { name, code });
  };
  document.getElementById("btn-rules")!.onclick = () => showRulesModal();
}

function showRulesModal(): void {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal" role="dialog">
      <h2>¿Cómo se juega?</h2>
      <ol style="line-height:1.55;padding-left:1.2rem">
        <li>El <strong>Vaquero</strong> lee una pregunta (carta o personalizada).</li>
        <li>Todos escriben una respuesta secreta antes de que acabe el tiempo.</li>
        <li>Se revelan las respuestas. El grupo <strong>más numeroso</strong> gana <strong>+1 vaca</strong> cada uno.</li>
        <li>Si hay <strong>empate</strong> a la mayoría, nadie gana vaca.</li>
        <li>Quien sea el <strong>único</strong> con una respuesta distinta recibe la <strong>Vaca Rosa</strong>.</li>
        <li>Ganas al llegar a <strong>8 vacas</strong> (u otra meta) <strong>sin</strong> la Vaca Rosa.</li>
      </ol>
      <button class="btn btn-primary" id="close-rules">Entendido</button>
    </div>
  `;
  document.body.appendChild(backdrop);
  backdrop.querySelector("#close-rules")!.addEventListener("click", () => backdrop.remove());
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) backdrop.remove();
  });
}

function renderTimer(): string {
  const ends = state.room?.round?.phaseEndsAt;
  if (!ends || state.room?.phase !== "secret_answer") return "";
  return `
    <div class="timer-wrap" id="timer-wrap">
      <div class="timer-head"><strong>⏱ Tiempo para responder</strong><span class="timer-label" id="timer-label">--</span></div>
      <div class="timer-bar"><div class="timer-fill" id="timer-fill"></div></div>
    </div>
  `;
}

function startTimerTick(): void {
  if (timerInterval) window.clearInterval(timerInterval);
  if (!state.room?.round?.phaseEndsAt) return;
  timerInterval = window.setInterval(() => {
    const ends = state.room?.round?.phaseEndsAt;
    const total = (state.room?.settings.roundTimeSeconds ?? 60) * 1000;
    if (!ends || state.room?.phase !== "secret_answer") return;
    const left = Math.max(0, ends - Date.now());
    const fill = document.getElementById("timer-fill");
    const label = document.getElementById("timer-label");
    if (!fill || !label) return;
    const pct = (left / total) * 100;
    fill.style.width = `${pct}%`;
    fill.style.background =
      pct < 20 ? "var(--timer-urgent)" : pct < 45 ? "var(--timer-warn)" : "var(--timer-ok)";
    label.textContent = `${Math.ceil(left / 1000)} s`;
  }, 100);
}

function renderGame(): void {
  const room = state.room!;
  const player = me();
  const joinUrl = `${location.origin}/join/${room.code}`;

  let phaseBlock = "";
  if (room.phase === "lobby") {
    phaseBlock = renderLobby(room, player);
  } else if (room.phase === "secret_answer") {
    phaseBlock = renderSecret(room, player);
  } else if (room.phase === "reveal_grouping") {
    phaseBlock = renderReveal(room);
  } else if (room.phase === "round_result") {
    phaseBlock = renderRoundResult(room);
  } else if (room.phase === "game_over") {
    phaseBlock = renderGameOver(room);
  }

  const notesOpen = document.querySelector(".notes-drawer.open") !== null;
  const draft = document.querySelector<HTMLInputElement>("#answer-input")?.value;
  const active = document.activeElement;
  const focus = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
    ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;

  app.innerHTML = `
    <header class="logo-row">
      <span class="logo">🐄</span>
      <div style="flex:1">
        <h1>Mente Vacuna</h1>
        <p class="subtitle">Sala <span class="room-code">${escapeHtml(room.code)}</span>
          <button type="button" class="btn btn-ghost" id="copy-link" style="padding:0.25rem 0.6rem;font-size:0.8rem;margin-left:0.5rem">Copiar enlace</button>
        </p>
      </div>
      <button type="button" class="btn btn-ghost" id="btn-rules-game" style="padding:0.4rem">?</button>
      <button type="button" class="btn btn-danger" id="btn-leave" style="padding:0.4rem 0.7rem">Salir</button>
    </header>
    ${!state.connected ? `<div class="card pause" role="status">
      <strong>Sin conexión. Intentando volver…</strong>
      <p>Reservamos tu puesto durante 90 segundos.</p>
      <button class="btn btn-danger" id="force-leave">Forzar salida</button>
    </div>` : ""}
    ${room.paused ? `<section class="card pause" role="status">
      <h2>Partida en pausa</h2>
      <p>Necesitamos tres jugadores en línea. Comparte el enlace o espera a que vuelvan.</p>
      <p>${room.phase === "secret_answer" ? "Guardamos las respuestas y el tiempo restante."
        : "Si entra alguien nuevo, descartaremos esta ronda sin puntuar porque las respuestas ya son públicas."}</p>
      ${player?.isHost && room.players.length < 20 ? '<button class="btn btn-primary" id="btn-bots">Completar con bots</button>' : ""}
    </section>` : ""}
    <div ${room.paused || !state.connected ? 'inert class="inactive"' : ""}>${phaseBlock}</div>
    <section class="card">
      <h3>Marcador</h3>
      <div class="players-grid">
        ${room.players
          .map(
            (p) => `
          <div class="player-chip ${p.isVaquero ? "vaquero" : ""} ${!p.connected ? "disconnected" : ""}">
            <div>${escapeHtml(p.name)}${p.id === state.private?.playerId ? " <span class=you-badge>Tú</span>" : ""}${p.isVaquero ? " 🤠" : ""}</div>
            ${p.isHost ? '<small class="host-badge">Anfitrión</small>' : ""}
            ${!p.connected ? "<small>Sin conexión · puesto reservado</small>" : ""}
            <div class="cows">🐮 ${p.cowCount}${p.hasPinkCow ? '<span class="pink-badge">Vaca Rosa</span>' : ""}</div>
            ${room.phase === "secret_answer" ? `<small>${p.hasSubmitted ? "✓ Listo" : "…"}</small>` : ""}
          </div>`,
          )
          .join("")}
      </div>
    </section>
    ${player?.isHost ? `<details class="card manage" ${document.querySelector(".manage[open]") ? "open" : ""}>
      <summary>Administrar sala</summary>
      ${room.players.filter(p => p.id !== player.id).map(p => `
        <div class="manage-player">
          <strong>${escapeHtml(p.name)}</strong>
          <button class="btn btn-ghost kick" data-id="${p.id}">Expulsar</button>
        </div>`).join("")}
      <div class="row">
        <button class="btn btn-ghost" id="restart-game">Reiniciar partida</button>
        <button class="btn btn-danger" id="close-room">Cerrar sala para todos</button>
      </div>
    </details>` : ""}
    ${state.error ? `<div class="toast">${escapeHtml(state.error)}</div>` : ""}
    <button type="button" class="notes-fab" id="notes-fab">📝 Mis notas</button>
    <aside class="notes-drawer ${notesOpen ? "open" : ""}" id="notes-drawer">
      <div class="row" style="justify-content:space-between">
        <h3 style="margin:0">Mis notas</h3>
        <button type="button" class="btn btn-ghost" id="notes-close" style="padding:0.3rem 0.6rem">✕</button>
      </div>
      <p class="subtitle" style="font-size:0.8rem">Solo tú ves esto. Se guarda en este dispositivo.</p>
      <textarea maxlength="8000" id="notes-area" placeholder="Apuntes sobre la manada…">${escapeHtml(state.private?.notes ?? "")}</textarea>
    </aside>
  `;

  document.getElementById("copy-link")!.onclick = async () => {
    await navigator.clipboard.writeText(joinUrl);
    document.getElementById("copy-link")!.textContent = "Enlace copiado";
  };
  document.getElementById("btn-rules-game")!.onclick = () => showRulesModal();
  document.getElementById("btn-leave")!.onclick = () => askToLeave(!state.connected);
  document.getElementById("force-leave")?.addEventListener("click", () => askToLeave(true));
  document.getElementById("restart-game")?.addEventListener("click", () =>
    confirmAction("¿Reiniciar la partida?", "Todos volverán a la sala de espera con cero vacas. Se conservarán las notas y el historial de preguntas.",
      "Reiniciar", () => send("restart_game")));
  document.getElementById("close-room")?.addEventListener("click", () =>
    confirmAction("¿Cerrar la sala para todos?", "La partida terminará y nadie podrá volver con este código.",
      "Cerrar sala", () => send("close_room")));
  document.querySelectorAll<HTMLButtonElement>(".kick").forEach(button => {
    const target = room.players.find(p => p.id === button.dataset.id)!;
    button.onclick = () => confirmAction(`¿Expulsar a ${target.name}?`,
      target.isBot ? "El bot dejará la partida y perderá sus vacas." :
        "Perderá su puesto y sus vacas. Podrá volver a entrar con el código de la sala.",
      "Expulsar", () => send("kick_player", { playerId: target.id }));
  });
  document.getElementById("notes-fab")!.onclick = () => {
    document.getElementById("notes-drawer")!.classList.add("open");
  };
  document.getElementById("notes-close")!.onclick = () => {
    document.getElementById("notes-drawer")!.classList.remove("open");
  };
  const notesArea = document.getElementById("notes-area") as HTMLTextAreaElement;
  notesArea.oninput = () => {
    if (state.private) state.private.notes = notesArea.value;
    const text = notesArea.value;
    try { localStorage.setItem(notesStorageKey(room.code), text); } catch { /* Sin almacenamiento */ }
    window.clearTimeout(notesDebounce);
    notesDebounce = window.setTimeout(() => {
      if (state.connected) send("update_notes", { notes: text });
    }, 400);
  };

  const answer = document.querySelector<HTMLInputElement>("#answer-input");
  if (answer && draft !== undefined) answer.value = draft;
  if (focus) {
    const input = document.getElementById(focus.id) as HTMLInputElement | HTMLTextAreaElement | null;
    input?.focus({ preventScroll: true });
    if (focus.start !== null) input?.setSelectionRange(focus.start, focus.end);
  }
  wirePhaseHandlers();
  startTimerTick();
}

function renderLobby(
  room: RoomPublicState,
  player: ReturnType<typeof me>,
): string {
  const host = player?.isHost;
  const admin = isVaqueroOrHost();
  const count = room.players.filter(p => p.connected).length;
  const busy = room.generating;
  const ai = room.settings.aiEnabled;
  const missing = Math.max(0, 3 - count);
  const cards = room.deckRemaining === 1 ? "Queda una carta sin jugar." : `Quedan ${room.deckRemaining} cartas sin jugar.`;
  return `
    <section class="card lobby">
      <h2>Sala de espera</h2>
      <p class="room-summary">${count} de 20 en línea · ${missing
        ? (missing === 1 ? "Falta una persona" : "Faltan dos personas") + " para empezar"
        : "¡Ya pueden jugar!"}</p>
      ${host ? `
        <div class="settings-grid">
          <div><label for="set-time">Tiempo por ronda</label>
            <select id="set-time" ${busy ? "disabled" : ""}>
              ${[30, 45, 60, 90].map(t => `<option value="${t}" ${room.settings.roundTimeSeconds === t ? "selected" : ""}>${t} segundos</option>`).join("")}
            </select>
          </div>
          <div><label for="set-target">Vacas para ganar</label>
            <input type="number" id="set-target" min="4" max="20" value="${room.settings.targetCows}" ${busy ? "disabled" : ""} />
          </div>
        </div>
        ${count < 4 && room.players.length < 20 ? '<button class="btn btn-ghost" id="btn-bots">Completar con bots</button>' : ""}
      ` : `<p>${room.settings.roundTimeSeconds} segundos por ronda · Meta de ${room.settings.targetCows} vacas</p>`}
      <div class="deck-info">
        <div class="row">
          <strong>${ai ? "Preguntas con IA" : "Mazo en español"}</strong>
          <span>${room.questionsAsked} ${room.questionsAsked === 1 ? "pregunta jugada" : "preguntas jugadas"} en esta sala</span>
        </div>
        ${room.aiAvailable && host ? `
          <label class="ai-toggle"><input id="set-ai" type="checkbox" ${ai ? "checked" : ""} ${busy ? "disabled" : ""} />
            Usar IA para preguntas y sinónimos</label>` : ""}
        ${ai || (room.aiAvailable && host) ? `
          <p>Con la IA activa, OpenRouter recibe las últimas 30 preguntas de la sala, incluidas las personalizadas, y las respuestas de la ronda al revelarlas. Tus notas siguen siendo privadas.</p>` : ""}
        ${!ai ? `<p>${room.deckRemaining ? `${cards} Detectamos errores de escritura y sinónimos comunes.` : "Se acabaron las cartas. Escribe una pregunta nueva."}</p>` : ""}
      </div>
      ${admin ? `
        <div class="field">
          <label for="custom-q">Tu propia pregunta (opcional)</label>
          <input id="custom-q" maxlength="160" placeholder="${ai ? "Déjalo en blanco para usar la IA" : "Déjalo en blanco para sacar una carta"}"
            value="${escapeHtml(state.customQuestion)}" ${busy ? "disabled" : ""} />
        </div>
        ${room.questionError ? `<p role="alert" class="question-error">${escapeHtml(room.questionError)}</p>` : ""}
        <button class="btn btn-primary" id="btn-start" ${missing || busy ? "disabled" : ""}>
          ${busy ? "Preparando una pregunta nueva…" : "Empezar ronda"}
        </button>
      ` : `<p role="status">${busy ? "Preparando una pregunta nueva…" : "Espera a que empiece la ronda."}</p>`}
    </section>
  `;
}

function renderSecret(room: RoomPublicState, player: ReturnType<typeof me>): string {
  const submitted = player?.hasSubmitted;
  const draft = state.private?.myAnswer ?? "";
  return `
    <section class="card">
      <p class="subtitle">Pregunta</p>
      <p class="question-big">${escapeHtml(room.round?.question ?? "")}</p>
      ${room.round?.usedFallback ? '<p class="hint">La IA no encontró una pregunta nueva. Usamos una carta del mazo.</p>' : ""}
      ${room.settings.aiEnabled ? '<p class="hint">Al revelar, OpenRouter revisará las respuestas para sugerir sinónimos.</p>' : ""}
      ${renderTimer()}
      ${
        !submitted
          ? `
        <div class="field">
          <label>Tu respuesta secreta</label>
          <input id="answer-input" maxlength="120" placeholder="Escribe aquí…" value="${escapeHtml(draft)}" />
        </div>
        <button class="btn btn-secondary" id="btn-submit">Bloquear respuesta</button>
      `
          : `<p style="text-align:center;font-weight:700">✓ Respuesta enviada. Esperando a la manada…</p>`
      }
    </section>
  `;
}

function renderReveal(room: RoomPublicState): string {
  const round = room.round!;
  const admin = isVaqueroOrHost();
  const groups = Object.entries(round.mergeGroups).map(([id, members]) => ({
    id, items: members.map(pid => round.answers.find(a => a.playerId === pid)!),
  }));
  const labels = new Map(groups.map(g => [g.id, escapeHtml(g.items[0].text || "Sin respuesta")]));
  const status = round.synonymStatus === "loading" ? "Buscando sinónimos… Puedes seguir agrupando."
    : round.synonymStatus === "unavailable" ? "La IA no respondió. Sigues teniendo las sugerencias locales."
    : !round.suggestedMerges.length ? "No quedan sugerencias. Puedes agrupar a mano." : "";

  return `
    <section class="card review">
      <h2 class="question-big">${escapeHtml(round.question)}</h2>
      ${admin ? `
        <p>Revisa las coincidencias antes de puntuar. También puedes seleccionar varios grupos para unirlos.</p>
        <div class="suggestions">
          ${round.suggestedMerges.map(({ groupIds: [a, b], reason }) => `
            <div class="pair">
              <div><small>${escapeHtml(reason)}</small>
                <strong>«${labels.get(a)}» y «${labels.get(b)}»</strong></div>
              <div class="pair-actions" data-first="${a}" data-second="${b}">
                <button class="btn btn-primary suggest-merge">Unir</button>
                <button class="btn btn-ghost dismiss">Descartar</button>
              </div>
            </div>`).join("")}
          <div role="status" class="hint">${status}</div>
        </div>` : "<p>La manada está revisando las respuestas…</p>"}
      <div class="answer-grid" id="answer-grid">
        ${groups.map(({id, items}) => {
          const selected = state.mergeSelected.has(id);
          return `
            <div class="answer-card ${selected ? "selected-merge" : ""}">
              <button class="group-toggle" data-gid="${id}" aria-pressed="${selected}" ${admin ? "" : "disabled"}>
                <strong>${labels.get(id)}</strong><span class="group-tag">${items.length}</span>
              </button>
              ${items.map(item => `
                <div class="who">
                  <span>${escapeHtml(item.playerName)}${items.length > 1 ? ` · ${escapeHtml(item.text || "Sin respuesta")}` : ""}</span>
                  ${admin && items.length > 1 ? `<button class="split" data-group="${id}" data-player="${item.playerId}"
                    aria-label="Separar a ${escapeHtml(item.playerName)}">Separar</button>` : ""}
                </div>`).join("")}
            </div>`;
        }).join("")}
      </div>
      ${admin ? `
        <div class="row review-actions">
          <button class="btn btn-ghost" id="btn-merge" ${state.mergeSelected.size < 2 ? "disabled" : ""}>Unir seleccionados (${state.mergeSelected.size})</button>
          <button class="btn btn-primary" id="btn-confirm">Confirmar puntajes</button>
        </div>` : ""}
    </section>
  `;
}

function renderRoundResult(room: RoomPublicState): string {
  const s = room.round?.lastScoringSummary;
  let text = "Ronda terminada.";
  if (s?.tiedMajority) text = "Empate a la mayoría: nadie gana vaca.";
  else if (s?.majorityPlayerIds.length)
    text = `Cada integrante del grupo mayoritario gana una vaca (${s.majorityPlayerIds.length} jugadores).`;
  if (s?.pinkCowMoved && s.pinkCowRecipientId) {
    const name = room.round?.resultNames[s.pinkCowRecipientId] ?? "alguien que salió";
    text += ` La Vaca Rosa va para ${name}.`;
  }
  const blocked = s?.blockedAtTarget ?? [];
  const blockedHtml =
    blocked.length > 0
      ? `<div class="blocked-msg">⚠️ ${escapeHtml(blocked.map((id) => room.round?.resultNames[id]).join(", "))} tiene la meta pero la Vaca Rosa le bloquea la victoria.</div>`
      : "";

  return `
    <section class="card result-card ${s?.pinkCowMoved ? "pink-moment" : ""}">
      <h2>Resultado</h2>
      <p>${escapeHtml(text)}</p>
      ${blockedHtml}
      <button class="btn btn-primary" id="btn-next" ${!isVaqueroOrHost() ? "disabled" : ""}>Siguiente ronda</button>
    </section>
  `;
}

function renderGameOver(room: RoomPublicState): string {
  const s = room.round?.lastScoringSummary;
  const winners = (s?.winners ?? [])
    .map((id) => room.round?.resultNames[id])
    .filter(Boolean);
  return `
    <section class="card celebrate">
      <div class="emoji">🎉🐄🎉</div>
      <h2>¡${winners.length ? escapeHtml(winners.join(" y ")) : "Alguien"} gana!</h2>
      <p>Meta alcanzada con ${room.settings.targetCows} vacas y sin la Vaca Rosa.</p>
      <button class="btn btn-secondary" id="btn-replay" ${!isVaqueroOrHost() ? "disabled" : ""}>Jugar de nuevo</button>
    </section>
  `;
}

function wirePhaseHandlers(): void {
  document.getElementById("set-ai")?.addEventListener("change", e => {
    send("update_settings", { settings: { aiEnabled: (e.target as HTMLInputElement).checked } });
  });
  document.getElementById("custom-q")?.addEventListener("input", e => {
    state.customQuestion = (e.target as HTMLInputElement).value;
    document.querySelector(".question-error")?.remove();
  });
  document.getElementById("set-time")?.addEventListener("change", (e) => {
    send("update_settings", {
      settings: { roundTimeSeconds: Number((e.target as HTMLSelectElement).value) },
    });
  });
  document.getElementById("set-target")?.addEventListener("change", (e) => {
    send("update_settings", {
      settings: { targetCows: Number((e.target as HTMLInputElement).value) },
    });
  });
  document.getElementById("btn-bots")?.addEventListener("click", () => send("add_bots"));
  document.getElementById("btn-start")?.addEventListener("click", () => {
    const cq = (document.getElementById("custom-q") as HTMLInputElement | null)?.value ?? "";
    state.customQuestion = cq;
    send("start_round", { customQuestion: cq });
  });
  document.getElementById("btn-submit")?.addEventListener("click", () => {
    const text = (document.getElementById("answer-input") as HTMLInputElement).value;
    if (text.trim()) send("submit_answer", { text });
    else document.getElementById("answer-input")?.focus();
  });
  document.querySelectorAll(".group-toggle").forEach((el) => {
    el.addEventListener("click", () => {
      if (!isVaqueroOrHost()) return;
      const gid = (el as HTMLElement).dataset.gid!;
      if (state.mergeSelected.has(gid)) state.mergeSelected.delete(gid);
      else state.mergeSelected.add(gid);
      render();
    });
  });
  document.querySelectorAll<HTMLElement>(".pair-actions").forEach(el => {
    const { first, second } = el.dataset;
    el.querySelector(".suggest-merge")!.addEventListener("click", () => {
      state.mergeSelected.clear();
      send("merge_groups", { sourceGroupIds: [second], targetGroupId: first });
    });
    el.querySelector(".dismiss")!.addEventListener("click", () => {
      send("dismiss_suggestion", { first, second });
    });
  });
  document.querySelectorAll<HTMLElement>(".split").forEach(el => {
    el.onclick = () => {
      state.mergeSelected.clear();
      send("split_group", { groupId: el.dataset.group, playerIds: [el.dataset.player] });
    };
  });
  document.getElementById("btn-merge")?.addEventListener("click", () => {
    const ids = [...state.mergeSelected];
    if (ids.length < 2) {
      state.error = "Selecciona al menos 2 grupos";
      render();
      return;
    }
    const target = ids[0]!;
    send("merge_groups", { sourceGroupIds: ids.slice(1), targetGroupId: target });
    state.mergeSelected.clear();
  });
  document.getElementById("btn-confirm")?.addEventListener("click", () => send("confirm_scores"));
  document.getElementById("btn-next")?.addEventListener("click", () => send("next_round"));
  document.getElementById("btn-replay")?.addEventListener("click", () => send("play_again"));
}

function render(): void {
  if (state.screen === "home" || !state.room) renderHome();
  else renderGame();
}

connectSocket();
render();
