// --- Shader-Presets je Emotion ---------------------------------------------
//
// colors: [color1, color2, color3] als Hex für die Palette
// params: Shader-Parameter, die nur zur dominanten Emotion gehören
//         (z. B. glow, curveDepth), auch verschachtelt
//         ({ lens: { spread: 0.4 } }). Was hier nicht steht, behält den
//         Startwert aus shader.js.
//
// Die Signatur-Parameter (wobble, saturation, secondaryMotion,
// chromaSplit, grainAmount, softness) werden bewusst NICHT hier gesetzt:
// sie werden in presetParams() direkt aus den Gefühlsskalen berechnet,
// damit jede Skala immer sichtbar ist, nicht nur die dominante.
export const PRESETS = {
  trauer: {
    colors: ["#D6FFF6", "#201c2b", "#511618"],
    params: {
      glow: 35,
      lightTravel: 40,
      inset: 40,
    },
  },
  zorn: {
    colors: ["#D80404", "#751F00", "#020402"],
    params: {
      glow: 50,
      curve: "valley",
      curveDepth: 55,
      shading: 55,
    },
  },
  ekel: {
    colors: ["#45120C", "#646464", "#383609"],
    params: {
      glow: 50,
      grainScale: 85,
    },
  },
  freude: {
    colors: ["#60b050", "#c4bd33", "#966bc8"],
    params: {
      glow: 45,
      lightTravel: 92,
    },
  },
  angst: {
    colors: ["#A9A8A9", "#3c5a9f", "#0e1d49"],
    params: {
      glow: 45,
      shading: 45,
    },
  },
  liebe: {
    colors: ["#ee8692", "#d72013", "#af0e84"],
    params: {
      glow: 70,
    },
  },
  neutral: {
    colors: ["#AFAFAF", "#e3b9b9", "#363636"],
    params: {},
  },
};

/** Emotion, deren Preset greift, wenn /api/classify etwas Unbekanntes liefert. */
export const FALLBACK_EMOTION = "neutral";

/** "#RRGGBB" -> [r, g, b] in 0..1; die Engine-Palette kennt kein Alpha. */
function hexToRgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ];
}

/**
 * Verschachtelte Objekte in Punkt-Pfade auflösen, weil setParams() so schreibt:
 * { lens: { spread: 0.4 } } -> { "lens.spread": 0.4 }.
 * Arrays bleiben ganz (customColors, masks).
 */
export function flattenParams(source, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(source)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      flattenParams(value, path, out);
    } else {
      out[path] = value;
    }
  }
  return out;
}

// Obergrenze für `speed` aus dem Arousal-Eintrag unten. Die Engine rundet
// speed intern auf ganze Wellenzyklen: unter ~29 bleibt alles gleich
// langsam (Default 3 = 1 Zyklus), daher das vergleichsweise hohe Maximum.
const SPEED_MAX = 50;

// Signatur-Parameter als Zeilen: eine Zeile pro gesteuertem Parameter,
// Zielwert bei einem Score von 1. Dieselbe Skala darf in mehreren Zeilen
// stehen (z. B. zorn für wobble UND curveDepth) – als Objekt-Key ginge das
// nicht, der letzte Eintrag würde die früheren still überschreiben.
// Umgekehrt darf jeder Parameter nur in einer Zeile stehen, sonst
// überschreibt die spätere Zeile die frühere im Ergebnis-Objekt.
// `fallback` ist der Engine-Default, falls shaderDefaults den Parameter
// nicht enthält. Trauer ist invertiert (mehr Trauer = weniger Saturation).
// Arousal ist keine Emotion, steuert aber wie eine siebte Skala `speed`;
// blendedColors() iteriert deshalb über die Preset-Schlüssel, nicht hierüber.
const SIGNATURE_PARAMS = [
  { scale: "zorn", param: "wobble", target: 85, fallback: 40 },
  { scale: "trauer", param: "saturation", target: 40, fallback: 92 },
  { scale: "freude", param: "chromaSplit", target: 60, fallback: 18 },
  { scale: "angst", param: "secondaryMotion", target: 85, fallback: 38 },
  { scale: "angst", param: "grainDrift", target: 60, fallback: 20 },
  { scale: "ekel", param: "grainAmount", target: 85, fallback: 50 },
  { scale: "ekel", param: "grainDistortion", target: 80, fallback: 20 },
  { scale: "liebe", param: "softness", target: 95, fallback: 60 },
  { scale: "arousal", param: "speed", target: SPEED_MAX, fallback: 3 },
];

/** Score einer Skala auf 0..1 bringen; fehlend/ungültig = 0. */
function scaleScore(value) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

// Schärfung der Farb-Mischung: Die Presets sind für Score 1 getunt (siehe
// Debug-Modus), echte Scores liegen aber meist bei 0.3–0.5. Ohne Korrektur
// wäre die Farbe dann überwiegend die helle Neutral-Palette.
// COLOR_WEIGHT_EXPONENT: Gewichte werden aus Score^2 gebildet, sodass die
// dominante Emotion den Farbton bestimmt und schwächere nur abtönen.
// COLOR_INTENSITY_EXPONENT: Der maximale Score wird per pow()<1 angehoben
// (0.4 -> ~0.66), sodass weniger Neutral eingemischt wird.
const COLOR_WEIGHT_EXPONENT = 2;
const COLOR_INTENSITY_EXPONENT = 0.45;

/**
 * Palette aus allen Gefühlsskalen mischen: gewichtetes Mittel der
 * Preset-Farben (Gewicht = Score^N/Score^N-Summe), von der neutralen
 * Palette aus um die (per pow() angehobene) Intensität in diese Mischung
 * geschoben. Ohne Scores bleibt es bei der neutralen Palette.
 *
 * @returns {[number[], number[], number[]]} drei RGB-Farben in 0..1
 */
function blendedColors(classification) {
  const neutral = PRESETS[FALLBACK_EMOTION].colors.map(hexToRgb);
  const entries = Object.keys(PRESETS)
    .filter((presetKey) => presetKey !== FALLBACK_EMOTION)
    .map((emotionKey) => ({
      score: scaleScore(classification?.[emotionKey]),
      colors: PRESETS[emotionKey].colors.map(hexToRgb),
    }));
  const weights = entries.map((entry) =>
    Math.pow(entry.score, COLOR_WEIGHT_EXPONENT),
  );
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= 0) return neutral;

  const maxScore = Math.max(...entries.map((entry) => entry.score));
  const intensity = Math.pow(maxScore, COLOR_INTENSITY_EXPONENT);
  return neutral.map((neutralColor, colorIndex) =>
    neutralColor.map((neutralChannel, channel) => {
      const mixed = entries.reduce(
        (sum, entry, index) =>
          sum +
          (weights[index] / totalWeight) * entry.colors[colorIndex][channel],
        0,
      );
      return neutralChannel + intensity * (mixed - neutralChannel);
    }),
  );
}

/**
 * Aus der Klassifikation die Werte für setParams() bauen. Die Palette
 * wird aus allen Gefühlsskalen gemischt (blendedColors), die übrigen
 * Preset-Parameter kommen von der dominanten Emotion.
 *
 * Erst kommen die Startwerte des Shaders, dann das Preset: so bleibt kein Wert
 * des vorherigen Durchlaufs hängen (sonst würde z. B. das `glow` von "zorn"
 * beim nächsten Abschicken mit "liebe" weiterlaufen). Die
 * Signatur-Parameter (inkl. `speed` aus dem Arousal) werden zuletzt
 * gesetzt, nie aus einem Preset.
 *
 * @param {Object|null} classification inkl. `dominant`, Skalen-Scores und `arousal`
 * @param {Object} shaderDefaults flache Startwerte ("lens.spread" -> 0.97)
 */
export function presetParams(classification, shaderDefaults) {
  // Das Backend liefert die dominante Emotion großgeschrieben ("Freude");
  // die Preset-Schlüssel sind lowercase.
  const emotion = classification?.dominant;
  const key = typeof emotion === "string" ? emotion.trim().toLowerCase() : "";
  const preset = PRESETS[key] ?? PRESETS[FALLBACK_EMOTION];
  // Jede Skala steuert ihren Signatur-Parameter direkt (Ruhewert aus den
  // Shader-Defaults -> Zielwert bei Score 1), unabhängig vom Preset.
  // Der Arousal-Eintrag setzt dabei `speed` genauso wie die Emotionen
  // ihre Parameter.
  const signatureParams = {};
  for (const { scale, param, target, fallback } of SIGNATURE_PARAMS) {
    const rested = Number.isFinite(shaderDefaults?.[param])
      ? shaderDefaults[param]
      : fallback;
    signatureParams[param] =
      rested + scaleScore(classification?.[scale]) * (target - rested);
  }
  return {
    ...shaderDefaults,
    ...flattenParams(preset.params),
    ...signatureParams,
    // Palette aus allen Skalen gemischt; die vierte Ecke der
    // Engine-Palette bleibt immer neutral.
    customColors: [...blendedColors(classification), [0.5, 0.5, 0.5]],
  };
}
