import { gsap } from "gsap";
import { wireUp } from "button-sounds";
import { setMusicMuted, startAmbientNoise, stopAmbientNoise } from "./audio.js";
import {
  form,
  input,
  logo,
  skipButton,
  video,
  warning,
  warningButton,
} from "./dom.js";
import { FADE, VIDEO_FADE } from "./constants.js";

/**
 * Spielt das Video ab und löst bei Ende, Fehler oder Skip auf.
 * @returns {Promise<void>}
 */
function playVideoToEnd() {
  if (!video) return Promise.resolve();

  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      video.removeEventListener("ended", finish);
      video.removeEventListener("error", finish);
      skipButton?.removeEventListener("click", skip);
      if (skipButton) skipButton.style.display = "none";
      resolve();
    };

    const skip = () => {
      video.pause();
      finish();
    };

    if (video.readyState >= 1) video.currentTime = 0;

    video.addEventListener("ended", finish);
    video.addEventListener("error", finish);

    if (skipButton) {
      skipButton.style.display = "block";
      skipButton.addEventListener("click", skip);
    }

    video.muted = false;
    video.play().catch(() => {
      video.muted = true;
      video.play().catch(finish);
    });
  });
}

async function revealForm() {
  if (!warning || !form) return;

  // Musik und Rauschen vor dem ersten Videobild ausblenden.
  setMusicMuted(true, 0.6);
  stopAmbientNoise(0.4);
  if (logo) gsap.to(logo, { opacity: 0, duration: 0.4 });

  await gsap.to(warning, {
    opacity: 0,
    scale: 1.5,
    duration: 0.5,
    pointerEvents: "none",
  });
  warning.style.display = "none";

  if (video) {
    video.style.display = "block";
    const playback = playVideoToEnd();
    await gsap.to(video, { opacity: 1, duration: VIDEO_FADE });
    await playback;
    startAmbientNoise(FADE);
    await gsap.to(video, { opacity: 0, duration: VIDEO_FADE });
    video.style.display = "none";
  }

  if (logo) gsap.to(logo, { opacity: 1, duration: 0.6 });
  form.style.display = "flex";
  await gsap.fromTo(form, { opacity: 0 }, { opacity: 1, duration: 0.6 });
  input?.focus();
}

/** Verdrahtet den Start-Button des Einstiegs. */
export function initIntro() {
  wireUp(warningButton, "hi75-medium");
  warningButton?.addEventListener("click", revealForm, { once: true });
}
