import { Howler } from "howler";
import { getStoredVolume, setVolume, volumeToGain } from "./audio.js";
import { video, volumeSlider, volumeValue } from "./dom.js";

/**
 * Lautstärke auf Musik, Button-Sounds und Video anwenden.
 * @param {number} value 0–100
 */
function applyVolume(value) {
  if (volumeValue) volumeValue.textContent = String(Math.round(value));
  const gain = volumeToGain(value);
  setVolume(value);
  Howler.volume(gain);
  if (video) video.volume = gain;
}

/** Regler mit der gespeicherten Lautstärke vorbelegen und verdrahten. */
export function initVolume() {
  if (!volumeSlider) return;

  const initial = getStoredVolume();
  volumeSlider.value = String(initial);
  applyVolume(initial);

  volumeSlider.addEventListener("input", () =>
    applyVolume(Number(volumeSlider.value)),
  );

  volumeSlider.addEventListener("change", () =>
    setVolume(Number(volumeSlider.value)),
  );
}
