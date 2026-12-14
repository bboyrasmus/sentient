import * as Tone from "tone";

// --- Konstanten ----------------------------------------------------------
const CHORD_BARS = 2; // Takte pro Akkord
const chordDurationSeconds = (bpm) => CHORD_BARS * 4 * (60 / bpm);
/** Übergangszeit (s) für Lautstärke-/Wet-Änderungen beim Emotionswechsel. */
const SOUND_TRANSITION = 1.5;
/** Max. BPM-Abweichung vom Preset durchs Arousal: 0 -> -10, 1 -> +10. */
const BPM_AROUSAL_OFFSET = 10;

// Neutrales Basis-Preset; gilt auch für unbekannte Emotionen.
// Die sound-Felder sind die einzig veränderbare Klangfläche des Graphen:
// Fehlende Werte in einem Preset fallen hierher zurück (siehe applyEmotionSound).
export const DEFAULT_EMOTION = {
  bpm: 75,
  sound: {
    attack: 2, // Einklingzeit (s)
    release: 3, // Ausklingzeit (s)
    volume: -11, // dB
    oscillatorType: "sine",
    reverbWet: 0.4, // 0 = nah/trocken, 1 = weit entfernt
    chorusWet: 0.3,
    filterFrequency: 12000, // Hz; klein = dunkel, groß = offen/hell
    octaveShift: 0, // Register-Trennung in Oktaven (-1/0/+1)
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
 *   Effekt-Anteile, octaveShift), damit sie sich auch bei ähnlichen Akkorden
 *   sofort unterscheiden. Die Akkordfolgen bleiben davon unberührt; Presets
 *   listen nur Felder, die vom Default abweichen.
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
let padFilter;
let chorus;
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

  // Reverb als Faltungshall. Die Länge der Impulsantwort ist der dominante
  // CPU-Posten im Graphen (gemessen per Offline-Render): 4 s IR kosteten
  // ~0,11 Echtzeit-Anteil, 1,2 s nur noch ~0,04 – der Raum klingt weiterhin
  // großzügig, ist aber eine knappe Stufe "kleiner". Kein Delay mehr im
  // Graphen (Stereo-Feedback-Kette war der zweitteuerste Block; der Chorus
  // liefert weiterhin die Breite).
  reverb = new Tone.Reverb({
    decay: 1.2,
    wet: DEFAULT_EMOTION.sound.reverbWet,
  }).connect(musicGain);

  // Das Rauschen bekommt nur den Raum, nicht den Chorus.
  noiseGain.connect(reverb);

  // Wide chorus; nur der wet-Anteil ist je Emotion einstellbar (chorusWet).
  chorus = new Tone.Chorus({
    frequency: 2.5,
    delayTime: 3.5,
    depth: 0.7,
    wet: DEFAULT_EMOTION.sound.chorusWet,
  }).connect(reverb);
  chorus.start();

  // Klangfarbe des Pads: ein Lowpass, dessen Cutoff je Emotion umgestellt
  // wird (offen = hell, zu = dunkel). Liegt vor allen Effekten.
  // Nur eine Filterstufe (Default-Rolloff -12): Jede zusätzliche Stufe
  // kostet auf schwächeren Rechnern Echtzeit-CPU im Audio-Thread.
  padFilter = new Tone.Filter({
    type: "lowpass",
    frequency: DEFAULT_EMOTION.sound.filterFrequency,
    Q: 0.5,
  }).connect(chorus);

  // Ambient Pad. Eine Stimme pro Note (statt ursprünglich zwei): halbiert
  // die Oszillator-Arbeit der "fat"-Typen bei praktisch gleichem Klang im Pad.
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
  // Stimmen-Obergrenze als Bremse: Stabil laufen ~6 Stimmen (3 aktuell +
  // 3 ausklingend). Beim schnellen Durchschalten (Debug-Buttons) stapeln
  // sich sonst ausklingende Stimmen bis zum Tone-Default von 32 und überlasten
  // den Audio-Thread. Darüber werden ältere Stimmen geklaut statt neue zu bauen.
  padPolySynth.maxPolyphony = 12;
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
    Tone.getTransport().start();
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
 * Preset-BPM um den Arousal-Offset verschieben: linear, 0 -> -10 BPM,
 * 0,5 -> ±0, 1 -> +10 BPM. Fehlend/ungültig gilt als 0,5 (Preset unverändert);
 * Werte außerhalb 0..1 werden geklemmt.
 *
 * @param {number} presetBpm BPM aus EMOTION_MUSIC
 * @param {number} arousal Arousal aus /api/classify (0..1)
 * @returns {number} effektive BPM
 */
export function bpmWithArousal(presetBpm, arousal) {
  const level = Number.isFinite(arousal)
    ? Math.min(1, Math.max(0, arousal))
    : 0.5;
  return presetBpm + (level - 0.5) * 2 * BPM_AROUSAL_OFFSET;
}

/**
 * Fadet die Hintergrundmusik ein und stellt sie auf eine dominante Emotion um.
 * Unbekannte oder fehlende Emotionen laufen als "neutral".
 *
 * @param {string} emotion dominanter Wert aus /api/classify
 * @param {number} arousal Arousal aus /api/classify (0..1); verschiebt die
 *   Preset-BPM um -10..+10 (siehe bpmWithArousal)
 * @param {number} fade Einblendzeit in Sekunden
 */
export function playEmotionMusic(emotion, arousal, fade = 1.8) {
  const key = typeof emotion === "string" ? emotion.trim().toLowerCase() : "";
  const preset = EMOTION_MUSIC[key] ?? EMOTION_MUSIC.neutral;
  // Vor dem Akkordwechsel einblenden: der neue Klang schwillt aus der Stille an.
  setMusicMuted(false, fade);
  // Kopie mit angepasster BPM statt preset.bpm mutieren – sonst würde sich
  // der Offset bei jedem Aufruf auf dem geteilten Preset-Objekt aufsummieren.
  // Die Kopie landet auch so in pendingEmotion, falls der AudioContext noch
  // gesperrt ist (siehe triggerEmotionAudio).
  triggerEmotionAudio({
    ...preset,
    bpm: bpmWithArousal(preset.bpm ?? DEFAULT_EMOTION.bpm, arousal),
  });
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

/** Note um Halbtöne transponieren (0 = unverändert, u. a. für octaveShift). */
function transposeNote(note, semitones) {
  if (!semitones) return note;
  return Tone.Frequency(note).transpose(semitones).toNote();
}

/**
 * Stellt Hüllkurve/Oszillator des Pads, Filter-Cutoff, Chorus-/Reverb-Anteil
 * und Lautstärke auf ein Emotions-Preset ein. Fehlende Werte fallen auf
 * DEFAULT_EMOTION.sound zurück. Werte werden sanft über SOUND_TRANSITION
 * gerampt bzw. gelten erst ab der nächsten Note; der laufende Akkord wird
 * vom Wechsel nicht zerschnitten. (decay=5 und sustain=0.85 wie ursprünglich,
 * ebenso Chorus-Tempo/-Tiefe, bleiben fest im Graphen verdrahtet.)
 *
 * @param {typeof DEFAULT_EMOTION.sound} sound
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
 * Spielt die Akkorde eines Presets nacheinander und beginnt danach wieder beim
 * ersten. Die Haltedauer folgt aus der BPM des Presets (CHORD_BARS Takte); das
 * lange Release des Pads lässt die Akkorde ineinander übergehen.
 * sound.octaveShift transponiert das Register.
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

/**
 * Setzt den Klang auf ein Emotions-Preset. Erwartet die Form von
 * DEFAULT_EMOTION (`bpm`, `chords`, `sound`).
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
  // ?? ist Nullish-Coalescing-Operator
  startChordProgression(
    emotion.chords ?? DEFAULT_EMOTION.chords,
    emotion.bpm ?? DEFAULT_EMOTION.bpm,
    emotion.sound ?? DEFAULT_EMOTION.sound,
  );
}
