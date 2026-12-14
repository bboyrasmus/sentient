import { playEmotionMusic } from "./audio.js";
import { getShader, showShader } from "./shader-controller.js";
import { getVhs } from "./vhs-effect.js";
import { FALLBACK_EMOTION, PRESETS } from "./presets.js";
import { DEBUG, DEBUG_EMOTION, page } from "./dom.js";

/** @module Debug-Modus: `?debug[=emotion]` zeigt den Shader sofort mit Emotions-Leiste. */

/**
 * @param {string} emotion
 * @returns {boolean} ob der Shader läuft
 */
function debugShowShader(emotion) {
  // Score 1, damit Preset und Signatur-Parameter wie bei einer echten Klassifikation greifen.
  if (!showShader({ dominant: emotion, [emotion]: 1 })) return false;
  // Ohne Timeline bliebe die Maske auf 0 und der Shader unsichtbar.
  getShader().setParams({ masksEnabled: false });
  getVhs()?.setOptions({ backdrop: 1 });
  return true;
}

/**
 * @param {string} active
 * @returns {HTMLDivElement}
 */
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

  // Layout muss bleiben: der VHS-Effekt braucht die Inhaltsbreite für den Abgriff.
  page.style.opacity = "0";

  const emotion = DEBUG_EMOTION ?? FALLBACK_EMOTION;
  playEmotionMusic(emotion);

  if (debugShowShader(emotion)) {
    window.shader = getShader();
    document.body.append(createEmotionPicker(emotion));
  }
}
