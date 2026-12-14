import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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
    await page.waitForSelector("#btn-create:enabled");
    await page.fill("#name-input", name);
    await page.tap(code ? "#btn-join" : "#btn-create");
    await page.waitForSelector(".you-badge");
    assert.equal(await page.locator(".toast").count(), 0);
    return page;
  }

  const host = await enter("Ana");
  const code = await host.textContent(".room-code");
  const b = await enter("Beto", code);
  const c = await enter("Carla", code);
  const pages = [host, b, c];
  await host.waitForSelector("#btn-start:enabled");
  assert.equal(await c.locator("#set-ai").count(), 0);
  await host.tap("#notes-fab");
  await host.fill("#notes-area", "Solo para Ana");
  await host.tap("#notes-close");
  await host.fill("#custom-q", "¿Un color?");
  await host.tap("#btn-start");
  async function submit(...answers) {
    for (const [i, page] of pages.entries()) await page.fill("#answer-input", answers[i]);
    for (const page of pages) await page.tap("#btn-submit");
    await host.waitForSelector("#btn-confirm");
  }
  await submit("rojo", "rojo", "azul");
  await host.tap("#btn-confirm");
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
  await submit("palomitas", "palomitas", "palomitas");
  await host.tap("#btn-confirm");
  await host.waitForSelector(".result-card");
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
  await host.tap("#btn-bots");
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
  assert.deepEqual(errors, []);
  console.log("OK · Salida en resultados, recarga, pausa, administración, pestañas y salida sin conexión");
  console.log("OK · Tres rondas en Chromium, historial, IA simulada, descartar, unir, separar y puntuar");
} finally {
  await browser?.close();
  server.close();
}
