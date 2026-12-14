import { createShader } from "./shader.js";
import { shaderLayer } from "./dom.js";
import { flattenParams, presetParams } from "./presets.js";
import { getVhs } from "./vhs-effect.js";

/** @module Shader-Lebenszyklus; Canvas in `#c`, wird dem VHS-Effekt als Backdrop gereicht. */
let shader = null;
/** Flache Startwerte, z. B. `"lens.spread" -> 0.97`. */
let shaderDefaults = null;

/** @returns {ReturnType<typeof createShader>|null} null bis zur ersten Erstellung */
export function getShader() {
  return shader;
}

/**
 * Shader faul erstellen, Parameter setzen und starten.
 * @param {import("./classification.js").Classification|null} classification
 * @returns {boolean} ob der Shader läuft
 */
export function showShader(classification) {
  if (!shader) {
    try {
      // Erst hier erstellen: vorher kein WebGL-Kontext/GPU-Aufwand. Pixelratio niedrig, da der VHS-Effekt ohnehin skaliert und Korn/Scanlines überlagert.
      shader = createShader(shaderLayer, {
        maxPixelRatio: 0.5,
      });
    } catch (error) {
      console.error("Shader konnte nicht gestartet werden:", error);
      return false;
    }

    shaderDefaults = flattenParams(structuredClone(shader.params));
  }

  getVhs()?.setBackdrop?.(shader.canvas);
  shader.setParams(presetParams(classification, shaderDefaults));
  shader.start();
  return true;
}

/** Loop anhalten und Einblend-Maske auf 0 setzen. */
export function resetShader() {
  shader?.stop();
  shader?.setParams({ "masks.0.width": 0, "masks.0.height": 0 });
}
