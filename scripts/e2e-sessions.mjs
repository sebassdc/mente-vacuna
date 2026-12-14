import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket from "ws";
import { startTestServer } from "./test-server.mjs";

const server = await startTestServer();
const clients = [];

async function open() {
  const ws = new WebSocket(server.url.replace("http:", "ws:"));
  clients.push(ws);
  const queue = [];
  ws.on("message", raw => queue.push(JSON.parse(raw)));
  const send = (type, payload = {}) => ws.send(JSON.stringify({ type, payload }));
  async function read(type, match = () => true) {
    const signal = AbortSignal.timeout(5000);
    for (;;) {
      const msg = queue.shift();
      if (!msg) {
        await once(ws, "message", { signal });
        continue;
      }
      if (msg.type === type && match(msg.payload)) return msg.payload;
      if (msg.type !== "state") assert.fail("Mensaje inesperado: " + msg.type);
    }
  }
  await once(ws, "open");
  return { ws, send, read, state: check => read("state", s => check(s.public)) };
}

async function enter(code, name) {
  const client = await open();
  client.send(code ? "join_room" : "create_room", { code, name });
  const joined = await client.read("joined");
  await client.read("state");
  return { ...client, ...joined };
}

try {
  for (const size of [3, 5, 20, 30]) {
    const host = await enter(null, "Ana");
    const { code } = host;
    const guests = await Promise.all(Array.from({ length: size - 1 }, (_, i) => enter(code, "Jugador " + i)));
    const full = await host.state(s => s.players.length === size);
    const spare = await open();
    if (size === 30) {
      spare.send("join_room", { code, name: "Extra" });
      assert.match((await spare.read("error")).message, /llena.*30/);
      const lastId = full.public.players.at(-1).id;
      const index = guests.findIndex(g => g.playerId === lastId);
      const last = guests[index];
      last.ws.terminate();
      await host.state(s => s.players.some(p => p.id === lastId && !p.connected));
      spare.send("join_room", { code, name: "Extra" });
      assert.match((await spare.read("error")).message, /llena.*30/);
      const back = await open();
      back.send("reconnect", { code, token: last.token });
      const joined = await back.read("joined");
      assert.equal(joined.playerId, lastId);
      guests[index] = { ...back, ...joined };
      await host.state(s => s.players.length === size && s.players.every(p => p.connected));
    }
    host.send("start_round", { customQuestion: "¿Un color?" });
    for (const client of [host, ...guests]) {
      await client.state(s => s.phase === "secret_answer");
      client.send("submit_answer", { text: "verde" });
    }
    await host.state(s => s.phase === "reveal_grouping");
    host.send("confirm_scores");
    const results = await Promise.all([host, ...guests].map(c => c.state(s => s.phase === "round_result")));
    for (const result of results) assert.equal(result.public.round.lastScoringSummary.majorityPlayerIds.length, size);
    for (const guest of guests) guest.send("leave_room");
    await Promise.all(guests.map(c => c.read("left_room")));
    const last = await host.state(s => s.players.length === 1);
    assert.equal(last.public.players[0].cowCount, 1);
    host.send("leave_room");
    await host.read("left_room");
    spare.send("join_room", { name: "Prueba", code });
    assert.match((await spare.read("error")).message, /no encontrada/);
    console.log("OK · Salidas simultáneas en resultados y eliminación de sala de", size);
  }

  const a = await enter(null, "Ana");
  const b = await enter(a.code, "Beto");
  const c = await enter(a.code, "Carla");
  a.send("update_notes", { notes: "solo Ana" });
  await a.read("notes_saved");
  a.send("start_round");
  await b.state(s => s.phase === "secret_answer");
  b.send("kick_player", { playerId: c.playerId });
  b.send("restart_game");
  b.send("close_room");
  b.send("update_notes", { notes: "solo Beto" });
  await b.read("notes_saved");
  const moved = await open();
  const closed = once(a.ws, "close");
  moved.send("reconnect", { code: a.code, token: a.token });
  assert.equal((await moved.read("joined")).playerId, a.playerId);
  assert.equal((await closed)[0], 4001);
  const restored = await moved.read("state");
  assert.equal(restored.public.phase, "secret_answer");
  assert.equal(restored.public.players.length, 3);
  assert.equal(restored.private.notes, "solo Ana");
  assert.equal(JSON.stringify(restored).includes("solo Beto"), false);
  moved.ws.terminate();
  const pause = await b.state(s => s.paused);
  assert.equal(pause.public.players.find(p => p.isHost).id, b.playerId);
  assert.equal(pause.public.round.phaseEndsAt, null);
  const back = await open();
  back.send("reconnect", { code: a.code, token: a.token });
  await back.read("joined");
  await back.state(s => !s.paused && s.phase === "secret_answer");
  b.send("kick_player", { playerId: a.playerId });
  assert.match((await back.read("left_room")).message, /retiró/);
  back.send("reconnect", { code: a.code, token: a.token });
  await back.read("left_room");
  await b.state(s => s.players.length === 2 && s.paused);
  b.send("add_bots");
  await b.state(s => !s.paused && s.players.length === 3);
  b.send("restart_game");
  const reset = await b.state(s => s.phase === "lobby");
  assert.equal(reset.private.notes, "solo Beto");
  assert.equal(reset.public.round, null);
  b.send("close_room");
  for (const client of [b, c]) assert.match((await client.read("left_room")).message, /cerró/);
  b.send("create_room", { name: "Otra" });
  const next = await b.read("joined");
  assert.equal((await b.read("state")).private.notes, "");
  b.send("add_bots");
  await b.state(s => s.players.length === 4);
  b.send("leave_room");
  await b.read("left_room");
  c.send("join_room", { code: next.code, name: "Carla" });
  assert.match((await c.read("error")).message, /no encontrada/);
  assert.equal(server.requests.length, 0);
  console.log("OK · Permisos, reconexión, pausa, bots, expulsión, reinicio y cierre");
} finally {
  for (const client of clients) client.terminate();
  server.close();
}
