import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import { getStoredVolume, initAudio, setVolume } from "./audio.js";
import { createIsfShader } from "./isfShader.js";

// Elemente
const page = document.querySelector("#page");
const source = document.querySelector("#vhs-source");
const output = document.querySelector("#vhs-output");
const form = document.querySelector("form.main");
const input = document.querySelector("#input");
const volumeSlider = document.querySelector("#volume-slider");
const volumeValue = document.querySelector("#volume-value");
const shaderCanvas = document.querySelector("#c");

// --- Audio starten -------------------------------------------------------
initAudio();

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

// --- ISF-Shader (Ebene hinter der UI, unter dem VHS-Effekt) --------------
// Der Canvas liegt in #page. Damit wird er zusammen mit der UI vom VHS-Effekt
// abgegriffen und verzerrt, statt daneben zu liegen.

let isfShader = null;

// Beispiel-Mapping: Klassifikation -> ISF-Parameter. Die Namen sind die INPUTS
// aus dem JSON-Header von shader1.frag; setParams() begrenzt auf deren MIN/MAX.
function applyResultToShader(result) {
  if (!result) return; // Fehlerfall: dann bleiben die ISF-Defaults

  const unit = (value) => Math.min(1, Math.max(0, Number(value) || 0));

  isfShader.setParams({
    center: -0.6 + unit(result.confusion) * 1.8, // Bildmitte verschiebt sich
    foci: 0.8 + unit(result.tension) * 1.6, // Brennweite: enger bei Anspannung
    mu: [unit(result.tension) * 100, unit(result.confusion) * 100], // Kamera
    objtint: [unit(result.happiness), unit(result.confusion)], // Objektfarbe
  });
}

function showShader(result) {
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
      return;
    }
  }

  applyResultToShader(result);

  // Der Seitenhintergrund blendet aus (CSS), dadurch wird der Shader sichtbar.
  page.classList.add("shader-mode");
  // Mit VHS: der Shader wird als Backdrop-Textur in den Effekt gelegt, damit
  // der ganze Screen (inkl. Grain/Scanlines) drüber liegt. Ohne VHS bleibt es
  // bei der Ebene unter #page.
  vhs?.setOptions({ backdrop: 1 });

  isfShader.start(); // Loop läuft sofort -> Bewegung schon während des Fades
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  const data = new FormData(form);
  const message = data.get("message");

  const result = await getClassification(message);
  console.log(result);

  form.classList.add("dissolving");
  showShader(result);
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
