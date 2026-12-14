/**
 * @module Shader-Presets je Emotion.
 * `colors`: Palette als Hex; `params`: nur dominante Emotion (auch verschachtelt), Rest = Engine-Startwert.
 * Signatur-Parameter werden nicht hier gesetzt, sondern in `presetParams` aus jeder Skala berechnet.
 */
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

/** Fallback für unbekannte Emotionen. */
export const FALLBACK_EMOTION = "neutral";

/**
 * @param {string} hex `#RRGGBB`
 * @returns {[number, number, number]} RGB in 0..1
 */
function hexToRgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ];
}

/**
 * Verschachtelte Objekte in Punkt-Pfade auflösen (`{lens:{spread:0.4}}` → `{"lens.spread":0.4}`); Arrays bleiben ganz.
 * @param {Object} source
 * @param {string} [prefix]
 * @param {Object} [out]
 * @returns {Object}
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

// Hoch, weil die Engine `speed` auf ganze Wellenzyklen rundet.
const SPEED_MAX = 50;

// Eine Zeile je Parameter: Zielwert bei Score 1, `fallback` = Engine-Default ohne shaderDefaults-Eintrag.
// Trauer invertiert (mehr Trauer = weniger Saturation); Arousal steuert `speed` wie eine siebte Skala.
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

/**
 * @param {*} value
 * @returns {number} auf 0..1 geklemmt; fehlend/ungültig = 0
 */
function scaleScore(value) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

// Presets sind für Score 1 getunt; Exponenten schärfen die Mischung für typische Scores < 1.
const COLOR_WEIGHT_EXPONENT = 2;
const COLOR_INTENSITY_EXPONENT = 0.45;

/**
 * Gewichtetes Mittel aller Preset-Farben, von neutral aus um die angehobene Intensität verschoben.
 * @param {import("./classification.js").Classification|null} classification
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
 * Werte für `setParams` bauen: Defaults → Preset der dominanten Emotion → Signatur-Parameter → gemischte Palette.
 * @param {import("./classification.js").Classification|null} classification
 * @param {Object} shaderDefaults flache Startwerte (`"lens.spread" -> 0.97`)
 * @returns {Object}
 */
export function presetParams(classification, shaderDefaults) {
  const emotion = classification?.dominant;
  const key = typeof emotion === "string" ? emotion.trim().toLowerCase() : "";
  const preset = PRESETS[key] ?? PRESETS[FALLBACK_EMOTION];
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
    customColors: [...blendedColors(classification), [0.5, 0.5, 0.5]],
  };
}
