import { createShader } from "./shader.js";
import { shaderLayer } from "./dom.js";
import { flattenParams, presetParams } from "./presets.js";
import { getVhs } from "./vhs-effect.js";

// --- Shader (Ebene hinter der UI, unter dem VHS-Effekt) ------------------
// `#c` ist der Container der Shader-Ebene. Den eigentlichen Canvas legt der
// Shader selbst hinein; er wird dem VHS-Effekt als Backdrop gereicht, sodass
// er mitverzerrt wird, statt daneben zu liegen.

let shader = null;
/** Startwerte der Shader-Parameter, flach: "lens.spread" -> 0.97. */
let shaderDefaults = null;

/** Aktuelle Shader-Instanz (null, bis sie beim ersten Abschicken entsteht). */
export function getShader() {
  return shader;
}

// @returns {boolean} ob der Shader läuft – createAppearTimeline() legt den
//   Hintergrund nur frei, wenn dort auch wirklich etwas ist.
export function showShader(classification) {
  if (!shader) {
    try {
      // Erst hier erzeugen: vor dem ersten Abschicken kostet der Shader
      // weder GPU-Zeit noch einen WebGL-Kontext.
      shader = createShader(shaderLayer, {
        // Der Shader deckt den ganzen Screen ab und wird vom VHS ohnehin
        // hochskaliert und von Grain/Scanlines überlagert – hohe Auflösung
        // kostet also nur. 0.5 hält ihn auf demselben Low-Fi-Niveau wie die
        // Capture-Auflösung der Seite.
        maxPixelRatio: 0.5,
      });
    } catch (error) {
      console.error("Shader konnte nicht gestartet werden:", error);
      return false;
    }

    // Startwerte merken: presetParams() setzt sie vor jedem Preset zurück.
    shaderDefaults = flattenParams(structuredClone(shader.params));
  }

  // Ab jetzt liest der VHS-Effekt den Shader-Canvas als Backdrop-Textur:
  // er läuft durch dieselbe Verzerrung wie die UI. Auch nach einem Rückweg
  // zur Eingabe wird der Backdrop hier wieder gesetzt.
  getVhs()?.setBackdrop?.(shader.canvas);

  // Parameter aus der Klassifikation setzen (Preset + Arousal -> speed)
  shader.setParams(presetParams(classification, shaderDefaults));

  shader.start(); // Loop läuft sofort

  // Das Erscheinen selbst (Hintergrund ausblenden, VHS-Backdrop hochziehen)
  // macht createAppearTimeline() in flow.js, nachdem die beiden Texte durch sind.
  return true;
}

/**
 * Shader-Loop anhalten und die Einblend-Maske wieder auf 0 setzen – der
 * Zustand, in dem der nächste Durchlauf startet (siehe returnToInput()).
 */
export function resetShader() {
  shader?.stop();
  shader?.setParams({ "masks.0.width": 0, "masks.0.height": 0 });
}
