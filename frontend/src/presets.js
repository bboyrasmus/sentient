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
    colors: ["#D6FFF6", "#3d3d73", "#231b23"],
    params: {
      glow: 28,
      lightTravel: 30,
    },
  },
  zorn: {
    colors: ["#D80404", "#751F00", "#020402"],
    params: {
      glow: 90,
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
    colors: ["#5dce47", "#c4bd33", "#2f8d80"],
    params: {
      glow: 50,
      lightTravel: 92,
    },
  },
  angst: {
    colors: ["#A9A8A9", "#4d72c7", "#11286b"],
    params: {
      glow: 55,
      shading: 45,
    },
  },
  liebe: {
    colors: ["#ee8692", "#d72013", "#af0e84"],
    params: {
      glow: 68,
      form: "ring",
      formRound: 80,
    },
  },
  neutral: {
    colors: ["#AFAFAF", "#7f7f7f", "#363636"],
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
const SPEED_MAX = 55;

// Signatur-Parameter je Skala: Zielwert bei einem Score von 1.
// `fallback` ist der Engine-Default, falls shaderDefaults den Parameter
// nicht enthält. Trauer ist invertiert (mehr Trauer = weniger Saturation).
// Arousal ist keine Emotion, steuert aber wie eine siebte Skala `speed`;
// blendedColors() iteriert deshalb über die Preset-Schlüssel, nicht hierüber.
const SIGNATURE_PARAMS = {
  zorn: { param: "wobble", target: 85, fallback: 42 },
  trauer: { param: "saturation", target: 40, fallback: 92 },
  freude: { param: "secondaryMotion", target: 85, fallback: 38 },
  angst: { param: "chromaSplit", target: 70, fallback: 18 },
  ekel: { param: "grainAmount", target: 85, fallback: 50 },
  liebe: { param: "softness", target: 95, fallback: 70 },
  arousal: { param: "speed", target: SPEED_MAX, fallback: 3 },
};

/** Score einer Skala auf 0..1 bringen; fehlend/ungültig = 0. */
function scaleScore(value) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/**
 * Palette aus allen Gefühlsskalen mischen: gewichtetes Mittel der
 * Preset-Farben (Gewicht = Score/Score-Summe), von der neutralen Palette
 * aus um die Intensität (maximaler Score) in diese Mischung geschoben.
 * Ohne Scores bleibt es bei der neutralen Palette.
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
  const total = entries.reduce((sum, entry) => sum + entry.score, 0);
  if (total <= 0) return neutral;

  const intensity = Math.max(...entries.map((entry) => entry.score));
  return neutral.map((neutralColor, colorIndex) =>
    neutralColor.map((neutralChannel, channel) => {
      const mixed = entries.reduce(
        (sum, entry) =>
          sum + (entry.score / total) * entry.colors[colorIndex][channel],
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
  for (const [scaleKey, { param, target, fallback }] of Object.entries(
    SIGNATURE_PARAMS,
  )) {
    const rested = Number.isFinite(shaderDefaults?.[param])
      ? shaderDefaults[param]
      : fallback;
    signatureParams[param] =
      rested + scaleScore(classification?.[scaleKey]) * (target - rested);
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
