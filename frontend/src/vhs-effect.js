import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import { input, output, page, source } from "./dom.js";

/** @module VHS-Effekt über HTML-in-Canvas; Seite wird niedrig aufgelöst aufgenommen und hochskaliert. CAPTURE_SHORT_EDGE = kürzere Bildkante, 0 = volle Auflösung. */
const CAPTURE_SHORT_EDGE = 560;

const VHS_BASE = {
  maxCaptureShortEdge: CAPTURE_SHORT_EDGE,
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

/** Kurzzeitig erhöhter Jitter nach Tastendruck. */
const VHS_KEY_PUNCH = {
  jitter: 3,
};

const VHS_PUNCH_MS = 60;
let vhs = null;
let punchTimer = null;

/** @returns {ReturnType<typeof createVHS>|null} */
export function getVhs() {
  return vhs;
}

function punchVHS() {
  if (!vhs) return;

  vhs.setOptions(VHS_KEY_PUNCH);
  clearTimeout(punchTimer);
  punchTimer = setTimeout(() => vhs.setOptions(VHS_BASE), VHS_PUNCH_MS);
}

/** Ohne HTML-in-Canvas oder bei WebGL-Fehlern läuft die Seite normal, nur ohne Effekt. */
export function initVHS() {
  if (supportsHtmlInCanvas()) {
    source.appendChild(page);
    page.setAttribute("drawable", "");

    vhs = createVHS({ source, content: page, output }, VHS_BASE);

    if (vhs) {
      input.addEventListener("keydown", punchVHS);
    } else {
      document.body.insertBefore(page, source);
      output.remove();
    }
  } else {
    console.warn(
      "VHS-Effekt aus: Dieser Browser kann HTML nicht in ein Canvas zeichnen " +
        "(experimentelles HTML-in-Canvas / CanvasDrawElement, in Chrome per " +
        "chrome://flags freischaltbar). Shader und UI laufen ungefiltert.",
    );
    output.remove();
  }
}
