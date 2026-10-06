import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import { getStoredVolume, initAudio, setVolume } from "./audio.js";

// Elemente
const page = document.querySelector("#page");
const source = document.querySelector("#vhs-source");
const output = document.querySelector("#vhs-output");
const form = document.querySelector("form.main");
const input = document.querySelector("#input");
const volumeSlider = document.querySelector("#volume-slider");
const volumeValue = document.querySelector("#volume-value");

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

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  const data = new FormData(form);
  const message = data.get("message");

  const result = await getClassification(message);
  console.log(result);

  form.classList.add("dissolving");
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

  vhs = createVHS({ source, content: page, output }, VHS_BASE);

  if (vhs) {
    input.addEventListener("keydown", punchVHS);
  } else {
    // WebGL fehlgeschlagen: Inhalt zurück in den Body
    document.body.insertBefore(page, document.body.firstChild);
    output.remove();
  }
} else {
  // Kein HTML-in-Canvas: normales Rendering
  output.remove();
}

input.addEventListener("keydown", (e) => {
  vhs = createVHS(
    { source, content: page, output },
    {
      speed: 1,
      wave: 1,
      jitter: 3,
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
    },
  );
});
