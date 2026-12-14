import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { once } from "node:events";
import WebSocket from "ws";
import { chromium } from "playwright-core";
import { startTestServer } from "./test-server.mjs";

const server = await startTestServer(true);
const errors = [];
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  });
  async function enter(name, code) {
    const page = await browser.newPage({
      viewport: code ? { width: 1100, height: 850 } : { width: 375, height: 760 },
      hasTouch: true,
    });
    page.setDefaultTimeout(5000);
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => route.request().url().startsWith(server.url + "/")
      ? route.continue() : route.abort());
    await page.goto(server.url + (code ? "/join/" + code : "/"));
    await page.waitForSelector(code ? "#btn-join:enabled" : "#btn-create:enabled");
    if (!code) {
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 760 });
        assert.equal(await page.evaluate(() =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll(".wordmark span")].every(el =>
            el.offsetHeight < parseFloat(getComputedStyle(el).fontSize) * 1.2 &&
            el.scrollWidth <= el.clientWidth + 1)
        ), true, "Portada sin recortes a " + width);
      }
      await page.setViewportSize({ width: 375, height: 760 });
      await page.tap("#btn-rules");
      await page.tap("#close-rules");
      assert.equal(await page.getAttribute("#sound", "aria-pressed"), "false");
      await page.tap("#sound");
      assert.equal(await page.getAttribute("#sound", "aria-pressed"), "true");
    }
    await page.fill("#name-input", name);
    await page.tap(code ? "#btn-join" : "#btn-create");
    await page.waitForSelector(".you-badge");
    assert.equal(await page.locator(".toast").count(), 0);
    return page;
  }

  const host = await enter("Ana");
  const code = await host.textContent(".room-code");
  await host.fill("#custom-q", "¿Un color?");
  await host.evaluate(() => {
    window.question = document.querySelector("#custom-q");
    window.question.setSelectionRange(2, 4);
    window.board = document.querySelector(".board");
    window.header = document.querySelector(".game-bar");
  });
  const b = await enter("Beto", code);
  await host.waitForFunction(() => document.querySelectorAll(".player-chip").length === 2);
  assert.equal(await host.evaluate(() => document.activeElement === window.question &&
    window.question.selectionStart === 2 && window.question.selectionEnd === 4), true);
  await host.tap("#notes-fab");
  await host.fill("#notes-area", "Solo para Ana");
  await host.evaluate(() => {
    window.notes = document.querySelector("#notes-area");
    window.notes.setSelectionRange(1, 3);
  });
  const c = await enter("Carla", code);
  const pages = [host, b, c];
  await host.waitForSelector("#btn-start:enabled");
  assert.equal(await c.locator("#set-ai").count(), 0);
  assert.equal(await host.evaluate(() => document.activeElement === window.notes &&
    window.notes.selectionStart === 1 && window.notes.selectionEnd === 3 &&
    window.notes.value === "Solo para Ana"), true);
  await host.tap("#notes-close");
  await c.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await host.inputValue("#custom-q"), "¿Un color?");
  assert.equal(await host.evaluate(() =>
    document.querySelector("#btn-leave").offsetHeight < 52 &&
    document.querySelector("#notes-fab").offsetHeight < 52), true);
  await host.tap("#btn-start");
  async function submit(...answers) {
    for (const [i, page] of pages.entries()) await page.fill("#answer-input", answers[i]);
    for (const page of pages) await page.tap("#btn-submit");
    await host.waitForSelector("#btn-confirm");
  }
  await host.fill("#answer-input", "rojo");
  await host.evaluate(async () => {
    await Promise.all(document.querySelector(".question").getAnimations().map(a => a.finished));
    window.draft = document.querySelector("#answer-input");
    window.clock = document.querySelector("#timer-wrap");
    window.draft.setSelectionRange(1, 2);
    window.draftY = window.draft.getBoundingClientRect().top;
  });
  await b.fill("#answer-input", "rojo");
  await b.tap("#btn-submit");
  await host.waitForSelector(".question .count:has-text('1/3')");
  assert.equal(await host.evaluate(() =>
    window.board === document.querySelector(".board") &&
    window.header === document.querySelector(".game-bar") &&
    window.clock === document.querySelector("#timer-wrap") &&
    window.draft === document.activeElement && window.draft.value === "rojo" &&
    window.draft.selectionStart === 1 && window.draft.selectionEnd === 2 &&
    Math.abs(window.draftY - window.draft.getBoundingClientRect().top) < 1
  ), true);
  await host.tap("#btn-submit");
  await host.waitForSelector(".locked");
  assert.equal(await host.locator(".answer-card").count(), 0);
  await c.fill("#answer-input", "azul");
  await c.tap("#btn-submit");
  await host.waitForSelector("#skip-reveal");
  await c.waitForSelector(".review-controls");
  assert.equal(await c.locator("#skip-reveal").count(), 0);
  assert.equal(await host.locator("#btn-confirm").count(), 0);
  await host.waitForSelector(".answer-card:not(.face-down)");
  assert.equal(await host.locator(".face-down").count(), 1);
  await host.tap("#skip-reveal");
  await host.waitForSelector("#btn-confirm");
  await b.reload();
  await b.waitForSelector(".review-controls");
  assert.equal(await b.locator("#skip-reveal").count(), 0);
  await host.tap("#btn-confirm");
  await host.waitForSelector(".celebrate .pink-moment");
  assert.equal(await host.textContent(".pink-moment strong"), "Carla");
  assert.equal(await host.locator(".pink-moment .pig-head .loose-horn").count(), 1);
  assert.equal(await host.locator(".player-chip.pink .snout").count(), 1);
  assert.equal(await c.locator(".pink-moment").evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await host.tap("#btn-next");
  await host.fill("#custom-q", "UN COLOR!");
  await host.tap("#btn-start");
  await host.waitForSelector(".question-error");
  await host.fill("#custom-q", "");
  await host.tap("#set-ai");
  await c.getByText(/OpenRouter recibe/).waitFor();
  await host.tap("#btn-start");
  await host.getByText("¿Qué fruta pondrías en una ensalada?").waitFor();
  assert.deepEqual(server.requests, [{ recientes: ["¿Un color?"] }]);
  await submit("fresa", "frutilla", "fresaa");
  await host.getByText("Posibles sinónimos · IA").waitFor();
  assert.deepEqual(server.requests[1], {
    pregunta: "¿Qué fruta pondrías en una ensalada?", respuestas: ["fresa", "frutilla", "fresaa"],
  });
  assert.equal(server.requests.length, 2);
  assert.equal(await c.locator(".suggest-merge").count(), 0);
  assert.equal(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await host.locator(".pair").filter({ hasText: "error de escritura" }).locator(".dismiss").tap();
  await host.waitForFunction(() => document.querySelectorAll(".pair").length === 1);
  await host.tap(".suggest-merge");
  await host.getByRole("button", { name: "Separar a Beto" }).tap();
  await host.waitForFunction(() => document.querySelectorAll(".group-toggle").length === 3);
  await host.getByRole("button", { name: /^fresa\s*1/ }).tap();
  await host.getByRole("button", { name: /^frutilla/ }).tap();
  await host.tap("#btn-merge");
  await host.waitForSelector(".split");
  await host.tap("#btn-confirm");
  await host.waitForSelector(".result-card");
  assert.match(await host.textContent(".result-card"), /2 jugador/);
  await host.tap("#btn-next");
  await host.tap("#btn-start");
  await host.getByText("¿Qué llevarías al cine?").waitFor();
  assert.equal(server.requests.length, 2);
  await submit("agua", "palomitas", "palomitas");
  await host.tap("#btn-confirm");
  await host.waitForSelector(".pink-moment");
  assert.match(await host.textContent(".pink-moment"), /De Carla para\s*Ana/);
  await b.reload();
  await b.waitForSelector(".pink-moment");
  assert.equal(await b.locator(".result-card.celebrate").count(), 0);
  await c.tap("#btn-leave");
  await c.getByRole("button", { name: "Cancelar" }).tap();
  await c.waitForSelector(".result-card");
  await c.tap("#btn-leave");
  await c.tap("#confirm-action");
  await c.waitForSelector("#btn-create:enabled");
  await c.reload();
  await c.waitForSelector("#btn-create:enabled");
  assert.equal(new URL(c.url()).pathname, "/");
  await host.waitForFunction(() => document.querySelectorAll(".player-chip").length === 2);
  await host.tap("#btn-next");
  await host.tap("#btn-bots");
  await host.tap("#set-ai");
  await host.tap("#btn-start");
  await b.waitForSelector("#answer-input");
  await b.tap("#btn-leave");
  await b.tap("#confirm-action");
  await b.waitForSelector("#btn-create:enabled");
  await host.waitForFunction(() => document.querySelectorAll(".player-chip").length === 3);
  await host.tap(".manage summary");
  await host.locator(".kick").first().tap();
  await host.tap("#confirm-action");
  await host.getByText("Partida en pausa").waitFor();
  await host.waitForSelector(".stage [inert] #answer-input");
  await host.tap("#btn-bots");
  await host.waitForSelector(".stage [inert]", { state: "detached" });
  await host.fill("#answer-input", "perro");
  await host.tap("#btn-submit");
  await host.waitForSelector("#btn-confirm");
  await host.tap("#restart-game");
  await host.tap("#confirm-action");
  await host.getByText("Sala de espera").waitFor();
  await host.reload();
  await host.waitForSelector(".you-badge");
  await host.tap("#notes-fab");
  assert.equal(await host.inputValue("#notes-area"), "Solo para Ana");
  await host.tap("#notes-close");
  // Abrir con window.open duplica sessionStorage. Solo la nueva pestaña debe controlar la partida.
  const popup = host.waitForEvent("popup");
  await host.evaluate(() => { window.open("/", "_blank"); });
  const duplicate = await popup;
  duplicate.setDefaultTimeout(5000);
  await duplicate.waitForSelector(".you-badge");
  await host.waitForSelector("#btn-create:enabled");
  assert.equal(await duplicate.textContent(".room-code"), code);
  assert.equal(await host.evaluate(() => sessionStorage.getItem("mente-vacuna-session")), null);
  await duplicate.tap(".manage summary");
  await duplicate.tap("#close-room");
  await duplicate.tap("#confirm-action");
  await duplicate.waitForSelector("#btn-create:enabled");
  await duplicate.close();

  // Pérdida de red y salida local antes del primer reintento de conexión.
  const offline = await browser.newPage({ viewport: { width: 360, height: 740 } });
  offline.setDefaultTimeout(5000);
  await offline.route("**/*", route => route.request().url().startsWith(server.url + "/")
    ? route.continue() : route.abort());
  await offline.addInitScript(() => {
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(...args) {
        super(...args);
        window.disconnectTest = () => this.close();
      }
    };
  });
  await offline.goto(server.url);
  await offline.waitForSelector("#btn-create:enabled");
  await offline.fill("#name-input", "Luz");
  await offline.click("#btn-create");
  await offline.waitForSelector(".you-badge");
  await offline.context().setOffline(true);
  await offline.evaluate(() => window.disconnectTest());
  await offline.click("#force-leave");
  await offline.click("#confirm-action");
  await offline.waitForSelector("#name-input");
  await offline.context().setOffline(false);
  await offline.reload();
  await offline.waitForSelector("#btn-create:enabled");
  await offline.close();

  // Un anfitrión en pantalla pequeña y 29 conexiones reales con respuestas diferentes.
  const guests = [];
  try {
    await host.setViewportSize({ width: 320, height: 670 });
    await host.fill("#name-input", "Anfitrión");
    await host.tap("#btn-create");
    await host.waitForSelector(".you-badge");
    const fullCode = await host.textContent(".room-code");
    for (let i = 1; i < 30; i++) {
      const socket = new WebSocket(server.url.replace("http:", "ws:"));
      guests.push(socket);
      await once(socket, "open");
      socket.send(JSON.stringify({ type: "join_room", payload: { code: fullCode, name: "Jugador " + i } }));
    }
    await host.waitForFunction(() => document.querySelectorAll(".player-chip").length === 30);
    await host.waitForSelector(".board .count:has-text('30/30')");
    await host.tap("#btn-start");
    await host.waitForSelector("#answer-input");
    guests.forEach((socket, i) => socket.send(JSON.stringify({
      type: "submit_answer", payload: { text: "Opción " + i },
    })));
    await host.waitForSelector(".question .count:has-text('29/30')");
    await host.fill("#answer-input", "W".repeat(120));
    await host.tap("#btn-submit");
    await host.waitForSelector("#skip-reveal");
    assert.equal(await host.locator(".answer-card").count(), 30);
    await host.waitForFunction(() => document.querySelectorAll(".face-down").length === 1);
    assert.equal(await host.evaluate(() => {
      const final = document.querySelector(".face-down");
      return final === document.querySelector(".answer-card") || final === document.querySelectorAll(".answer-card")[1];
    }), true);
    await host.waitForSelector("#btn-confirm");
    assert.equal(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await host.tap("#btn-confirm");
    await host.waitForSelector(".result-card");
    await host.tap(".manage summary");
    await host.tap("#close-room");
    await host.tap("#confirm-action");
    await host.waitForSelector("#btn-create:enabled");
  } finally {
    for (const socket of guests) socket.terminate();
  }
  assert.deepEqual(errors, []);
  console.log("OK · Ronda con 30 personas y 30 cartas en un celular de 320 px");
  console.log("OK · Foco, borradores, notas, temporizador, sonido, revelación, movimiento reducido y Vaca Rosa");
  console.log("OK · Salida en resultados, recarga, pausa, administración, pestañas y salida sin conexión");
  console.log("OK · Tres rondas en Chromium, historial, IA simulada, descartar, unir, separar y puntuar");
} finally {
  await browser?.close();
  server.close();
}
