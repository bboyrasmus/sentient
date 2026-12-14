import { gsap } from "gsap";
import { press, release } from "button-sounds";
import {
  playEmotionMusic,
  startAmbientNoise,
  stopAmbientNoise,
  stopEmotionMusic,
} from "./audio.js";
import {
  fadeOutForm,
  hideLoading,
  showLoading,
  showNarration,
} from "./animation.js";
import { getClassification, showResult } from "./classification.js";
import { getShader, resetShader, showShader } from "./shader-controller.js";
import { getVhs } from "./vhs-effect.js";
import { form, input, loading, narration, page, resultReadout } from "./dom.js";
import {
  EASE,
  FADE,
  LOADING_MIN_DURATION,
  NARRATION_ANSWER_HOLD,
  NARRATION_ANSWER_PAUSE,
  NARRATION_LEAD_IN,
  NARRATION_LEAD_IN_HOLD,
} from "./constants.js";

// --- Ablauf: Eingabe -> Antwort -> Shader-Ansicht -> zurück ----------------
// Der Submit-Durchlauf und der Rückweg verändern denselben Zustand (die
// laufenden Timelines, die Übergangswerte des Shaders, die Sperre gegen
// doppeltes Abschicken), darum liegt beides in diesem Modul.

// Übergangswerte der Shader-Ansicht, die GSAP über Proxy-Objekte animiert:
// VHS-Backdrop-Mix (0..1) und Shader-Maske (Breite/Höhe in Bildschirm-
// Einheiten). Sie liegen hier, damit der Rückweg zur Eingabe denselben
// Zustand zurücksetzen kann, den createAppearTimeline() aufbaut.
const vhsBackdrop = { mix: 0 };
const shaderMask = { width: 0, height: 0 };

let appearTimeline = null;
let shaderViewActive = false;
let returningToInput = false;
// Verhindert doppelte Anfragen, wenn während des Ladens erneut abgeschickt wird.
let submitting = false;

function createAppearTimeline({ withShader }) {
  const timeline = gsap.timeline({ defaults: { ease: EASE } });

  // 1. Shader wird angezeigt: nachdem das Formular ausgeblendet ist und die
  //    beiden Texte durchgelaufen sind.
  if (withShader) {
    timeline
      .to(page, { "--page-bg-opacity": 0, duration: FADE }, 0)
      .to(
        vhsBackdrop,
        {
          mix: 1,
          duration: FADE,
          onUpdate: () => getVhs()?.setOptions({ backdrop: vhsBackdrop.mix }),
        },
        0,
      )
      // Die Maske zieht von 0 auf 200 auf (200 = Länge der kurzen Bildkante):
      // der Shader wächst aus der Bildmitte heraus, statt hart umzuschalten.
      .to(
        shaderMask,
        {
          width: 200,
          height: 200,
          duration: 6,
          onUpdate: () =>
            getShader()?.setParams({
              "masks.0.width": shaderMask.width,
              "masks.0.height": shaderMask.height,
            }),
        },
        0,
      );
  }

  // 2. Klassifikationsergebnis wird angezeigt: mit Shader erst, wenn dieser
  //    voll da ist; ohne Shader sofort.
  timeline.to(
    resultReadout,
    { opacity: 0.85, duration: FADE },
    withShader ? FADE : 0,
  );

  return timeline;
}

// --- Rückweg zur Eingabe ---------------------------------------------------
// Enter auf dem Shader-Bildschirm führt zurück zur Eingabe. Dabei wird alles
// zurückgesetzt, was der Submit-Durchlauf verändert hat, damit der nächste
// Durchlauf wieder bei null beginnt.
function returnToInput() {
  if (!shaderViewActive || returningToInput) return;
  returningToInput = true;
  shaderViewActive = false;

  // Laufende Einblendung stoppen, sonst überschreibt sie den Reset.
  appearTimeline?.kill();
  appearTimeline = null;
  gsap.killTweensOf([form, resultReadout, narration, loading]);

  // Neue, leere Eingabe vorbereiten. Bis zum Ende der Animation bleibt das
  // Formular nicht klickbar, damit nicht mitten im Übergang abgeschickt wird.
  input.value = "";
  form.style.display = "flex";
  form.style.pointerEvents = "none";

  const timeline = gsap.timeline({
    defaults: { ease: EASE },
    onComplete: () => {
      // Shader-Loop anhalten und die Übergangswerte für den nächsten Aufruf
      // exakt auf den Startzustand setzen.
      resetShader();
      getVhs()?.setOptions({ backdrop: 0 });

      // Anzeigen der Shader-Ansicht leeren.
      resultReadout.replaceChildren();
      narration.textContent = "";

      form.style.pointerEvents = "";
      submitting = false;
      returningToInput = false;
      input.focus();
    },
  });

  timeline
    // Seitenhintergrund wieder einblenden, Shader-Backdrop und Maske abbauen.
    .to(page, { "--page-bg-opacity": 1, duration: FADE }, 0)
    .to(
      vhsBackdrop,
      {
        mix: 0,
        duration: FADE,
        onUpdate: () => getVhs()?.setOptions({ backdrop: vhsBackdrop.mix }),
      },
      0,
    )
    .to(
      shaderMask,
      {
        width: 0,
        height: 0,
        duration: FADE,
        onUpdate: () =>
          getShader()?.setParams({
            "masks.0.width": shaderMask.width,
            "masks.0.height": shaderMask.height,
          }),
      },
      0,
    )
    // Ergebnis und ggf. noch sichtbaren Text ausblenden.
    .to(resultReadout, { opacity: 0, duration: FADE }, 0)
    .to(narration, { opacity: 0, duration: FADE }, 0)
    // Formular wie beim ersten Mal einblenden.
    .fromTo(
      form,
      { opacity: 0, scale: 0.9 },
      { opacity: 1, scale: 1, duration: FADE },
      0.15,
    );

  // Klang wie vor dem Absenden: Emotionsmusik aus, Grundrauschen an.
  stopEmotionMusic(FADE);
  startAmbientNoise(FADE);
}

/**
 * Alle Eingabe-Listener verdrahten: Enter-Verhalten (Abschicken bzw. Rückweg),
 * Button-Sounds beim Tippen und der Submit-Durchlauf selbst.
 */
export function initFlow() {
  // Enter während der Shader-Ansicht führt zurück zur Eingabe. IME-Kompositionen
  // und Auto-Repeat beim Gedrückthalten nicht als Auslöser nehmen.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.repeat) return;
    if (!shaderViewActive) return;
    e.preventDefault();
    returnToInput();
  });

  // Buttonsounds beim Tippen
  input.addEventListener("keydown", () => press("hi75-medium"));
  input.addEventListener("keyup", () => release("hi75-medium"));

  // Enter schickt das Formular ab, statt einen Absatz einzufügen. Während einer
  // IME-Komposition (z. B. japanische Eingabe) nicht eingreifen.
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    form.requestSubmit();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submitting) return;
    submitting = true;

    const data = new FormData(form);
    const message = data.get("message");

    // Anfrage und Formular-Exit laufen parallel: Der Input reagiert sofort,
    // statt bis zur Server-Antwort stehen zu bleiben.
    const request = getClassification(message);

    // 1. Eingabefeld ausblenden.
    await fadeOutForm();

    // 2. Ladeanimation zeigen, bis die Antwort da ist – mindestens aber
    //    LOADING_MIN_DURATION, damit die Punkte nicht nur kurz aufblitzen.
    const minLoading = gsap.delayedCall(LOADING_MIN_DURATION, () => {});
    showLoading();

    const result = await request;
    await minLoading;
    await hideLoading();

    // 3. Die Antwort der KI und danach die Ankündigung des Shaders zeigen.
    if (result?.antwort) {
      await gsap.delayedCall(NARRATION_ANSWER_PAUSE, () => {});
      await showNarration(result.antwort, NARRATION_ANSWER_HOLD);
    }
    await showNarration(NARRATION_LEAD_IN, NARRATION_LEAD_IN_HOLD);

    // 4. Shader und Musik auf die klassifizierte Emotion einstellen, dann das
    //    Erscheinen animieren. Läuft der Shader nicht, bleibt der Hintergrund
    //    stehen – das Ergebnis bekommt trotzdem seine Animation.
    const shaderReady = showShader(result);
    showResult(result);
    playEmotionMusic(result?.dominant, result?.arousal);
    stopAmbientNoise(FADE);
    appearTimeline = createAppearTimeline({ withShader: shaderReady });
    appearTimeline.play();
    // Ab jetzt führt Enter zurück zur Eingabe (siehe returnToInput()).
    shaderViewActive = true;
  });
}
