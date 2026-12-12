import { gsap } from "gsap";
import { wireUp } from "button-sounds";
import {
  setMusicMuted,
  startAmbientNoise,
  stopAmbientNoise,
} from "./audio.js";
import { form, input, logo, skipButton, video, warning, warningButton } from "./dom.js";
import { FADE, VIDEO_FADE } from "./constants.js";

// --- Einstieg: Hinweis -> Video -> Formular ------------------------------
// Beim Besuch der Seite ist nur die Warnung zu sehen (CSS: .main ist
// display: none). Der Klick auf "Los gehts!" startet die Reihenfolge:
// Warnung raus, Video abspielen, danach das Eingabefeld einblenden. Alle
// Elemente liegen in #page und laufen damit durch den VHS-Capture.

/**
 * Spielt das Video von vorne ab und löst sich auf, wenn es zu Ende ist.
 * Der Aufruf kommt aus dem Klick auf "Los gehts!" – nur so darf das Video
 * hörbar starten. Wird die Wiedergabe mit Ton abgelehnt, läuft es stumm
 * weiter; scheitert auch das, geht der Einstieg ohne Video weiter.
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

    if (video.readyState >= 1) video.currentTime = 0; // sonst irgendwo in der Schleife

    video.addEventListener("ended", finish);
    video.addEventListener("error", finish);

    // Der Skip-Knopf liegt in #page und läuft damit durch denselben
    // VHS-Abgriff (inklusive niedrigerer Capture-Auflösung) wie das Video.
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

  // Musik bleibt bis zum Absenden stumm; das Rauschen weicht dem Video und
  // kommt danach zurück. Der Stopp-Fade ist kürzer als der Warnungs-Fade,
  // damit beim ersten Videobild schon Stille herrscht. Das Logo verschwindet
  // ebenfalls vor dem ersten Videobild.
  setMusicMuted(true, 0.6);
  stopAmbientNoise(0.4);
  if (logo) gsap.to(logo, { opacity: 0, duration: 0.4 });

  // 1. Hinweis rauszoomen – wie das Formular beim Abschicken.
  await gsap.to(warning, {
    opacity: 0,
    scale: 1.5,
    duration: 0.5,
    pointerEvents: "none", // während des Fades nicht mehr klickbar
  });
  warning.style.display = "none";

  // 2. Video abspielen. Wiedergabe und Einblenden laufen gleichzeitig,
  //    damit nicht 0.8 s lang ein Standbild zu sehen ist.
  if (video) {
    video.style.display = "block";
    const playback = playVideoToEnd();
    await gsap.to(video, { opacity: 1, duration: VIDEO_FADE });
    // `playVideoToEnd` löst am `ended`-Event auf – unabhängig davon, wie lang
    // das ausgetauschte Video ist. Erst danach kommt das Rauschen zurück.
    await playback;
    startAmbientNoise(FADE);
    await gsap.to(video, { opacity: 0, duration: VIDEO_FADE });
    video.style.display = "none";
  }

  // 3. Eingabe einblenden (weiterhin ohne Musik). Das Logo kommt mit ihr
  //    zurück, nachdem das Video vorbei ist.
  if (logo) gsap.to(logo, { opacity: 1, duration: 0.6 });
  form.style.display = "flex";
  await gsap.fromTo(form, { opacity: 0 }, { opacity: 1, duration: 0.6 });
  input?.focus();
}

/** "Los gehts!" verdrahten: Button-Sound und einmalig den Einstieg starten. */
export function initIntro() {
  wireUp(warningButton, "hi75-medium");
  warningButton?.addEventListener("click", revealForm, { once: true });
}
