import type { RoomPublicState } from "../shared/types";

export const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const soundKey = "mente-vacuna-sound";
let audio: AudioContext | undefined;
export let sound = false;
try { sound = localStorage.getItem(soundKey) === "on"; } catch { /* Sin almacenamiento */ }

export function unlockAudio() {
  if (!sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") void audio.resume();
}

export function toggleSound() {
  sound = !sound;
  try { localStorage.setItem(soundKey, sound ? "on" : "off"); } catch { /* Sin almacenamiento */ }
  unlockAudio();
  chime("lock");
}

const cues = { lock: [440, 660], turn: [330], score: [523, 659, 784], cow: [392, 330, 262, 196] };
export function chime(cue: keyof typeof cues) {
  const ctx = audio;
  if (!sound || !ctx || ctx.state !== "running") return;
  cues[cue].forEach((pitch, index) => {
    const at = ctx.currentTime + index * .075;
    const tone = ctx.createOscillator();
    const envelope = ctx.createGain();
    tone.type = "triangle";
    tone.frequency.value = pitch;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(.095, at + .008);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + .22);
    tone.connect(envelope).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + .23);
  });
}

// Los datos solo llegan al revelar. Las sugerencias tardías no reinician el reparto.
export class RoundMotion {
  private timers: number[] = [];
  private groups = "";
  private order: string[] = [];
  private flipped = 0;
  dealing = false;
  celebrate = false;
  previousOwner?: string;

  constructor(private redraw: () => void) {}

  reset() {
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
    this.order = [];
    this.groups = "";
    this.flipped = 0;
    this.dealing = this.celebrate = false;
    this.previousOwner = undefined;
  }

  skip() {
    if (!this.dealing) return;
    this.reset();
    this.redraw();
  }

  isHidden(id: string) {
    return this.dealing && this.order.indexOf(id) >= this.flipped;
  }

  update(before: RoomPublicState | null, room: RoomPublicState, playerId: string) {
    if (before?.phase === room.phase && before.questionsAsked === room.questionsAsked) {
      if (this.dealing && (room.paused || Object.keys(room.round!.mergeGroups).join() !== this.groups)) {
        this.reset();
      }
      if (room.phase === "secret_answer" && room.players.find(p => p.id === playerId)?.hasSubmitted &&
          !before.players.find(p => p.id === playerId)?.hasSubmitted) chime("lock");
      return;
    }
    this.reset();
    if (!before || before.code !== room.code || room.paused) return;
    if (room.phase === "reveal_grouping" && before.phase === "secret_answer" && !reduced.matches) {
      const groups = room.round!.mergeGroups;
      const ids = Object.keys(groups);
      const count = ids.length;
      if (!count) return;
      this.groups = ids.join();
      // Reserva una carta de la primera fila para que el último giro se vea incluso en el móvil.
      const lastId = ids.slice(0, 2).find(id => groups[id].length === 1) ?? ids[Math.min(1, count - 1)];
      this.order = [...ids.filter(id => id !== lastId), lastId];
      this.dealing = true;
      // Hasta cuatro tandas más la última carta, en menos de 2,6 segundos.
      const waves = Math.min(4, count - 1);
      for (let i = 1; i <= waves; i++) {
        this.timers.push(window.setTimeout(() => {
          this.flipped = Math.ceil(i * (count - 1) / waves);
          chime("turn");
          this.redraw();
        }, 350 + (i - 1) * 310));
      }
      const last = waves ? 1090 + (waves - 1) * 310 : 650;
      this.timers.push(window.setTimeout(() => {
        this.flipped = count;
        chime("lock");
        this.redraw();
      }, last));
      this.timers.push(window.setTimeout(() => this.skip(), last + 550));
    }
    if (room.phase === "round_result" || room.phase === "game_over") {
      const old = before.players.find(p => p.hasPinkCow);
      const recipient = room.round?.lastScoringSummary?.pinkCowRecipientId;
      if (old && old.id !== recipient) this.previousOwner = old.name;
      this.celebrate = !reduced.matches;
      chime(recipient ? "cow" : "score");
    }
  }
}

// Las cartas conservan su identidad al unir y separar. Anima solo las que cambiaron de lugar.
export function measureCards() {
  const previous = new Map<Element, DOMRect>();
  if (!reduced.matches) {
    document.querySelectorAll(".answer-card").forEach(card => previous.set(card, card.getBoundingClientRect()));
  }
  return () => {
    if (!previous.size) return;
    document.querySelectorAll(".answer-card").forEach(card => {
      const start = previous.get(card);
      if (!start) {
        card.animate([{ opacity: 0, transform: "scale(.92)" }, { opacity: 1, transform: "scale(1)" }], 200);
        return;
      }
      const end = card.getBoundingClientRect();
      const x = start.left - end.left;
      const y = start.top - end.top;
      if (x || y) card.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
        { duration: 230, easing: "ease-out" });
    });
  };
}

let timer: number | undefined;
let deadline: number | null = null;
export function syncClock(room: RoomPublicState | null) {
  const end = room?.round?.phaseEndsAt;
  if (end && end === deadline && timer !== undefined) return;
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
  deadline = end ?? null;
  if (!end || room.phase !== "secret_answer") return;
  const node = document.querySelector<HTMLElement>("#timer-wrap")!;
  const label = node.querySelector<HTMLElement>("#timer-label")!;
  const fill = node.querySelector<HTMLElement>("#timer-fill")!;
  const update = () => {
    const ms = Math.max(0, end - Date.now());
    const secs = Math.ceil(ms / 1000);
    const text = `${secs} s`;
    if (text !== label.textContent) {
      label.textContent = text;
      node.classList.toggle("urgent", secs <= 10);
      if (secs <= 5 && secs > 0 && !reduced.matches)
        label.animate([{transform:"scale(1.18)"}, {transform:"scale(1)"}], 280);
    }
    fill.style.transform = `scaleX(${Math.min(1, ms / (room.settings.roundTimeSeconds * 1000))})`;
  };
  update();
  timer = window.setInterval(update, 100);
}
