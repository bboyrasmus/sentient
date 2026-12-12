import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import { input, output, page, source } from "./dom.js";

// --- VHS effect ------------------------------------------------------------
// Die Seite wird als niedrig aufgelöste Textur aufgenommen und vom VHS-Shader
// auf die Bildschirmauflösung hochskaliert. So bekommt die UI denselben weichen
// Low-Fi-Look wie das 960×540-Intro; Korn und Scanlines bleiben scharf.
// CAPTURE_SHORT_EDGE begrenzt die kürzere Bildschirmkante; 0 = volle Auflösung.
const CAPTURE_SHORT_EDGE = 560;

// Ruhezustand
const VHS_BASE = {
  maxCaptureShortEdge: CAPTURE_SHORT_EDGE, // 0 = volle Auflösung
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
let vhs = null;
let punchTimer = null;

/** Aktuelle VHS-Instanz (null, wenn der Effekt nicht läuft). */
export function getVhs() {
  return vhs;
}

// Effekt für kurze Zeit nach Tastendruck
function punchVHS() {
  if (!vhs) return;

  vhs.setOptions(VHS_KEY_PUNCH);

  // jeder Tastendruck resettet den Timer
  clearTimeout(punchTimer);
  punchTimer = setTimeout(() => vhs.setOptions(VHS_BASE), VHS_PUNCH_MS);
}

/**
 * VHS-Effekt einrichten: Seite in den Quell-Canvas hängen und abgreifen.
 * Ohne HTML-in-Canvas (oder bei WebGL-Fehlern) bleibt die Seite normal im
 * Body gerendert – nur eben ohne Effekt.
 */
export function initVHS() {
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
}
