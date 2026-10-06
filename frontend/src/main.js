import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import * as Tone from "tone";

// page elements
const page = document.querySelector("#page");
const source = document.querySelector("#vhs-source");
const output = document.querySelector("#vhs-output");
const form = document.getElementsByClassName("main")[0];
const volumeSlider = document.querySelector("#volume-slider");
const volumeValue = document.querySelector("#volume-value");

// --- Audio ---------------------------------------------------------------
const VOLUME_KEY = "sentient:volume";
const DEFAULT_VOLUME = 85;

let audioStarted = false;
let audioStarting = false;
let audioBuilt = false;
let masterVolume;
let padPolySynth, saxSynth, saxFilter, reverb, delay, chorus;
let melodyLoopTimer = null;

// Platzhalter, bis es echte Emotionen gibt.
const DEFAULT_EMOTION = {
  chordNotes: ["C3", "G3", "E4", "B4"],
  saxScale: ["A4", "C5", "D5", "E5", "G5"],
  tempo: 200,
};

/**
 * Baut den Graphen bewusst schon beim Laden. Das ist erlaubt: nur die
 * *Ausgabe* des AudioContext bleibt gesperrt, die Knoten existieren bereits.
 * Der erste hörbare Ton kostet dadurch keine Aufbauzeit mehr.
 * Der Reverb-Konstruktor startet den IR-Render in Tone 15 selbst an.
 */
function prepareAudio() {
  if (audioBuilt) return;
  audioBuilt = true;

  // Master-Bus: hier läuft alles zusammen, damit ein Regler wirklich alles regelt.
  masterVolume = new Tone.Gain(
    volumeToGain(readStoredVolume()),
  ).toDestination();

  // Long space reverb for floaty ambience
  reverb = new Tone.Reverb({ decay: 10, wet: 0.75 }).connect(masterVolume);

  // Space echo
  delay = new Tone.PingPongDelay({
    delayTime: "4n",
    feedback: 0.45,
    wet: 0.4,
  }).connect(reverb);

  // Wide chorus
  chorus = new Tone.Chorus({
    frequency: 1.5,
    delayTime: 3.5,
    depth: 0.7,
    wet: 0.5,
  }).connect(delay);
  chorus.start();

  // Ambient Pad
  padPolySynth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "fatsine", count: 3, spread: 25 },
    envelope: { attack: 4, decay: 5, sustain: 0.85, release: 6 },
  }).connect(chorus);
  padPolySynth.volume.value = -16;

  // Expressive Saxophone Lead Synth
  saxFilter = new Tone.Filter({ frequency: 1200, type: "lowpass", Q: 1.5 });
  const vibrato = new Tone.Vibrato({ frequency: 4.8, depth: 0.25 });

  saxSynth = new Tone.MonoSynth({
    oscillator: { type: "sawtooth" },
    envelope: { attack: 0.3, decay: 1.2, sustain: 0.7, release: 2.2 },
    filterEnvelope: {
      attack: 0.35,
      decay: 1.0,
      sustain: 0.6,
      release: 2.0,
      baseFrequency: 220,
      octaves: 3.5,
    },
  }).chain(vibrato, saxFilter, delay);

  saxSynth.volume.value = -10;
}

/**
 * Startet die Musik. Muss aus einem User-Gesture-Task kommen, sonst bleibt
 * Tone.start() (= AudioContext.resume()) pending. Mehrfachaufrufe sind okay.
 */
async function startAudio() {
  prepareAudio();
  if (audioStarted) return;

  if (audioStarting) {
    // Ein früherer Aufruf (aus dem Laden heraus) wartet noch auf die Freigabe.
    // Dieses resume() aus dem Activation-Task ist der Auslöser, der ihn löst.
    Tone.start().catch(() => {});
    return;
  }

  audioStarting = true;
  try {
    // Parallel: Freigabe des Contexts und der Reverb-IR.
    await Promise.all([Tone.start(), reverb.ready]);
    if (audioStarted) return;
    audioStarted = true;
    Tone.Transport.start();
    triggerEmotionAudio(DEFAULT_EMOTION);
  } finally {
    audioStarting = false;
  }
}

// 1) Graph + IR sofort beim Laden vorbereiten (noch kein Ton).
prepareAudio();

// 2) Der erste beliebige Gesture startet die Musik – im Activation-Task.
for (const type of ["pointerdown", "keydown", "touchstart"]) {
  window.addEventListener(type, () => startAudio(), {
    once: true,
    capture: true,
  });
}

// 3) Schon vorher versuchen: erlaubt der Browser Autoplay für diese Origin
//    (frühere Interaktion, installierte PWA, gesetztes Flag), läuft die Musik
//    ganz ohne Klick. Sonst bleibt dieser Aufruf pending und Schritt 2 übernimmt.
if (navigator.getAutoplayPolicy?.("audiocontext") !== "disallowed") {
  startAudio();
}

// --- Lautstärke ----------------------------------------------------------
/** Quadratische Kurve: lineares Gain fühlt sich in der unteren Hälfte falsch an. */
function volumeToGain(value) {
  const v = Math.min(Math.max(value, 0), 100) / 100;
  return v * v;
}

function readStoredVolume() {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    if (raw !== null) {
      const stored = Number(raw);
      if (Number.isFinite(stored)) return Math.min(Math.max(stored, 0), 100);
    }
  } catch {
    // Storage kann blockiert sein (Private Mode, Cookies aus) -> Default.
  }
  return DEFAULT_VOLUME;
}

function persistVolume(value) {
  try {
    localStorage.setItem(VOLUME_KEY, String(value));
  } catch {
    // Ohne Storage läuft der Regler eben nur für diese Sitzung.
  }
}

function applyVolume(value) {
  if (volumeValue) volumeValue.textContent = String(Math.round(value));
  // rampTo statt value: kein Knacken beim Ziehen.
  if (masterVolume) masterVolume.gain.rampTo(volumeToGain(value), 0.08);
}

if (volumeSlider) {
  const initial = readStoredVolume();
  volumeSlider.value = String(initial);
  applyVolume(initial);

  volumeSlider.addEventListener("input", () => {
    const value = Number(volumeSlider.value);
    applyVolume(value);
    persistVolume(value);
  });

  // Zusätzlich beim Loslassen/Tastatur-Ende sichern.
  volumeSlider.addEventListener("change", () =>
    persistVolume(Number(volumeSlider.value)),
  );
}

function triggerEmotionAudio(emotion) {
  if (!audioStarted || !emotion) return;

  padPolySynth.releaseAll();
  padPolySynth.triggerAttack(emotion.chordNotes);

  if (melodyLoopTimer) clearTimeout(melodyLoopTimer);
  scheduleSaxMelody(emotion);
}

function scheduleSaxMelody(emotion) {
  const playNextNote = () => {
    if (!audioStarted) return;

    const scale = emotion.saxScale ?? DEFAULT_EMOTION.saxScale;
    const randomNote = scale[Math.floor(Math.random() * scale.length)];
    const duration = Math.random() > 0.5 ? "1n" : "2n";

    if (Math.random() > 0.15) {
      saxSynth.triggerAttackRelease(randomNote, duration);
    }

    // Der Slider existiert im Markup (noch) nicht – nicht daran sterben.
    const slider = document.getElementById("melodySpeedSlider");
    const speedFactor = parseFloat(slider?.value) || 1;
    const nextInterval =
      (emotion.tempo ?? DEFAULT_EMOTION.tempo) / (speedFactor * 0.45) +
      (Math.random() * 1200 - 600);

    melodyLoopTimer = setTimeout(playNextNote, Math.max(800, nextInterval));
  };

  playNextNote();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  console.log(e);
  form.classList.add("dissolving");
});

if (supportsHtmlInCanvas()) {
  // Inhalt erst jetzt in den Canvas hängen – vorher wäre er Fallback-Content
  // und würde von keinem Canvas-fähigen Browser gerendert.
  source.appendChild(page);
  page.setAttribute("drawable", ""); // prepareHtmlInCanvas setzt das ohnehin

  const vhs = createVHS(
    { source, content: page, output },
    {
      speed: 0.05,
      wave: 1,
      jitter: 0.25,
      crease: 0.1,
      switching: 0.15,
      bloom: 0.4,
      aberration: 2,
      acBeat: 1,
      grain: 0.05,
      scanlines: 0.35,
      vignette: 0.25,
      barrel: 0,
      saturation: 1,
      exposure: 1,
    },
  );

  if (!vhs) {
    // WebGL fehlgeschlagen: Inhalt zurück in den Body
    document.body.insertBefore(page, document.body.firstChild);
    output.remove();
  }
} else {
  // Kein HTML-in-Canvas: normales Rendering
  output.remove();
}
