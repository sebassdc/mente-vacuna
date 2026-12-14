import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { createOpenRouter } from "./openrouter.js";
import { GameRoom } from "./room.js";
import { generateRoomCode } from "./roomCode.js";
import type { LobbySettings } from "../shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3847);
const isProd = process.env.NODE_ENV === "production";

const ai = createOpenRouter(process.env.OPENROUTER_API_KEY, process.env.OPENROUTER_MODEL);
const rooms = new Map<string, GameRoom>();
const socketPlayer = new WeakMap<WebSocket, { roomCode: string; playerId: string }>();
const playerSocket = new Map<string, WebSocket>();

function getOrCreateRoom(code?: string): GameRoom {
  if (code && rooms.has(code)) return rooms.get(code)!;
  let newCode = generateRoomCode();
  while (rooms.has(newCode)) newCode = generateRoomCode();
  const room = new GameRoom(newCode, ai, broadcast);
  rooms.set(newCode, room);
  return room;
}

function broadcast(room: GameRoom): void {
  for (const [ws, meta] of allSocketsInRoom(room.code)) {
    const personalized = JSON.stringify({
      type: "state",
      payload: {
        public: room.toPublic(meta.playerId),
        private: {
          playerId: meta.playerId,
          token: room.players.get(meta.playerId)?.token,
          notes: room.getPrivateNotes(meta.playerId),
          myAnswer:
            room.phase === "secret_answer"
              ? room.players.get(meta.playerId)?.answerText
              : undefined,
        },
      },
    });
    if (ws.readyState === WebSocket.OPEN) ws.send(personalized);
  }
}

function allSocketsInRoom(
  code: string,
): Iterable<[WebSocket, { roomCode: string; playerId: string }]> {
  const list: [WebSocket, { roomCode: string; playerId: string }][] = [];
  wss.clients.forEach((ws) => {
    const meta = socketPlayer.get(ws);
    if (meta?.roomCode === code) list.push([ws, meta]);
  });
  return list;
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
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as { type: string; payload?: Record<string, unknown> };
      handleMessage(ws, msg);
    } catch {
      ws.send(JSON.stringify({ type: "error", payload: { message: "Mensaje inválido" } }));
    }
  });

  ws.on("close", () => {
    const meta = socketPlayer.get(ws);
    if (meta) {
      const room = rooms.get(meta.roomCode);
      if (room) {
        if (playerSocket.get(meta.playerId) === ws) {
          room.setDisconnected(meta.playerId);
          playerSocket.delete(meta.playerId);
        }
        broadcast(room);
      }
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

  if (type === "create_room") {
    const name = String(payload.name ?? "").trim().slice(0, 24);
    if (!name) return send(ws, "error", { message: "Escribe tu nombre" });
    const room = getOrCreateRoom();
    const player = room.addPlayer(name, true);
    socketPlayer.set(ws, { roomCode: room.code, playerId: player.id });
    playerSocket.set(player.id, ws);
    send(ws, "joined", {
      code: room.code,
      playerId: player.id,
      token: player.token,
      joinUrl: `/join/${room.code}`,
    });
    send(ws, "state", { public: room.toPublic(player.id), private: { playerId: player.id, token: player.token, notes: room.getPrivateNotes(player.id) } });
    broadcast(room);
    return;
  }

  if (type === "join_room") {
    const code = String(payload.code ?? "")
      .trim()
      .toUpperCase();
    const name = String(payload.name ?? "").trim().slice(0, 24);
    const room = rooms.get(code);
    if (!room) return send(ws, "error", { message: "Sala no encontrada" });
    if (room.players.size >= 20)
      return send(ws, "error", { message: "La sala está llena (máx. 20)" });
    if (!name) return send(ws, "error", { message: "Escribe tu nombre" });
    const player = room.addPlayer(name, false);
    socketPlayer.set(ws, { roomCode: code, playerId: player.id });
    playerSocket.set(player.id, ws);
    send(ws, "joined", {
      code: room.code,
      playerId: player.id,
      token: player.token,
      joinUrl: `/join/${room.code}`,
    });
    send(ws, "state", { public: room.toPublic(player.id), private: { playerId: player.id, token: player.token, notes: room.getPrivateNotes(player.id) } });
    broadcast(room);
    return;
  }

  if (type === "reconnect") {
    const code = String(payload.code ?? "")
      .trim()
      .toUpperCase();
    const token = String(payload.token ?? "");
    const room = rooms.get(code);
    if (!room) return send(ws, "error", { message: "Sala no encontrada" });
    const player = room.reconnect(token);
    if (!player) return send(ws, "error", { message: "Sesión no encontrada" });
    const previous = playerSocket.get(player.id);
    if (previous && previous !== ws) previous.close(4001, "Sesión reconectada");
    socketPlayer.set(ws, { roomCode: code, playerId: player.id });
    playerSocket.set(player.id, ws);
    send(ws, "joined", {
      code: room.code,
      playerId: player.id,
      token: player.token,
      joinUrl: `/join/${room.code}`,
    });
    send(ws, "state", {
      public: room.toPublic(player.id),
      private: {
        playerId: player.id,
        token: player.token,
        notes: room.getPrivateNotes(player.id),
      },
    });
    broadcast(room);
    return;
  }

  const meta = socketPlayer.get(ws);
  if (!meta) return send(ws, "error", { message: "No estás en una sala" });
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  const me = room.players.get(meta.playerId);
  if (!me) return;

  switch (type) {
    case "leave_room": {
      if (room.removePlayer(me.id)) {
        playerSocket.delete(me.id);
        socketPlayer.delete(ws);
        send(ws, "left_room", {});
        broadcast(room);
      }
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
      if (!me.isHost || room.phase !== "lobby") break;
      while (room.players.size < 4 && room.players.size < 20) room.addBot();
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
