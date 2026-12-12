import { Howler } from "howler";
import { getStoredVolume, setVolume, volumeToGain } from "./audio.js";
import { video, volumeSlider, volumeValue } from "./dom.js";

// --- Lautstärke-Regler ---------------------------------------------------
// Der Regler ist der Master für alles Hörbare: Musik (Tone-Bus in audio.js),
// Button-Sounds (Howler) und Video. `video.volume` ist ein linearer Faktor
// 0..1 – deshalb dieselbe Kurve wie der Master-Bus, sonst fühlt sich der
// Regler beim Video anders an. 0 heißt Stille, `video.muted` muss hier also
// nie gesetzt werden.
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

  // Zusätzlich beim Loslassen/Tastatur-Ende sichern.
  volumeSlider.addEventListener("change", () =>
    setVolume(Number(volumeSlider.value)),
  );
}
