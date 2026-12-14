import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { createOpenRouter } from "./openrouter.js";
import { GameRoom } from "./room.js";
import { generateRoomCode } from "./roomCode.js";
import { MAX_PLAYERS, type LobbySettings } from "../shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3847);
const isProd = process.env.NODE_ENV === "production";

const ai = createOpenRouter(process.env.OPENROUTER_API_KEY, process.env.OPENROUTER_MODEL);
const rooms = new Map<string, GameRoom>();
const socketPlayer = new WeakMap<WebSocket, { roomCode: string; playerId: string }>();
const playerSocket = new Map<string, WebSocket>();

function createRoom(): GameRoom {
  let code = generateRoomCode();
  while (rooms.has(code)) code = generateRoomCode();
  const room = new GameRoom(code, ai, broadcast);
  rooms.set(code, room);
  return room;
}

function detach(id: string, message?: string): void {
  const ws = playerSocket.get(id);
  if (!ws) return;
  playerSocket.delete(id);
  socketPlayer.delete(ws);
  send(ws, "left_room", { message });
}

function closeRoom(room: GameRoom): void {
  rooms.delete(room.code);
  for (const id of room.players.keys()) detach(id, "El anfitrión cerró la sala.");
  room.dispose();
}

function broadcast(room: GameRoom): void {
  if (rooms.get(room.code) !== room) return;
  if (!room.humanCount) return closeRoom(room);
  const publicState = room.toPublic();
  for (const player of room.players.values()) {
    const ws = playerSocket.get(player.id);
    if (!ws) continue;
    send(ws, "state", {
      public: publicState,
      private: {
        playerId: player.id,
        token: player.token,
        notes: player.notes,
        myAnswer: room.phase === "secret_answer" ? player.answerText : undefined,
      },
    });
  }
}

function attach(ws: WebSocket, room: GameRoom, player: { id: string; token: string }): void {
  const previous = playerSocket.get(player.id);
  if (previous) {
    socketPlayer.delete(previous);
    previous.close(4001, "Sesión abierta en otra pestaña");
  }
  socketPlayer.set(ws, { roomCode: room.code, playerId: player.id });
  playerSocket.set(player.id, ws);
  send(ws, "joined", { code: room.code, playerId: player.id, token: player.token, joinUrl: `/join/${room.code}` });
  broadcast(room);
}

const app = express();
app.use(express.json());

const clientDir = isProd
  ? path.join(__dirname, "../client")
  : path.join(__dirname, "../../dist/client");

if (!isProd && !fs.existsSync(clientDir)) {
  const { build } = await import("vite");
  await build({
    configFile: path.join(__dirname, "../../vite.config.ts"),
    logLevel: "warn",
  });
}

app.use(express.static(clientDir));
app.get("/join/:code", (_req, res) => {
  res.sendFile(path.join(clientDir, "index.html"));
});
app.get("*", (_req, res) => {
  res.sendFile(path.join(clientDir, "index.html"));
});

export const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

// Detecta también conexiones que desaparecen sin mandar un cierre de WebSocket.
const awaitingPong = new WeakSet<WebSocket>();
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (awaitingPong.has(ws)) ws.terminate();
    else if (ws.readyState === WebSocket.OPEN) {
      awaitingPong.add(ws);
      ws.ping();
    }
  }
}, 15_000).unref();
server.on("close", () => {
  clearInterval(heartbeat);
  for (const room of rooms.values()) closeRoom(room);
});

wss.on("connection", (ws) => {
  ws.on("pong", () => awaitingPong.delete(ws));
  ws.on("error", () => ws.terminate());
  ws.on("message", (raw) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      const msg = JSON.parse(String(raw)) as { type: string; payload?: Record<string, unknown> };
      handleMessage(ws, msg);
    } catch {
      ws.send(JSON.stringify({ type: "error", payload: { message: "Mensaje inválido" } }));
    }
  });

  ws.on("close", () => {
    const meta = socketPlayer.get(ws);
    if (!meta || playerSocket.get(meta.playerId) !== ws) return;
    playerSocket.delete(meta.playerId);
    socketPlayer.delete(ws);
    const room = rooms.get(meta.roomCode);
    if (room) {
      room.setDisconnected(meta.playerId);
      broadcast(room);
    }
  });
});

function send(ws: WebSocket, type: string, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, payload }));
}

function handleMessage(
  ws: WebSocket,
  msg: { type: string; payload?: Record<string, unknown> },
): void {
  const { type, payload = {} } = msg;

  const meta = socketPlayer.get(ws);
  if (!meta) {
    const code = String(payload.code ?? "").trim().toUpperCase();
    const name = String(payload.name ?? "").trim().slice(0, 24);
    if (type === "create_room" || type === "join_room") {
      if (!name) return send(ws, "error", { message: "Escribe tu nombre" });
      const room = type === "create_room" ? createRoom() : rooms.get(code);
      if (!room) return send(ws, "error", { message: "Sala no encontrada" });
      if (room.players.size >= MAX_PLAYERS) return send(ws, "error", { message: `La sala está llena (máx. ${MAX_PLAYERS})` });
      if (room.phase !== "lobby" && !room.paused)
        return send(ws, "error", { message: "Hay una ronda en curso. Únete en la sala de espera." });
      return attach(ws, room, room.addPlayer(name, type === "create_room"));
    }
    if (type === "reconnect") {
      const room = rooms.get(code);
      const player = room?.reconnect(String(payload.token ?? ""));
      if (!room || !player) return send(ws, "left_room", { message: "Tu sesión terminó. Puedes volver a unirte." });
      return attach(ws, room, player);
    }
    return send(ws, "error", { message: "No estás en una sala" });
  }

  const room = rooms.get(meta.roomCode);
  const me = room?.players.get(meta.playerId);
  if (!room || !me || playerSocket.get(me.id) !== ws) return;
  switch (type) {
    case "leave_room":
    case "kick_player": {
      const kick = type === "kick_player";
      const id = kick ? String(payload.playerId) : me.id;
      if (kick && (!me.isHost || id === me.id)) break;
      if (room.removePlayer(id)) {
        detach(id, kick ? "El anfitrión te retiró de la sala." : undefined);
        broadcast(room);
      }
      break;
    }
    case "close_room": {
      if (me.isHost) closeRoom(room);
      break;
    }
    case "restart_game": {
      if (!me.isHost) break;
      room.restart();
      broadcast(room);
      break;
    }
    case "update_settings": {
      if (!me.isHost || room.phase !== "lobby") break;
      const s = payload.settings as Partial<LobbySettings> | undefined;
      if (s) {
        if ([30, 45, 60, 90].includes(Number(s.roundTimeSeconds))) {
          room.settings.roundTimeSeconds = Number(s.roundTimeSeconds);
        }
        const target = Number(s.targetCows);
        if (target >= 4 && target <= 20) room.settings.targetCows = target;
        if (typeof s.aiEnabled === "boolean") room.setAI(s.aiEnabled);
      }
      broadcast(room);
      break;
    }
    case "add_bots": {
      if (!me.isHost || (room.phase !== "lobby" && !room.paused)) break;
      while (room.onlineCount < 4 && room.players.size < MAX_PLAYERS &&
             (room.phase === "lobby" || room.paused)) room.addBot();
      broadcast(room);
      break;
    }
    case "start_round": {
      const vaquero = room.getVaquero();
      if (vaquero?.id !== me.id && !me.isHost) break;
      const custom = String(payload.customQuestion ?? "");
      if (room.canStart()) {
        room.startRound(custom);
        broadcast(room);
      }
      break;
    }
    case "submit_answer": {
      room.submitAnswer(me.id, String(payload.text ?? ""));
      broadcast(room);
      break;
    }
    case "dismiss_suggestion": {
      if (!me.isHost && room.getVaquero()?.id !== me.id) break;
      room.dismissSuggestion(String(payload.first), String(payload.second));
      broadcast(room);
      break;
    }
    case "merge_groups": {
      const vaquero = room.getVaquero();
      if (vaquero?.id !== me.id && !me.isHost) break;
      const sources = Array.isArray(payload.sourceGroupIds) ? payload.sourceGroupIds.map(String) : [];
      const target = String(payload.targetGroupId ?? "");
      room.mergeAnswerGroups(sources, target);
      broadcast(room);
      break;
    }
    case "split_group": {
      const vaquero = room.getVaquero();
      if (vaquero?.id !== me.id && !me.isHost) break;
      room.splitAnswerGroup(String(payload.groupId ?? ""), Array.isArray(payload.playerIds) ? payload.playerIds.map(String) : []);
      broadcast(room);
      break;
    }
    case "confirm_scores": {
      const vaquero = room.getVaquero();
      if (vaquero?.id !== me.id && !me.isHost) break;
      room.confirmScores();
      broadcast(room);
      break;
    }
    case "next_round": {
      if (!me.isHost && room.getVaquero()?.id !== me.id) break;
      if (room.phase !== "round_result") break;
      room.nextRound();
      broadcast(room);
      break;
    }
    case "play_again": {
      if (!me.isHost && room.getVaquero()?.id !== me.id) break;
      room.playAgain();
      broadcast(room);
      break;
    }
    case "update_notes": {
      room.setPrivateNotes(me.id, String(payload.notes ?? ""));
      send(ws, "notes_saved", { notes: room.getPrivateNotes(me.id) });
      break;
    }
    default:
      send(ws, "error", { message: "Comando desconocido" });
  }
}

server.listen(PORT, process.env.HOST || "0.0.0.0", () => {
  const address = server.address();
  if (address && typeof address !== "string") console.log(`🐄 Mente Vacuna en http://localhost:${address.port}`);
});
