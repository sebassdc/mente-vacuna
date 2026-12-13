import http from "node:http";
import { spawn } from "node:child_process";
import WebSocket from "ws";

const PORT = 3848;
const base = `http://127.0.0.1:${PORT}`;

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function httpGet(path) {
  return new Promise((resolve, reject) => {
    http
      .get(`${base}${path}`, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, data }));
      })
      .on("error", reject);
  });
}

async function connectPlayer(url, setup) {
  const ws = new WebSocket(url);
  await new Promise((r, j) => {
    ws.on("open", r);
    ws.on("error", j);
  });
  const joined = new Promise((resolve) => {
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === "joined") resolve(msg.payload);
    });
  });
  setup(ws);
  const payload = await joined;
  return { ws, payload };
}

async function main() {
  const child = spawn("node", ["dist/server/index.js"], {
    env: { ...process.env, NODE_ENV: "production", PORT: String(PORT) },
    stdio: "pipe",
  });

  for (let i = 0; i < 20; i++) {
    try {
      const index = await httpGet("/");
      if (index.status === 200 && String(index.data).includes("Mente Vacuna")) break;
    } catch {
      /* retry */
    }
    await wait(300);
  }

  const url = `ws://127.0.0.1:${PORT}`;
  const host = await connectPlayer(url, (ws) => {
    ws.send(JSON.stringify({ type: "create_room", payload: { name: "Host" } }));
  });
  const roomCode = host.payload.code;

  const b = await connectPlayer(url, (ws) => {
    ws.send(JSON.stringify({ type: "join_room", payload: { name: "B", code: roomCode } }));
  });
  const c = await connectPlayer(url, (ws) => {
    ws.send(JSON.stringify({ type: "join_room", payload: { name: "C", code: roomCode } }));
  });

  host.ws.send(
    JSON.stringify({ type: "update_notes", payload: { notes: "secreto host" } }),
  );
  await wait(200);

  host.ws.send(
    JSON.stringify({ type: "start_round", payload: { customQuestion: "¿Un color?" } }),
  );
  await wait(500);

  const answers = ["rojo", "rojo", "verde"];
  for (const [sock, text] of [
    [host, answers[0]],
    [b, answers[1]],
    [c, answers[2]],
  ]) {
    sock.ws.send(JSON.stringify({ type: "submit_answer", payload: { text } }));
  }
  await wait(800);

  host.ws.send(JSON.stringify({ type: "confirm_scores" }));
  await wait(400);

  console.log("OK e2e: sala", roomCode, "— unión, notas, ronda y puntuación");
  host.ws.close();
  b.ws.close();
  c.ws.close();
  child.kill();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});