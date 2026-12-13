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

function notesStorageKey(code: string): string {
  return `mente-vacuna-notas-${code}-${state.private?.token ?? "sesion"}`;
}

function loadSession(): { code: string; token: string; name: string } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveSession(code: string, token: string, name: string): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ code, token, name }));
}

let ws: WebSocket | null = null;
let timerInterval: number | null = null;
let reconnectTimer: number | null = null;
let connectAttempt = 0;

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
    connectAttempt = 0;
    state.connected = true;
    const sess = loadSession();
    if (sess) {
      send("reconnect", { code: sess.code, token: sess.token });
    } else {
      render();
    }
  };
  ws.onclose = () => {
    window.clearTimeout(connectionTimeout);
    state.connected = false;
    if (state.screen === "home") render();
    const delay = Math.min(10000, 1000 * 2 ** Math.min(connectAttempt++, 4));
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connectSocket, delay);
  };
  ws.onerror = () => socket.close();
  ws.onmessage = (ev) => {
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

function handleServerMessage(msg: { type: string; payload: Record<string, unknown> }): void {
  if (msg.type === "error") {
    state.error = String(msg.payload.message ?? "Error");
    if (/Sala no encontrada|Sesión no encontrada/i.test(state.error)) {
      localStorage.removeItem(STORAGE_KEY);
      state.private = null;
      state.screen = "home";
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
    const nameInput = (document.getElementById("name-input") as HTMLInputElement | null)?.value;
    saveSession(code, token, nameInput?.trim() || "Jugador");
    state.screen = "game";
    state.private = {
      playerId: String(msg.payload.playerId),
      token,
    };
    render();
    const savedNotes = localStorage.getItem(notesStorageKey(code));
    if (savedNotes) send("update_notes", { notes: savedNotes });
  }
  if (msg.type === "left_room") {
    localStorage.removeItem(STORAGE_KEY);
    state.room = null;
    state.private = null;
    state.screen = "home";
    render();
    return;
  }
  if (msg.type === "state") {
    state.room = msg.payload.public as RoomPublicState;
    const priv = msg.payload.private as PrivateState | undefined;
    if (priv) {
      state.private = { ...state.private!, ...priv };
      if (priv.notes && state.room) {
        localStorage.setItem(notesStorageKey(state.room.code), priv.notes);
      }
    }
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
  const joinCode = location.pathname.match(/\/join\/([A-Za-z0-9]+)/)?.[1]?.toUpperCase() ?? "";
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
        <input id="name-input" maxlength="24" placeholder="Ej. Ana" autocomplete="nickname" />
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
    ${phaseBlock}
    <section class="card">
      <h3>Marcador</h3>
      <div class="players-grid">
        ${room.players
          .map(
            (p) => `
          <div class="player-chip ${p.isVaquero ? "vaquero" : ""} ${!p.connected ? "disconnected" : ""}">
            <div>${escapeHtml(p.name)}${p.id === state.private?.playerId ? " <span class=you-badge>Tú</span>" : ""}${p.isVaquero ? " 🤠" : ""}</div>
            <div class="cows">🐮 ${p.cowCount}${p.hasPinkCow ? '<span class="pink-badge">Vaca Rosa</span>' : ""}</div>
            ${room.phase === "secret_answer" ? `<small>${p.hasSubmitted ? "✓ Listo" : "…"}</small>` : ""}
          </div>`,
          )
          .join("")}
      </div>
    </section>
    ${state.error ? `<div class="toast">${escapeHtml(state.error)}</div>` : ""}
    <button type="button" class="notes-fab" id="notes-fab">📝 Mis notas</button>
    <aside class="notes-drawer ${notesOpen ? "open" : ""}" id="notes-drawer">
      <div class="row" style="justify-content:space-between">
        <h3 style="margin:0">Mis notas</h3>
        <button type="button" class="btn btn-ghost" id="notes-close" style="padding:0.3rem 0.6rem">✕</button>
      </div>
      <p class="subtitle" style="font-size:0.8rem">Solo tú ves esto. Se guarda en este dispositivo.</p>
      <textarea id="notes-area" placeholder="Apuntes sobre la manada…">${escapeHtml(state.private?.notes ?? localStorage.getItem(notesStorageKey(room.code)) ?? "")}</textarea>
    </aside>
  `;

  document.getElementById("copy-link")!.onclick = async () => {
    await navigator.clipboard.writeText(joinUrl);
    state.error = "Enlace copiado";
    render();
  };
  document.getElementById("btn-rules-game")!.onclick = () => showRulesModal();
  document.getElementById("btn-leave")!.onclick = () => {
    if (window.confirm("¿Salir de esta sala? Podrás crear o unirte a otra después.")) send("leave_room");
  };
  document.getElementById("notes-fab")!.onclick = () => {
    document.getElementById("notes-drawer")!.classList.add("open");
  };
  document.getElementById("notes-close")!.onclick = () => {
    document.getElementById("notes-drawer")!.classList.remove("open");
  };
  const notesArea = document.getElementById("notes-area") as HTMLTextAreaElement;
  let notesDebounce: number;
  notesArea.oninput = () => {
    window.clearTimeout(notesDebounce);
    notesDebounce = window.setTimeout(() => {
      const text = notesArea.value;
      localStorage.setItem(notesStorageKey(room.code), text);
      send("update_notes", { notes: text });
    }, 400);
  };

  wirePhaseHandlers(room);
  startTimerTick();
}

function renderLobby(
  room: RoomPublicState,
  player: ReturnType<typeof me>,
): string {
  const host = player?.isHost;
  return `
    <section class="card">
      <h2>Lobby</h2>
      <p>${room.players.length} jugador(es) · mínimo 3</p>
      ${
        host
          ? `
      <div class="field"><label>Tiempo por ronda</label>
        <select id="set-time">
          ${[30, 45, 60, 90].map((t) => `<option value="${t}" ${room.settings.roundTimeSeconds === t ? "selected" : ""}>${t} segundos</option>`).join("")}
        </select>
      </div>
      <div class="field"><label>Vacas para ganar</label>
        <input type="number" id="set-target" min="4" max="20" value="${room.settings.targetCows}" />
      </div>
      <button class="btn btn-ghost" id="btn-bots">Agregar bots de prueba</button>
      `
          : "<p class=\"subtitle\">Esperando al anfitrión…</p>"
      }
      <div class="field" style="margin-top:1rem">
        <label>Pregunta personalizada (opcional, vaquero)</label>
        <input id="custom-q" placeholder="Escribe tu pregunta…" value="${escapeHtml(state.customQuestion)}" />
      </div>
      <button class="btn btn-primary" id="btn-start" ${(!player?.isVaquero && !host) || room.players.length < 3 ? "disabled" : ""}>
        ${room.players.length < 3 ? "Mínimo 3 jugadores" : player?.isVaquero ? "Sacar carta y empezar ronda" : host ? "Empezar ronda (como anfitrión)" : "Esperando al vaquero"}
      </button>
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
  const groups = room.round?.mergeGroups ?? {};
  const answers = room.round?.answers ?? [];
  const byGroup = new Map<string, typeof answers>();
  for (const a of answers) {
    if (!byGroup.has(a.groupId)) byGroup.set(a.groupId, []);
    byGroup.get(a.groupId)!.push(a);
  }

  return `
    <section class="card">
      <p class="question-big">${escapeHtml(room.round?.question ?? "")}</p>
      <p class="subtitle" style="text-align:center;margin-bottom:1rem">
        ${isVaqueroOrHost() ? "Toca respuestas para fusionar grupos equivalentes, luego confirma." : "El vaquero agrupa las respuestas…"}
      </p>
      ${(room.round?.suggestedMerges?.length && isVaqueroOrHost()) ? `<div class="suggestions"><strong>💡 Sugerencias</strong>${room.round.suggestedMerges.map((s) => `<button class="suggestion" data-suggestion="${escapeHtml(JSON.stringify(s.groupIds))}">Fusionar (${s.confidence}%)</button>`).join("")}</div>` : ""}
      <div class="answer-grid" id="answer-grid">
        ${[...byGroup.entries()]
          .map(([gid, items]) => {
            const text = items.map((i) => i.text).find((t) => t) ?? "(vacío)";
            const sel = state.mergeSelected.has(gid) ? "selected-merge" : "";
            return `
            <div class="answer-card ${sel}" data-gid="${escapeHtml(gid)}">
              <strong>${escapeHtml(text)}</strong> <span class="group-tag">${items.length} · grupo ${gid.slice(0, 4)}</span>
              <div class="who">${items.map((i) => escapeHtml(i.playerName)).join(", ")}</div>
            </div>`;
          })
          .join("")}
      </div>
      ${
        isVaqueroOrHost()
          ? `
        <div class="row" style="margin-top:1rem">
          <button class="btn btn-ghost" id="btn-merge">Fusionar seleccionados</button>
          <button class="btn btn-primary" id="btn-confirm">Confirmar puntajes</button>
        </div>
      `
          : ""
      }
    </section>
  `;
}

function renderRoundResult(room: RoomPublicState): string {
  const s = room.round?.lastScoringSummary;
  let text = "Ronda terminada.";
  if (s?.tiedMajority) text = "Empate a la mayoría: nadie gana vaca.";
  else if (s?.majorityPlayerIds.length)
    text = `Mayoría: +1 vaca para ${s.majorityPlayerIds.length} jugador(es).`;
  if (s?.pinkCowMoved && s.pinkCowRecipientId) {
    const name = room.players.find((p) => p.id === s.pinkCowRecipientId)?.name ?? "?";
    text += ` La Vaca Rosa va para ${name}.`;
  }
  const blocked = s?.blockedAtTarget ?? [];
  const blockedHtml =
    blocked.length > 0
      ? `<div class="blocked-msg">⚠️ ${blocked.map((id) => room.players.find((p) => p.id === id)?.name).join(", ")} tiene la meta pero la Vaca Rosa le bloquea la victoria.</div>`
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
    .map((id) => room.players.find((p) => p.id === id)?.name)
    .filter(Boolean);
  return `
    <section class="card celebrate">
      <div class="emoji">🎉🐄🎉</div>
      <h2>¡${winners.length ? escapeHtml(winners.join(" y ")) : "Alguien"} gana!</h2>
      <p>Llegaste a ${room.settings.targetCows} vacas sin la Vaca Rosa.</p>
      <button class="btn btn-secondary" id="btn-replay">Jugar de nuevo</button>
    </section>
  `;
}

function wirePhaseHandlers(room: RoomPublicState): void {
  document.getElementById("set-time")?.addEventListener("change", (e) => {
    send("update_settings", {
      settings: { ...room.settings, roundTimeSeconds: Number((e.target as HTMLSelectElement).value) },
    });
  });
  document.getElementById("set-target")?.addEventListener("change", (e) => {
    send("update_settings", {
      settings: { ...room.settings, targetCows: Number((e.target as HTMLInputElement).value) },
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
    send("submit_answer", { text });
  });
  document.querySelectorAll(".answer-card").forEach((el) => {
    el.addEventListener("click", () => {
      if (!isVaqueroOrHost()) return;
      const gid = (el as HTMLElement).dataset.gid!;
      if (state.mergeSelected.has(gid)) state.mergeSelected.delete(gid);
      else state.mergeSelected.add(gid);
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".suggestion").forEach((el) => el.addEventListener("click", () => {
    const ids = JSON.parse(el.dataset.suggestion ?? "[]") as string[];
    if (ids.length === 2) send("merge_groups", { sourceGroupIds: [ids[1]], targetGroupId: ids[0] });
  }));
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
