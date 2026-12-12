import { playEmotionMusic } from "./audio.js";
import { getShader, showShader } from "./shader-controller.js";
import { getVhs } from "./vhs-effect.js";
import { FALLBACK_EMOTION, PRESETS } from "./presets.js";
import { DEBUG, DEBUG_EMOTION, page } from "./dom.js";

// --- Debug-Modus -----------------------------------------------------------
// `?debug` zeigt den Shader sofort – ohne Warnung, Video und Formular – und
// blendet eine Leiste mit den Emotions-Presets ein; `?debug=zorn` startet
// direkt damit. Der Klick auf eine Emotion stellt Shader und Musik um.
// Gedacht zum Durchprobieren: Preset in presets.js ändern, neu laden, Emotion
// anklicken.

/**
 * Preset anwenden und dabei überspringen, was sonst die Timeline macht
 * (Maske aufblenden, VHS-Backdrop hochziehen).
 *
 * @returns {boolean} ob der Shader läuft
 */
function debugShowShader(emotion) {
  // Synthetische Klassifikation mit Score 1: Preset und Signatur-Parameter
  // der gewählten Emotion greifen dann wie bei einer echten Klassifikation.
  // ("neutral" ist keine Skala – Score 1 wird ignoriert, Preset bleibt neutral.)
  if (!showShader({ dominant: emotion, [emotion]: 1 })) return false;
  // Ohne die Timeline bliebe die Einblend-Maske auf 0, der Shader wäre
  // unsichtbar. Im Debug-Modus stört sie ohnehin nur.
  getShader().setParams({ masksEnabled: false });
  // VHS-Backdrop sofort voll, sonst bliebe der Shader hinter der Seite.
  getVhs()?.setOptions({ backdrop: 1 });
  return true;
}

/** Leiste mit einem Button je Preset; der aktive ist gedrückt. */
function createEmotionPicker(active) {
  const picker = document.createElement("div");
  picker.id = "shader-debug";
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", "Shader-Debug: dominante Emotion");

  const buttons = Object.keys(PRESETS).map((emotion) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = emotion;
    button.setAttribute("aria-pressed", String(emotion === active));
    button.addEventListener("click", () => {
      debugShowShader(emotion);
      playEmotionMusic(emotion);
      for (const other of buttons) {
        other.setAttribute("aria-pressed", String(other === button));
      }
    });
    return button;
  });

  picker.append(...buttons);
  return picker;
}

/** Debug-Ansicht einrichten, falls `?debug` in der URL steht. */
export function initDebug() {
  if (!DEBUG) return;

  // Nicht `display: none`: der VHS-Effekt braucht die Breite des Inhalts für
  // den Abgriff (contentMaxX), die Seite muss also Layout haben.
  page.style.opacity = "0";

  const emotion = DEBUG_EMOTION ?? FALLBACK_EMOTION;
  // Musik passend zur Start-Emotion vormerken; der erste Klick auf die Seite
  // gibt den AudioContext frei und startet sie.
  playEmotionMusic(emotion);

  if (debugShowShader(emotion)) {
    // Zum Ausprobieren in der Konsole: shader.setParams({ glow: 70 })
    window.shader = getShader();
    document.body.append(createEmotionPicker(emotion));
  }
}
