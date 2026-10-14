import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import { getStoredVolume, initAudio, setVolume } from "./audio.js";
import { createIsfShader } from "./isfShader.js";
import { gsap } from "gsap";

// Elemente
const page = document.querySelector("#page");
const source = document.querySelector("#vhs-source");
const output = document.querySelector("#vhs-output");
const form = document.querySelector("form.main");
const input = document.querySelector("#input");
const volumeSlider = document.querySelector("#volume-slider");
const volumeValue = document.querySelector("#volume-value");
const shaderCanvas = document.querySelector("#c");
const resultReadout = document.querySelector("#result");

// --- Animation (GSAP) ----------------------------------------------------
// Das Erscheinen nach dem Abschicken. Früher drei CSS-Transitions, jetzt eine
// Timeline: das Formular zoomt heraus, der Hintergrund löst sich und gibt den
// ISF-Shader frei, danach blendet das Ergebnis ein.
const FADE = 1.8; // s – Dauer eines Fades
const EASE = "power2.inOut";

/**
 * Baut die Timeline für das Erscheinen. Sie entsteht erst beim Abschicken,
 * weil sie wissen muss, ob der Shader überhaupt läuft.
 *
 * @param {object} options
 * @param {boolean} options.withShader Shader freilegen (Hintergrund + VHS)
 * @returns {gsap.core.Timeline}
 */
function createAppearTimeline({ withShader }) {
  // Der VHS-Backdrop-Mix ist eine Zahl in einem Options-Objekt und kein
  // DOM-Style: GSAP tweened sie über ein Proxy-Objekt mit onUpdate.
  const backdrop = { mix: 0 };

  const timeline = gsap.timeline({ defaults: { ease: EASE } });

  // 1) Formular zoomt heraus.
  timeline
    .to(form, {
      opacity: 0,
      scale: 2,
      pointerEvents: "none", // während des Fades nicht mehr klickbar
      duration: FADE,
    })
    .set(form, { display: "none" });

  // 2) Der Shader taucht auf: #page::before liest --page-bg-opacity, parallel
  //    zieht der Shader im VHS-Effekt von 0 auf 1 – deshalb beide auf Position 0.
  if (withShader) {
    timeline.to(page, { "--page-bg-opacity": 0, duration: FADE }, 0).to(
      backdrop,
      {
        mix: 1,
        duration: FADE,
        onUpdate: () => vhs?.setOptions({ backdrop: backdrop.mix }),
      },
      0,
    );
  }

  // 3) Erst wenn das Formular weg ist, kommt das Ergebnis.
  timeline.to(resultReadout, { opacity: 0.85, duration: FADE }, FADE);

  return timeline;
}

// --- Audio starten -------------------------------------------------------
// initAudio();

// --- Lautstärke-Regler ---------------------------------------------------
function applyVolume(value) {
  if (volumeValue) volumeValue.textContent = String(Math.round(value));
  setVolume(value);
}

if (volumeSlider) {
  const initial = getStoredVolume();
  volumeSlider.value = String(initial);
  applyVolume(initial);

  volumeSlider.addEventListener("input", () =>
    applyVolume(Number(volumeSlider.value)),
  );

  // Zusätzlich beim Loslassen/Tastatur-Ende sichern.
  volumeSlider.addEventListener("change", () =>
    setVolume(Number(volumeSlider.value)),
  );
}

// --- API -----------------------------------------------------------------
async function getClassification(message) {
  try {
    const response = await fetch("/api/classify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });

    if (!response.ok) {
      throw new Error(`Response status: ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    console.error(error);
    return null;
  }
}

// --- Anzeige der Klassifikation ------------------------------------------
// Antwort von /api/classify:
// - 7 Scores von 0 bis 1,
// - dominante Emotion als String
const RESULT_KEYS = [
  "ekel",
  "freude",
  "angst",
  "liebe",
  "trauer",
  "zorn",
  "arousal",
];

function showResult(result) {
  if (!result) return;

  const entries = [
    ...RESULT_KEYS.map((key) => [key, result[key]]),
    ["dominant", result.dominant],
  ];

  resultReadout.replaceChildren(
    ...entries.map(([key, value]) => {
      const row = document.createElement("div");
      row.className = "result-row";
      if (key === "dominant") row.classList.add("result-dominant");

      const label = document.createElement("span");
      label.className = "result-key";
      label.textContent = key;

      const score = document.createElement("span");
      score.className = "result-value";
      score.textContent = value ?? "–"; // 0 ist ein gültiger Score

      row.append(label, score);
      return row;
    }),
  );

  // Das Einblenden übernimmt die GSAP-Timeline (createAppearTimeline).
}

// --- ISF-Shader (Ebene hinter der UI, unter dem VHS-Effekt) --------------
// Der Canvas liegt in #page. Damit wird er zusammen mit der UI vom VHS-Effekt
// abgegriffen und verzerrt, statt daneben zu liegen.

// Farbpaletten je dominanter Emotion: [hell, dunkel, Hintergrund].
// Die Schlüssel sind genau die Werte, die /api/classify als `dominant` liefert.
const PALETTES = {
  ekel: ["#45120C", "#646464", "#383609"],
  freude: ["#62D84A", "#DAD34A", "#4BD5C2"],
  angst: ["#A9A8A9", "#3D4D6F", "#263256"],
  liebe: ["#C97B84", "#DF3629", "#7D2E68"],
  trauer: ["#D6FFF6", "#373639", "#111312"],
  zorn: ["#D80404", "#751F00", "#020402"],
};

/** "#RRGGBB" -> [r, g, b, 1], das Format, das ein ISF-color-Input erwartet. */
function hexToRgba(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
    1,
  ];
}

// Die Input-Namen stehen im JSON-Header von shader1.frag: objectColorLight ist
// der beleuchtete Grundton, objectColorDark der Schattenton, backgroundColor
// der Hintergrund. Fehlt eine Emotion, bleibt es bei der trauer-Palette.
function paletteParams(emotion) {
  const [light, dark, background] = PALETTES[emotion] ?? PALETTES.trauer;
  return {
    objectColorLight: hexToRgba(light),
    objectColorDark: hexToRgba(dark),
    backgroundColor: hexToRgba(background),
  };
}

let isfShader = null;

// Die dominante Emotion färbt den Shader: die drei PALETTES-Farben gehen als
// ISF-color-INPUTS objectColorLight/objectColorDark/backgroundColor hinein
// (Namen siehe JSON-Header von shader1.frag). Unbekannte Emotion -> Header-Default.
//
// @returns {boolean} ob der Shader läuft – createAppearTimeline() legt den
//   Hintergrund nur frei, wenn dort auch wirklich etwas ist.
function showShader(emotion) {
  if (!isfShader) {
    try {
      // Erst hier erzeugen: vor dem ersten Abschicken kostet der Raymarch
      // weder GPU-Zeit noch einen WebGL-Kontext.
      isfShader = createIsfShader(shaderCanvas, {
        // Der Shader deckt den ganzen Screen ab und wird vom VHS ohnehin
        // hochskaliert und von Grain/Scanlines überlagert – hohe Auflösung
        // kostet also nur. Diese Werte sind der Hebel, wenn es irgendwo ruckelt.
        maxPixelRatio: 1,
        maxPixels: 1_200_000,
        fps: 30,
      });
    } catch (error) {
      console.error("ISF-Shader konnte nicht gestartet werden:", error);
      return false;
    }
  }

  // Farben aus der dominanten Emotion setzen – auch bei erneutem Abschicken,
  // dann wechselt die Palette im laufenden Shader.
  isfShader.setParams(paletteParams(emotion));

  isfShader.start(); // Loop läuft sofort -> Bewegung schon während des Fades

  // Das Erscheinen selbst (Hintergrund ausblenden, VHS-Backdrop hochziehen)
  // macht createAppearTimeline(), damit Shader und Formular synchron laufen.
  return true;
}

// --- Event Listener --------------------------------

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  const data = new FormData(form);
  const message = data.get("message");

  const result = await getClassification(message);

  // Shader zuerst erzeugen/starten, dann das Erscheinen animieren. Läuft der
  // Shader nicht, bleibt der Hintergrund stehen – Formular und Ergebnis
  // bekommen trotzdem ihre Animation.
  const shaderReady = showShader(result?.dominant);
  showResult(result);
  createAppearTimeline({ withShader: shaderReady }).play();
});

// --- VHS effect -------------------------------------
// Ruhezustand
const VHS_BASE = {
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
};

// Kurz nach Tastendruck
const VHS_KEY_PUNCH = {
  jitter: 3,
};

const VHS_PUNCH_MS = 60;
let vhs;
let punchTimer = null;

// Effekt für kurze Zeit nach Tastendruck
function punchVHS() {
  if (!vhs) return;

  vhs.setOptions(VHS_KEY_PUNCH);

  // jeder Tastendruck resettet den Timer
  clearTimeout(punchTimer);
  punchTimer = setTimeout(() => vhs.setOptions(VHS_BASE), VHS_PUNCH_MS);
}

if (supportsHtmlInCanvas()) {
  // Inhalt erst jetzt in den Canvas hängen – vorher wäre er Fallback-Content
  // und würde von keinem Canvas-fähigen Browser gerendert.
  source.appendChild(page);
  page.setAttribute("drawable", ""); // prepareHtmlInCanvas setzt das ohnehin

  vhs = createVHS(
    { source, content: page, output, backdrop: shaderCanvas },
    VHS_BASE,
  );

  if (vhs) {
    input.addEventListener("keydown", punchVHS);
  } else {
    // WebGL fehlgeschlagen: Inhalt zurück in den Body – hinter dem
    // Shader-Canvas, damit die UI über der Shader-Ebene bleibt.
    document.body.insertBefore(page, source);
    output.remove();
  }
} else {
  // Kein HTML-in-Canvas: normales Rendering
  output.remove();
}
