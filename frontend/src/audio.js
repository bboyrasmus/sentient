import * as Tone from "tone";

// --- Konstanten ----------------------------------------------------------
// Platzhalter, bis es echte Emotionen gibt.
export const DEFAULT_EMOTION = {
  chordNotes: ["C3", "G3", "E4", "B4"],
  saxScale: ["A4", "C5", "D5", "E5", "G5"],
  tempo: 200,
};

const VOLUME_KEY = "sentient:volume";
const DEFAULT_VOLUME = 85;

// --- Zustand -------------------------------------------------------------
let audioBuilt = false;
let audioStarted = false;
let audioStarting = false;

let masterVolume;
let musicGain;
let reverb;
let padPolySynth;
let saxSynth;
let melodyLoopTimer = null;

// --- Lautstärke ----------------------------------------------------------
/**
 * Quadratische Kurve: lineares Gain fühlt sich in der unteren Hälfte falsch an.
 * Rückgabe 0..1 – derselbe Faktor passt auch auf `HTMLMediaElement.volume`,
 * damit ein Regler Musik und Video gleich regelt.
 */
export function volumeToGain(value) {
  const v = Math.min(Math.max(value, 0), 100) / 100;
  return v * v;
}

/** Gespeicherte Lautstärke (0–100), sonst DEFAULT_VOLUME. */
export function getStoredVolume() {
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

/** Master-Lautstärke setzen (0–100) und merken. */
export function setVolume(value) {
  // rampTo statt value: kein Knacken beim Ziehen.
  if (masterVolume) masterVolume.gain.rampTo(volumeToGain(value), 0.08);
  persistVolume(value);
}

/**
 * Ambient-Musik stumm schalten bzw. wieder hörbar machen.
 * Eigenes Gate vor dem Master-Bus: der Volume-Regler bleibt unberührt, und
 * beim Wieder-Einschalten läuft die Musik weiter, statt neu anzusetzen.
 *
 * @param {boolean} muted
 * @param {number} ramp Übergangszeit in Sekunden – ein harter Cut knackt.
 */
export function setMusicMuted(muted, ramp = 0.6) {
  if (!musicGain) return;
  musicGain.gain.rampTo(muted ? 0 : 1, ramp);
}

// --- Graph ---------------------------------------------------------------
/**
 * Baut den Graphen bewusst schon beim Laden. Das ist erlaubt: nur die
 * *Ausgabe* des AudioContext bleibt gesperrt, die Knoten existieren bereits.
 * Der erste hörbare Ton kostet dadurch keine Aufbauzeit mehr.
 * Der Reverb-Konstruktor startet den IR-Render in Tone 15 selbst an.
 */
function buildGraph() {
  if (audioBuilt) return;
  audioBuilt = true;

  // Master-Bus: hier läuft alles zusammen, damit ein Regler wirklich alles regelt.
  masterVolume = new Tone.Gain(volumeToGain(getStoredVolume())).toDestination();

  // Musik-Bus: eigener Knoten vor dem Master, damit Stummschalten und
  // Lautstärke-Regler sich nicht gegenseitig überschreiben.
  musicGain = new Tone.Gain(1).connect(masterVolume);

  // Long space reverb for floaty ambience
  reverb = new Tone.Reverb({ decay: 10, wet: 0.75 }).connect(musicGain);

  // Space echo
  const delay = new Tone.PingPongDelay({
    delayTime: "4n",
    feedback: 0.45,
    wet: 0.4,
  }).connect(reverb);

  // Wide chorus
  const chorus = new Tone.Chorus({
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
  const saxFilter = new Tone.Filter({
    frequency: 1200,
    type: "lowpass",
    Q: 1.5,
  });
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

// --- Start ---------------------------------------------------------------
/**
 * Startet die Musik. Muss aus einem User-Gesture-Task kommen, sonst bleibt
 * Tone.start() (= AudioContext.resume()) pending. Mehrfachaufrufe sind okay.
 */
async function startAudio() {
  buildGraph();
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

/** Graph vorbereiten und Musik beim ersten Gesture (oder per Autoplay) starten. */
export function initAudio() {
  // 1) Graph + IR sofort vorbereiten (noch kein Ton).
  buildGraph();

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
}

// --- Emotion -> Klang ----------------------------------------------------
/**
 * Setzt den Klang auf eine Emotion. Erwartet die Form von DEFAULT_EMOTION
 * (`chordNotes`, `saxScale`, `tempo`) – der Vertrag zwischen API und Klang.
 */
export function triggerEmotionAudio(emotion) {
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
