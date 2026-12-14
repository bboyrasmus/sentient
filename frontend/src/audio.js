import * as Tone from "tone";

const CHORD_BARS = 2;
const chordDurationSeconds = (bpm) => CHORD_BARS * 4 * (60 / bpm);
const SOUND_TRANSITION = 1.5;
/** BPM-Abweichung durch Arousal: 0 → −10, 1 → +10. */
const BPM_AROUSAL_OFFSET = 10;

/** Basis-Preset, auch für unbekannte Emotionen; fehlende `sound`-Werte fallen hierher zurück. */
export const DEFAULT_EMOTION = {
  bpm: 75,
  sound: {
    attack: 2,
    release: 3,
    volume: -11,
    oscillatorType: "sine",
    reverbWet: 0.4,
    chorusWet: 0.3,
    filterFrequency: 12000,
    octaveShift: 0,
  },
  chords: [
    ["G3", "B3", "D4"],
    ["C3", "E3", "G3"],
    ["D3", "F#3", "A3"],
    ["G3", "B3", "D4"],
  ],
};

/**
 * Hintergrundmusik je dominanter Emotion
 *
 * Vorgehen:
 * - Emotion unter https://blog.flat.io/de/die-richtige-tonart-waehlen/ rausgesucht
 * - Tonart genommen
 * - Tonart unter https://www.toolszone.net/de/tools/chord-progression-generator eingestellt
 * - Passende Stimmung eingestellt
 * - Eine Akkordfolge dort ausgesucht
 * - Akkordfolgen von ChatGPT in Noten umwandeln
 * - BPM und Sound nach Gefühl ergänzt. Jede Emotion trägt eine eigene
 *   Klang-Signatur aus den sound-Feldern (Oszillator, Filter, Hüllkurve,
 *   Effekt-Anteile, octaveShift)
 */
export const EMOTION_MUSIC = {
  neutral: DEFAULT_EMOTION,
  freude: {
    bpm: 115,
    sound: {
      attack: 1,
      release: 2,
      volume: -14,
      oscillatorType: "triangle",
      reverbWet: 0.55,
      chorusWet: 0.35,
      filterFrequency: 5000,
      octaveShift: 1,
    },
    chords: [
      ["A3", "C#4", "E4"],
      ["D3", "F#3", "A3"],
      ["E3", "G#3", "B3"],
      ["A3", "C#4", "E4"],
    ],
  },
  trauer: {
    bpm: 60,
    sound: {
      attack: 4,
      release: 2,
      volume: -9,
      oscillatorType: "sine",
      reverbWet: 0.8,
      chorusWet: 0.4,
      filterFrequency: 1500,
      octaveShift: 0,
    },
    chords: [
      ["Bb3", "Db4", "F4"],
      ["Gb3", "Bb3", "Db4"],
      ["Db3", "F3", "Ab3"],
      ["Ab3", "C4", "Eb4"],
    ],
  },
  liebe: {
    bpm: 90,
    sound: {
      attack: 3,
      release: 3,
      volume: -14,
      oscillatorType: "sawtooth",
      reverbWet: 0.2,
      chorusWet: 0.4,
      filterFrequency: 2000,
      octaveShift: 0,
    },
    chords: [
      ["Eb3", "Gb3", "Bb3"],
      ["Db3", "F3", "Ab3"],
      ["Cb3", "Eb3", "Gb3"],
      ["Db3", "F3", "Ab3"],
    ],
  },
  angst: {
    bpm: 80,
    sound: {
      attack: 2,
      release: 1,
      volume: -11,
      oscillatorType: "triangle",
      reverbWet: 0.6,
      chorusWet: 0.4,
      filterFrequency: 2000,
      octaveShift: 0,
    },
    chords: [
      ["Bb3", "Db4", "F4"],
      ["Ab3", "C4", "Eb4"],
      ["Gb3", "Bb3", "Db4"],
      ["F3", "A3", "C4"],
    ],
  },
  zorn: {
    bpm: 125,
    sound: {
      attack: 0.5,
      release: 1,
      volume: -20,
      oscillatorType: "square",
      reverbWet: 0.2,
      chorusWet: 0.2,
      filterFrequency: 1500,
      octaveShift: -1,
    },
    chords: [
      ["G#3", "B3", "D#4"],
      ["E3", "G#3", "B3"],
      ["B3", "D#4", "F#4"],
      ["F#3", "A#3", "C#4"],
    ],
  },
  ekel: {
    bpm: 90,
    sound: {
      attack: 2,
      release: 2,
      volume: -11,
      oscillatorType: "fatsine",
      reverbWet: 0.6,
      chorusWet: 0.9,
      filterFrequency: 800,
      octaveShift: 0,
    },
    chords: [
      ["G#3", "B3", "D#4"],
      ["F#3", "A#3", "C#4"],
      ["E3", "G#3", "B3"],
      ["F#3", "A#3", "C#4"],
    ],
  },
};

const VOLUME_KEY = "sentient:volume";
const DEFAULT_VOLUME = 85;
const NOISE_LEVEL = 0.04;

let audioBuilt = false;
let audioStarted = false;
let audioStarting = false;

let masterVolume;
let musicGain;
let noiseGain;
let reverb;
let padPolySynth;
let padFilter;
let chorus;
let chordTimer = null;
/** Vormerkung, falls die Emotion vor der Audio-Freigabe kommt. */
let pendingEmotion = null;

/**
 * Quadratische Kurve 0–100 → 0..1; gleicher Faktor für Musik und Video.
 * @param {number} value
 * @returns {number}
 */
export function volumeToGain(value) {
  const v = Math.min(Math.max(value, 0), 100) / 100;
  return v * v;
}

/** @returns {number} gespeicherte Lautstärke 0–100, sonst Default */
export function getStoredVolume() {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    if (raw !== null) {
      const stored = Number(raw);
      if (Number.isFinite(stored)) return Math.min(Math.max(stored, 0), 100);
    }
  } catch {
    // Storage blockiert → Default.
  }
  return DEFAULT_VOLUME;
}

function persistVolume(value) {
  try {
    localStorage.setItem(VOLUME_KEY, String(value));
  } catch {
    // Ohne Storage nur für diese Sitzung.
  }
}

/** @param {number} value 0–100 */
export function setVolume(value) {
  if (masterVolume) masterVolume.gain.rampTo(volumeToGain(value), 0.08);
  persistVolume(value);
}

/**
 * Musik über eigenes Gate stummschalten, ohne den Lautstärke-Regler zu verändern.
 * @param {boolean} muted
 * @param {number} [ramp] Übergangszeit in Sekunden
 */
export function setMusicMuted(muted, ramp = 0.6) {
  if (!musicGain) return;
  musicGain.gain.rampTo(muted ? 0 : 1, ramp);
}

/** @param {number} [fade] Einblendzeit in Sekunden */
export function startAmbientNoise(fade = 1.8) {
  if (!noiseGain) return;
  noiseGain.gain.rampTo(NOISE_LEVEL, fade);
}

/** @param {number} [fade] Ausblendzeit in Sekunden */
export function stopAmbientNoise(fade = 1.8) {
  if (!noiseGain) return;
  noiseGain.gain.rampTo(0, fade);
}

/** Baut den Graphen beim Laden; nur die Ausgabe bleibt bis zur Freigabe gesperrt. */
function buildGraph() {
  if (audioBuilt) return;
  audioBuilt = true;

  masterVolume = new Tone.Gain(volumeToGain(getStoredVolume())).toDestination();
  musicGain = new Tone.Gain(1).connect(masterVolume);

  noiseGain = new Tone.Gain(0);
  const noiseFilter = new Tone.Filter({
    type: "bandpass",
    frequency: 1000,
    Q: 0.5,
  }).connect(noiseGain);
  new Tone.Noise("pink").connect(noiseFilter).start();

  // Kurze IR, um CPU im Audio-Thread zu sparen.
  reverb = new Tone.Reverb({
    decay: 1.2,
    wet: DEFAULT_EMOTION.sound.reverbWet,
  }).connect(musicGain);

  noiseGain.connect(reverb);

  chorus = new Tone.Chorus({
    frequency: 2.5,
    delayTime: 3.5,
    depth: 0.7,
    wet: DEFAULT_EMOTION.sound.chorusWet,
  }).connect(reverb);
  chorus.start();

  padFilter = new Tone.Filter({
    type: "lowpass",
    frequency: DEFAULT_EMOTION.sound.filterFrequency,
    Q: 0.5,
  }).connect(chorus);

  padPolySynth = new Tone.PolySynth(Tone.Synth, {
    oscillator: {
      type: DEFAULT_EMOTION.sound.oscillatorType,
      count: 1,
      spread: 25,
    },
    envelope: {
      attack: DEFAULT_EMOTION.sound.attack,
      decay: 5,
      sustain: 0.85,
      release: DEFAULT_EMOTION.sound.release,
    },
  }).connect(padFilter);
  padPolySynth.volume.value = DEFAULT_EMOTION.sound.volume;
  // Begrenzt ausklingende Stimmen beim schnellen Durchschalten.
  padPolySynth.maxPolyphony = 12;
}

/** Gibt den AudioContext frei (Gesture nötig); Musik startet erst über `playEmotionMusic`. */
async function startAudio() {
  buildGraph();
  if (audioStarted) return;

  if (audioStarting) {
    Tone.start().catch(() => {});
    return;
  }

  audioStarting = true;
  try {
    await Promise.all([Tone.start(), reverb.ready]);
    if (audioStarted) return;
    audioStarted = true;
    Tone.getTransport().start();
    if (pendingEmotion) triggerEmotionAudio(pendingEmotion);
  } finally {
    audioStarting = false;
  }
}

/**
 * Graph vorbereiten, Grundrauschen optional einblenden, Freigabe beim ersten Gesture auslösen.
 * @param {{ambientNoise?: boolean}} [options]
 */
export function initAudio({ ambientNoise = true } = {}) {
  buildGraph();
  if (ambientNoise) startAmbientNoise();

  for (const type of ["pointerdown", "keydown", "touchstart"]) {
    window.addEventListener(type, () => startAudio(), {
      once: true,
      capture: true,
    });
  }

  if (navigator.getAutoplayPolicy?.("audiocontext") !== "disallowed") {
    startAudio();
  }
}

/**
 * @param {number} presetBpm
 * @param {number} arousal 0..1; fehlend/ungültig = 0,5 (Preset unverändert)
 * @returns {number} effektive BPM
 */
export function bpmWithArousal(presetBpm, arousal) {
  const level = Number.isFinite(arousal)
    ? Math.min(1, Math.max(0, arousal))
    : 0.5;
  return presetBpm + (level - 0.5) * 2 * BPM_AROUSAL_OFFSET;
}

/**
 * @param {string} emotion Unbekannt/fehlend = `neutral`
 * @param {number} arousal 0..1, verschiebt die Preset-BPM um −10..+10
 * @param {number} [fade] Einblendzeit in Sekunden
 */
export function playEmotionMusic(emotion, arousal, fade = 1.8) {
  const key = typeof emotion === "string" ? emotion.trim().toLowerCase() : "";
  const preset = EMOTION_MUSIC[key] ?? EMOTION_MUSIC.neutral;
  setMusicMuted(false, fade);
  // Kopie, sonst summiert sich der BPM-Offset auf dem geteilten Preset.
  triggerEmotionAudio({
    ...preset,
    bpm: bpmWithArousal(preset.bpm ?? DEFAULT_EMOTION.bpm, arousal),
  });
}

/** @param {number} [fade] Ausblendzeit in Sekunden */
export function stopEmotionMusic(fade = 1.8) {
  stopChordProgression();
  setMusicMuted(true, fade);
}

function stopChordProgression() {
  if (chordTimer) {
    clearTimeout(chordTimer);
    chordTimer = null;
  }
  if (padPolySynth) padPolySynth.releaseAll();
}

/**
 * @param {string} note
 * @param {number} semitones
 * @returns {string}
 */
function transposeNote(note, semitones) {
  if (!semitones) return note;
  return Tone.Frequency(note).transpose(semitones).toNote();
}

/**
 * @param {typeof DEFAULT_EMOTION.sound} sound Fehlende Werte = Default
 */
function applyEmotionSound(sound) {
  if (!padPolySynth || !reverb) return;

  const defaults = DEFAULT_EMOTION.sound;
  const pick = (key) => sound?.[key] ?? defaults[key];

  padPolySynth.set({
    oscillator: {
      type: pick("oscillatorType"),
      count: 1,
      spread: 25,
    },
    envelope: {
      attack: pick("attack"),
      decay: 5,
      sustain: 0.85,
      release: pick("release"),
    },
  });
  padPolySynth.volume.rampTo(pick("volume"), SOUND_TRANSITION);
  reverb.wet.rampTo(pick("reverbWet"), SOUND_TRANSITION);

  if (padFilter) {
    padFilter.frequency.rampTo(pick("filterFrequency"), SOUND_TRANSITION);
  }
  if (chorus) {
    chorus.wet.rampTo(pick("chorusWet"), SOUND_TRANSITION);
  }
}

/**
 * @param {string[][]} chords
 * @param {number} [bpm]
 * @param {typeof DEFAULT_EMOTION.sound} [sound]
 */
function startChordProgression(chords, bpm = DEFAULT_EMOTION.bpm, sound) {
  stopChordProgression();
  if (!audioStarted || !chords?.length) return;

  Tone.getTransport().bpm.value = bpm;
  applyEmotionSound(sound);
  const chordDuration = chordDurationSeconds(bpm);
  const octaveShift = sound?.octaveShift ?? DEFAULT_EMOTION.sound.octaveShift;

  let index = 0;
  const playNextChord = () => {
    if (!audioStarted) return;

    const rawChord = chords[index % chords.length];
    index += 1;
    const chord = rawChord.map((note) => transposeNote(note, octaveShift * 12));
    padPolySynth.triggerAttackRelease(chord, chordDuration);

    chordTimer = setTimeout(playNextChord, chordDuration * 1000);
  };

  playNextChord();
}

/** @param {typeof DEFAULT_EMOTION} emotion */
export function triggerEmotionAudio(emotion) {
  if (!emotion) return;

  if (!audioStarted) {
    pendingEmotion = emotion;
    return;
  }

  pendingEmotion = null;
  startChordProgression(
    emotion.chords ?? DEFAULT_EMOTION.chords,
    emotion.bpm ?? DEFAULT_EMOTION.bpm,
    emotion.sound ?? DEFAULT_EMOTION.sound,
  );
}
