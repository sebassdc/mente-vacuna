import { once } from "node:events";
import assert from "node:assert/strict";

// Use the production build and real WebSockets, with no external model calls.
export async function startTestServer(withAI = false) {
  process.env.NODE_ENV = "production";
  process.env.PORT = "0";
  process.env.HOST = "127.0.0.1";
  process.env.OPENROUTER_API_KEY = withAI ? "solo-pruebas" : "";
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (typeof url === "string" && url.startsWith("http://127.0.0.1:")) return originalFetch(url, init);
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    const body = JSON.parse(init.body);
    const data = JSON.parse(body.messages[1].content);
    requests.push(data);
    const result = data.recientes
      ? { preguntas: ["¿Un color?", "¿Qué fruta pondrías en una ensalada?", "¿Qué llevarías al cine?"] }
      : { pares: [[0, 1], [1, 0], [1, 8]] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  };
  const { server } = await import("../dist/server/index.js");
  if (!server.listening) await once(server, "listening");
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close() {
      globalThis.fetch = originalFetch;
      server.close();
    },
  };
}
