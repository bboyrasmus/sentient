import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import {
  getStoredVolume,
  initAudio,
  setMusicMuted,
  setVolume,
  volumeToGain,
} from "./audio.js";
import { createShader } from "./shader.js";
import { gsap } from "gsap";

// Elemente
const page = document.querySelector("#page");
const source = document.querySelector("#vhs-source");
const output = document.querySelector("#vhs-output");
const form = document.querySelector("form.main");
const input = document.querySelector("#input");
const volumeSlider = document.querySelector("#volume-slider");
const volumeValue = document.querySelector("#volume-value");
const shaderLayer = document.querySelector("#c");
const resultReadout = document.querySelector("#result");
const video = document.querySelector(".video");

// --- Animation (GSAP) ----------------------------------------------------
const FADE = 1.8;
const EASE = "power2.inOut";

const VIDEO_FADE = 0.8;
const VIDEO_HOLD = 4;

function videoLength() {
  const d = video.duration;
  return Number.isFinite(d) && d > 0 ? d : VIDEO_HOLD;
}

function createAppearTimeline({ withShader }) {
  // Der VHS-Backdrop-Mix ist eine Zahl in einem Options-Objekt und kein
  // DOM-Style: GSAP tweened sie über ein Proxy-Objekt mit onUpdate.
  const backdrop = { mix: 0 };

  const timeline = gsap.timeline({ defaults: { ease: EASE } });

  // 1. Eingabefeld zoomt raus – die Ambient-Musik geht mit ihm.
  timeline
    .to(form, {
      opacity: 0,
      scale: 2,
      pointerEvents: "none", // während des Fades nicht mehr klickbar
      duration: FADE,
      onStart: () => setMusicMuted(true, FADE),
    })
    .set(form, { display: "none" });

  // 2. Video blendet ein. Erst hier wird es gestartet: sichtbar UND hörbar.
  timeline
    .set(video, { display: "block" }, 0)
    .to(video, { opacity: 1, duration: VIDEO_FADE, onStart: startVideo }, 0);

  // Der Shader übernimmt exakt am Ende des Videos. Die Wiedergabe startet mit
  // dem Start der Timeline (startVideo hängt an Position 0), also endet das
  // Video bei videoLength(). Bewusst ohne Warte-Tween: ein positionslos
  // angehängter Tween startet erst nach dem *längsten* Kind – dem Formular-Fade –
  // und erzeugt damit genau diese Lücke.
  timeline.addLabel("shader", videoLength());

  // 3. Shader wird angezeigt
  if (withShader) {
    timeline
      .to(video, { opacity: 0, duration: FADE }, "shader")
      .set(video, { display: "none" })
      .to(page, { "--page-bg-opacity": 0, duration: FADE }, "shader")
      .to(
        backdrop,
        {
          mix: 1,
          duration: FADE,
          onUpdate: () => vhs?.setOptions({ backdrop: backdrop.mix }),
        },
        "shader",
      );
  }

  // 4. Klassifikationsergebnis wird angezeigt: erst wenn der Shader voll da ist
  //    (bzw. wenn kein Shader läuft: nach dem Video).
  timeline.to(
    resultReadout,
    { opacity: 0.85, duration: FADE },
    `shader+=${FADE}`,
  );

  return timeline;
}

// --- Audio starten -------------------------------------------------------
initAudio();

// --- Lautstärke-Regler ---------------------------------------------------
// Der Regler ist der Master für alles Hörbare: Musik (Tone-Bus in audio.js)
// und Video. `video.volume` ist ein linearer Faktor 0..1 – deshalb dieselbe
// Kurve wie der Master-Bus, sonst fühlt sich der Regler beim Video anders an.
// 0 heißt Stille, `video.muted` muss hier also nie gesetzt werden.
function applyVolume(value) {
  if (volumeValue) volumeValue.textContent = String(Math.round(value));
  setVolume(value);
  if (video) video.volume = volumeToGain(value);
}

/**
 * Video von vorne und mit Ton starten. Aus einer User-Interaktion heraus
 * aufrufen (Submit) – ein Video, das hörbar wird, pausiert Chrome sonst.
 * Wichtig: `muted = false` allein startet keine Wiedergabe, dazu braucht es
 * `play()`. Wird die hörbare Wiedergabe abgelehnt, läuft das Video stumm
 * weiter statt gar nicht.
 */
function startVideo() {
  if (!video) return;
  if (video.readyState >= 1) video.currentTime = 0; // sonst irgendwo in der Schleife
  video.muted = false;
  video.play().catch(() => {
    video.muted = true;
    video.play().catch(() => {});
  });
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

// --- Einstieg: Warnung -> Formular ---------------------------------------
// Beim Besuch der Seite ist nur die Warnung zu sehen (CSS: .main ist
// display: none). Erst der Klick auf "Los gehts!" blendet sie aus und das
// Eingabefeld ein. Beide Elemente liegen in #page und laufen damit durch den
// VHS-Capture wie der Rest der UI.
const warning = document.querySelector("#warning");
const warningButton = warning?.querySelector("button");

function revealForm() {
  if (!warning || !form) return;

  gsap
    .timeline({ defaults: { ease: EASE } })
    // Rauszoomen wie das Formular beim Abschicken (createAppearTimeline):
    // scale 2 schiebt die Warnung am Betrachter vorbei, dazu faded sie aus.
    .to(warning, {
      opacity: 0,
      scale: 1.5,
      duration: 0.5,
      pointerEvents: "none", // während des Fades nicht mehr klickbar
    })
    .set(warning, { display: "none" })
    .set(form, { display: "flex" })
    .fromTo(
      form,
      { opacity: 0 },
      { opacity: 1, duration: 0.6, onComplete: () => input?.focus() },
    );
}

warningButton?.addEventListener("click", revealForm);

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
}

// --- Shader (Ebene hinter der UI, unter dem VHS-Effekt) ------------------
// `#c` ist der Container der Shader-Ebene. Den eigentlichen Canvas legt der
// Shader selbst hinein; er wird dem VHS-Effekt als Backdrop gereicht, sodass
// er mitverzerrt wird, statt daneben zu liegen.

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

/** "#RRGGBB" -> [r, g, b, 1], das Format, das der Shader als vec4 erwartet. */
function hexToRgba(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
    1,
  ];
}

// Die Schlüssel sind die, die shader.js in setParams() versteht:
// objectColorLight ist der helle Grundton, objectColorDark der dunkle,
// backgroundColor der Hintergrund. Fehlt eine Emotion, bleibt es bei der
// trauer-Palette.
function paletteParams(emotion) {
  const [light, dark, background] = PALETTES[emotion] ?? PALETTES.trauer;
  return {
    objectColorLight: hexToRgba(light),
    objectColorDark: hexToRgba(dark),
    backgroundColor: hexToRgba(background),
  };
}

let shader = null;

// Die dominante Emotion färbt den Shader: die drei PALETTES-Farben gehen als
// objectColorLight/objectColorDark/backgroundColor in setParams() (siehe
// shader.js) und werden dort auf die Palette der Engine abgebildet. Unbekannte
// Emotion -> Farben aus BASE_SETTINGS (shader.js).
//
// @returns {boolean} ob der Shader läuft – createAppearTimeline() legt den
//   Hintergrund nur frei, wenn dort auch wirklich etwas ist.
function showShader(emotion) {
  if (!shader) {
    try {
      // Erst hier erzeugen: vor dem ersten Abschicken kostet der Shader
      // weder GPU-Zeit noch einen WebGL-Kontext.
      shader = createShader(shaderLayer, {
        // Der Shader deckt den ganzen Screen ab und wird vom VHS ohnehin
        // hochskaliert und von Grain/Scanlines überlagert – hohe Auflösung
        // kostet also nur. Diese Werte sind der Hebel, wenn es irgendwo ruckelt.
        maxPixelRatio: 1,
      });
    } catch (error) {
      console.error("Shader konnte nicht gestartet werden:", error);
      return false;
    }

    // Ab jetzt liest der VHS-Effekt den Shader-Canvas als Backdrop-Textur:
    // er läuft durch dieselbe Verzerrung wie die UI.
    vhs?.setBackdrop?.(shader.canvas);
  }

  // Farben aus der dominanten Emotion setzen – auch bei erneutem Abschicken,
  // dann wechselt die Palette im laufenden Shader.
  shader.setParams(paletteParams(emotion));

  shader.start(); // Loop läuft sofort -> Bewegung schon während des Fades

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
  jitter: 0.15,
  crease: 0.1,
  switching: 0.15,
  bloom: 0.4,
  aberration: 2,
  acBeat: 1,
  grain: 0.05,
  scanlines: 0.2,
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

  vhs = createVHS({ source, content: page, output }, VHS_BASE);

  if (vhs) {
    input.addEventListener("keydown", punchVHS);
  } else {
    // WebGL fehlgeschlagen: Inhalt zurück in den Body – hinter dem
    // Shader-Canvas, damit die UI über der Shader-Ebene bleibt.
    document.body.insertBefore(page, source);
    output.remove();
  }
} else {
  // Kein HTML-in-Canvas: normales Rendering. Der VHS-Effekt braucht diese
  // experimentelle Browser-Funktion (CanvasRenderingContext2D.drawElementImage),
  // sonst gibt es keinen Seitenabgriff – und damit auch keinen Effekt auf dem
  // Shader. Deshalb hier deutlich sagen, warum nichts tape-t:
  console.warn(
    "VHS-Effekt aus: Dieser Browser kann HTML nicht in ein Canvas zeichnen " +
      "(experimentelles HTML-in-Canvas / CanvasDrawElement, in Chrome per " +
      "chrome://flags freischaltbar). Shader und UI laufen ungefiltert.",
  );
  output.remove();
}
