// --- Shader-Presets je Emotion ---------------------------------------------
//
// colors: [color1, color2, color3] als Hex für die Palette
// params: beliebige Shader-Parameter aus BASE_SETTINGS (shader.js), auch
//         verschachtelt ({ lens: { spread: 0.4 } }). Was hier nicht steht,
//         behält den Startwert aus shader.js.
export const PRESETS = {
  trauer: {
    colors: ["#D6FFF6", "#373639", "#111312"],
    params: {
      glow: 28,
      lightTravel: 30,
      saturation: 40,
      grainAmount: 38,
    },
  },
  zorn: {
    colors: ["#D80404", "#751F00", "#020402"],
    params: {
      glow: 90,
      wobble: 85,
      chromaSplit: 55,
      curve: "valley",
      curveDepth: 55,
      shading: 55,
    },
  },
  ekel: {
    colors: ["#45120C", "#646464", "#383609"],
    params: {
      glow: 50,
      grainAmount: 85,
      grainScale: 85,
      saturation: 70,
      softness: 35,
    },
  },
  freude: {
    colors: ["#62D84A", "#DAD34A", "#4BD5C2"],
    params: {
      glow: 50,
      wobble: 60,
      secondaryMotion: 55,
      lightTravel: 92,
      softness: 85,
      saturation: 88,
    },
  },
  angst: {
    colors: ["#A9A8A9", "#3D4D6F", "#263256"],
    params: {
      glow: 55,
      wobble: 78,
      chromaSplit: 48,
      grainAmount: 72,
      shading: 45,
    },
  },
  liebe: {
    colors: ["#C97B84", "#DF3629", "#7D2E68"],
    params: {
      glow: 68,
      form: "ring",
      formRound: 80,
      softness: 88,
      secondaryMotion: 26,
      saturation: 80,
    },
  },
  neutral: {
    colors: ["#AFAFAF", "#353535", "#505050"],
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

/**
 * Aus einem Preset die Werte für setParams() bauen.
 *
 * Erst kommen die Startwerte des Shaders, dann das Preset: so bleibt kein Wert
 * des vorherigen Durchlaufs hängen (sonst würde z. B. das `glow` von "zorn"
 * beim nächsten Abschicken mit "liebe" weiterlaufen).
 *
 * @param {string} emotion dominante Emotion aus der Klassifikation
 * @param {Object} shaderDefaults flache Startwerte ("lens.spread" -> 0.97)
 */
export function presetParams(emotion, shaderDefaults) {
  // Das Backend liefert die dominante Emotion großgeschrieben ("Freude");
  // die Preset-Schlüssel sind lowercase.
  const key = typeof emotion === "string" ? emotion.trim().toLowerCase() : "";
  const preset = PRESETS[key] ?? PRESETS[FALLBACK_EMOTION];
  const [color1, color2, color3] = preset.colors.map(hexToRgb);
  return {
    ...shaderDefaults,
    ...flattenParams(preset.params),
    // Die vierte Ecke der Engine-Palette bleibt immer neutral.
    customColors: [color1, color2, color3, [0.5, 0.5, 0.5]],
  };
}
