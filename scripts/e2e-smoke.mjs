import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket from "ws";
import { startTestServer } from "./test-server.mjs";

const server = await startTestServer();
const clients = [];

async function connect(name, code) {
  const ws = new WebSocket(server.url.replace("http:", "ws:"));
  clients.push(ws);
  const messages = [];
  const send = (type, payload) => ws.send(JSON.stringify({ type, payload }));
  ws.on("message", raw => messages.push(JSON.parse(raw)));
  async function until(test) {
    const signal = AbortSignal.timeout(5000);
    while (!messages.some(test)) await once(ws, "message", { signal });
    return messages.find(test).payload;
  }
  const phase = value => until(m => m.type === "state" && m.payload.public.phase === value);
  await once(ws, "open", { signal: AbortSignal.timeout(5000) });
  send(code ? "join_room" : "create_room", { name, code });
  const joined = await until(m => m.type === "joined");
  await phase("lobby");
  return { messages, joined, send, phase, until };
}

try {
  const index = await fetch(server.url);
  assert.match(await index.text(), /Mente Vacuna/);
  const host = await connect("Ana");
  const b = await connect("Beto", host.joined.code);
  const c = await connect("Carla", host.joined.code);
  host.send("update_notes", { notes: "privado" });
  await host.until(m => m.type === "notes_saved");
  host.send("update_settings", { settings: { aiEnabled: true } });
  host.send("start_round", { customQuestion: "¿Una comida?" });
  const secret = await host.phase("secret_answer");
  assert.equal(secret.public.settings.aiEnabled, false);
  await Promise.all([b.phase("secret_answer"), c.phase("secret_answer")]);
  host.send("submit_answer", { text: "piza" });
  b.send("submit_answer", { text: "pizza" });
  c.send("submit_answer", { text: "pan" });
  const { public: reveal } = await host.phase("reveal_grouping");
  const [targetGroupId, source] = reveal.round.suggestedMerges[0].groupIds;
  const merge = { targetGroupId, sourceGroupIds: [source] };
  b.send("merge_groups", merge);
  b.send("update_notes", { notes: "fin" });
  await b.until(m => m.type === "notes_saved");
  assert.equal(Object.keys(b.messages.filter(m => m.type === "state").at(-1).payload.public.round.mergeGroups).length, 3);
  host.send("merge_groups", merge);
  host.send("confirm_scores");
  for (const client of [host, b, c]) {
    const result = await client.phase("round_result");
    assert.deepEqual(result.public.players.map(p => p.cowCount), [1, 1, 0]);
    assert.equal(result.public.round.lastScoringSummary.pinkCowRecipientId, c.joined.playerId);
    assert.equal(JSON.stringify(result.public).includes("privado"), false);
    if (client !== host) assert.equal(JSON.stringify(client.messages).includes("privado"), false);
  }
  assert.equal(server.requests.length, 0);
  console.log("OK · Tres jugadores sin IA, privacidad, permisos, coincidencias y puntajes");
} finally {
  for (const client of clients) client.terminate();
  server.close();
}
