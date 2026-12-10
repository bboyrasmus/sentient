import * as Tone from "tone";

// --- Konstanten ----------------------------------------------------------
/** Haltedauer eines Pad-Akkords in Sekunden, bevor der nächste beginnt. */
const CHORD_DURATION = 12;

// Neutrales Basis-Preset; gilt auch für unbekannte Emotionen.
export const DEFAULT_EMOTION = {
  chords: [
    ["C3", "G3", "E4", "B4"], // Cmaj7
    ["A3", "E4", "G4", "C5"], // Am7
    ["F3", "C4", "A4", "E5"], // Fmaj7
  ],
};

/**
 * Hintergrundmusik je dominanter Emotion. Gleiche Form wie DEFAULT_EMOTION:
 * `chords` enthält drei Pad-Akkorde, die nacheinander im Loop laufen.
 * Neue Emotionen einfach hier ergänzen – der Rest des Audio-Graphen bleibt
 * unverändert.
 */
export const EMOTION_MUSIC = {
  neutral: DEFAULT_EMOTION,
  freude: {
    chords: [
      ["D3", "A3", "F#4", "C#5"], // Dmaj7
      ["G3", "D4", "B4", "F#5"], // Gmaj7
      ["A3", "E4", "G4", "C#5"], // A7
    ],
  },
  trauer: {
    chords: [
      ["D3", "A3", "F4", "C5"], // Dm7
      ["Bb2", "F3", "D4", "A4"], // Bbmaj7
      ["G2", "D3", "F3", "Bb3"], // Gm7
    ],
  },
  angst: {
    chords: [
      ["D3", "Ab3", "A3", "Eb4"], // Dissonanter Cluster
      ["Eb3", "A3", "Bb3", "E4"], // Cluster, einen Halbton höher
      ["C#3", "G3", "Ab3", "D4"], // Cluster, einen Halbton tiefer
    ],
  },
  liebe: {
    chords: [
      ["F3", "C4", "A4", "E5"], // Fmaj7
      ["D3", "A3", "F4", "C5"], // Dm7
      ["Bb2", "F3", "D4", "A4"], // Bbmaj7
    ],
  },
  zorn: {
    chords: [
      ["C2", "Gb2", "C3", "Gb3"], // Tritonus-Schichtung
      ["Db2", "G2", "Db3", "G3"], // Tritonus, einen Halbton höher
      ["C2", "Gb2", "B2", "F3"], // Tritonus-Variante
    ],
  },
  ekel: {
    chords: [
      ["C3", "Db3", "Gb3", "B3"], // Cluster
      ["C#3", "D3", "G3", "C4"], // Cluster, einen Halbton höher
      ["C3", "Db3", "F3", "Bb3"], // Cluster-Variante
    ],
  },
};

const VOLUME_KEY = "sentient:volume";
const DEFAULT_VOLUME = 85;
/** Pegel des leisen Grundrauschens nach dem Video (linear, vor dem Master). */
const NOISE_LEVEL = 0.04;

// --- Zustand -------------------------------------------------------------
let audioBuilt = false;
let audioStarted = false;
let audioStarting = false;

let masterVolume;
let musicGain;
let noiseGain;
let reverb;
let padPolySynth;
/** Timer für den Akkordwechsel innerhalb einer Emotion. */
let chordTimer = null;
/** Musik-Wunsch, falls die Emotion vor der Audio-Freigabe kommt. */
let pendingEmotion = null;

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

/**
 * Leises Grundrauschen einblenden – liegt ab dem Startscreen unter Video und
 * Eingabe, bis es beim Absenden der Emotionsmusik weicht.
 *
 * @param {number} fade Einblendzeit in Sekunden
 */
export function startAmbientNoise(fade = 1.8) {
  if (!noiseGain) return;
  noiseGain.gain.rampTo(NOISE_LEVEL, fade);
}

/** Grundrauschen wieder ausblenden. */
export function stopAmbientNoise(fade = 1.8) {
  if (!noiseGain) return;
  noiseGain.gain.rampTo(0, fade);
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

  // Leises Grundrauschen: startet stumm (gain 0) und wird nach dem Video
  // eingeblendet. Es läuft nur durch den Reverb in den Musik-Bus und wird
  // dadurch zusammen mit der Musik stummgeschaltet.
  noiseGain = new Tone.Gain(0);
  const noiseFilter = new Tone.Filter({
    type: "bandpass",
    frequency: 1000,
    Q: 0.5,
  }).connect(noiseGain);
  new Tone.Noise("pink").connect(noiseFilter).start();

  // Long space reverb for floaty ambience. Die Impulsantwort kostet auf
  // schwächeren Rechnern Echtzeit-CPU: 10 s haben den Audio-Thread komplett
  // ausgelastet (Aussetzer). 4 s klingen noch lang, lassen aber Luft.
  reverb = new Tone.Reverb({ decay: 4, wet: 0.75 }).connect(musicGain);

  // Das Rauschen bekommt nur den Raum, nicht Chorus und Delay.
  noiseGain.connect(reverb);

  // Space echo
  const delay = new Tone.PingPongDelay({
    delayTime: "4n",
    feedback: 0.45,
    wet: 0.4,
  }).connect(reverb);

  // Wide chorus
  const chorus = new Tone.Chorus({
    frequency: 2.5,
    delayTime: 3.5,
    depth: 0.7,
    wet: 0.5,
  }).connect(delay);
  chorus.start();

  // Ambient Pad
  // Zwei statt drei Saiten pro Note und ein kürzeres Release: Die Akkorde
  // überlappen sich dadurch weniger, was ebenfalls Audio-CPU spart.
  padPolySynth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "fatsine", count: 2, spread: 25 },
    envelope: { attack: 4, decay: 5, sustain: 0.85, release: 3 },
  }).connect(chorus);
  padPolySynth.volume.value = -16;
}

// --- Start ---------------------------------------------------------------
/**
 * Gibt den AudioContext frei, startet aber noch keine Musik – die kommt erst
 * mit playEmotionMusic() nach der Klassifizierung. Muss aus einem
 * User-Gesture-Task kommen, sonst bleibt Tone.start() (= AudioContext.resume())
 * pending. Mehrfachaufrufe sind okay.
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
    // Kein Default-Sound beim Freigeben: Stille bis playEmotionMusic().
    // Nur ein Wunsch, der vor der Freigabe kam, wird nachgeholt.
    if (pendingEmotion) triggerEmotionAudio(pendingEmotion);
  } finally {
    audioStarting = false;
  }
}

/** Graph vorbereiten und den AudioContext beim ersten Gesture freigeben. */
export function initAudio({ ambientNoise = true } = {}) {
  // 1) Graph + IR sofort vorbereiten (noch kein Ton).
  buildGraph();

  // Das leise Rauschen liegt ab dem Startscreen unter allem. Ist der
  // AudioContext noch gesperrt, wird es mit der ersten Interaktion hörbar.
  if (ambientNoise) startAmbientNoise();

  // 2) Der erste beliebige Gesture gibt den AudioContext frei – im
  //    Activation-Task. Musik startet erst später über playEmotionMusic().
  for (const type of ["pointerdown", "keydown", "touchstart"]) {
    window.addEventListener(type, () => startAudio(), {
      once: true,
      capture: true,
    });
  }

  // 3) Schon vorher versuchen: erlaubt der Browser Autoplay für diese Origin
  //    (frühere Interaktion, installierte PWA, gesetztes Flag), ist der
  //    Context ohne Klick bereit. Sonst bleibt dieser Aufruf pending und
  //    Schritt 2 übernimmt.
  if (navigator.getAutoplayPolicy?.("audiocontext") !== "disallowed") {
    startAudio();
  }
}

// --- Emotion -> Klang ----------------------------------------------------
/**
 * Fadet die Hintergrundmusik ein und stellt sie auf eine dominante Emotion um.
 * Unbekannte oder fehlende Emotionen laufen als "neutral".
 *
 * @param {string} emotion dominanter Wert aus /api/classify
 * @param {number} fade Einblendzeit in Sekunden
 */
export function playEmotionMusic(emotion, fade = 1.8) {
  const key = typeof emotion === "string" ? emotion.trim().toLowerCase() : "";
  // Vor dem Akkordwechsel einblenden: der neue Klang schwillt aus der Stille an.
  setMusicMuted(false, fade);
  triggerEmotionAudio(EMOTION_MUSIC[key] ?? EMOTION_MUSIC.neutral);
}

/**
 * Emotionsmusik wieder ausblenden, ohne das Grundrauschen anzufassen.
 * Der laufende Akkordwechsel wird gestoppt; beim nächsten
 * playEmotionMusic() beginnt das neue Preset von vorn.
 *
 * @param {number} fade Ausblendzeit in Sekunden
 */
export function stopEmotionMusic(fade = 1.8) {
  stopChordProgression();
  setMusicMuted(true, fade);
}

/** Laufenden Akkordwechsel stoppen und den aktuellen Akkord ausklingen lassen. */
function stopChordProgression() {
  if (chordTimer) {
    clearTimeout(chordTimer);
    chordTimer = null;
  }
  if (padPolySynth) padPolySynth.releaseAll();
}

/**
 * Spielt die drei Akkorde eines Presets nacheinander und beginnt danach wieder
 * beim ersten. Jeder Akkord wird nach CHORD_DURATION freigegeben; das lange
 * Release des Pads lässt die Akkorde ineinander übergehen.
 */
function startChordProgression(chords) {
  stopChordProgression();
  if (!audioStarted || !chords?.length) return;

  let index = 0;
  const playNextChord = () => {
    if (!audioStarted) return;

    const chord = chords[index % chords.length];
    index += 1;
    padPolySynth.triggerAttackRelease(chord, CHORD_DURATION);

    chordTimer = setTimeout(playNextChord, CHORD_DURATION * 1000);
  };

  playNextChord();
}

/**
 * Setzt den Klang auf ein Emotions-Preset. Erwartet die Form von
 * DEFAULT_EMOTION (`chords` mit drei Akkorden).
 */
export function triggerEmotionAudio(emotion) {
  if (!emotion) return;

  if (!audioStarted) {
    // Der AudioContext ist noch gesperrt: Wunsch merken und beim Start
    // nachholen, statt die Emotion zu verlieren.
    pendingEmotion = emotion;
    return;
  }

  pendingEmotion = null;
  startChordProgression(emotion.chords ?? DEFAULT_EMOTION.chords);
}
