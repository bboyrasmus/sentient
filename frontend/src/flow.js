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

/** @module Ablauf Eingabe → Shader-Ansicht → zurück; Submit und Rückweg teilen sich denselben Zustand. */
// Animierte Übergangswerte (GSAP-Proxys): VHS-Backdrop-Mix und Shader-Maske.
const vhsBackdrop = { mix: 0 };
const shaderMask = { width: 0, height: 0 };

let appearTimeline = null;
let shaderViewActive = false;
let returningToInput = false;
let submitting = false;

/**
 * @param {{withShader: boolean}} args
 * @returns {import("gsap").gsap.core.Timeline}
 */
function createAppearTimeline({ withShader }) {
  const timeline = gsap.timeline({ defaults: { ease: EASE } });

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
      // Maske 0→200 (= kurze Bildkante): Shader wächst aus der Mitte heraus.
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

  timeline.to(
    resultReadout,
    { opacity: 0.85, duration: FADE },
    withShader ? FADE : 0,
  );

  return timeline;
}

/** Setzt den Zustand des Submit-Durchlaufs zurück. */
function returnToInput() {
  if (!shaderViewActive || returningToInput) return;
  returningToInput = true;
  shaderViewActive = false;

  appearTimeline?.kill();
  appearTimeline = null;
  gsap.killTweensOf([form, resultReadout, narration, loading]);

  input.value = "";
  form.style.display = "flex";
  form.style.pointerEvents = "none";

  const timeline = gsap.timeline({
    defaults: { ease: EASE },
    onComplete: () => {
      resetShader();
      getVhs()?.setOptions({ backdrop: 0 });
      resultReadout.replaceChildren();
      narration.textContent = "";

      form.style.pointerEvents = "";
      submitting = false;
      returningToInput = false;
      input.focus();
    },
  });

  timeline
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
    .to(resultReadout, { opacity: 0, duration: FADE }, 0)
    .to(narration, { opacity: 0, duration: FADE }, 0)
    .fromTo(
      form,
      { opacity: 0, scale: 0.9 },
      { opacity: 1, scale: 1, duration: FADE },
      0.15,
    );

  stopEmotionMusic(FADE);
  startAmbientNoise(FADE);
}

/** Verdrahtet Enter-Verhalten, Button-Sounds und den Submit-Durchlauf. */
export function initFlow() {
  // IME-Kompositionen und Auto-Repeat nicht als Enter werten.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.repeat) return;
    if (!shaderViewActive) return;
    e.preventDefault();
    returnToInput();
  });

  input.addEventListener("keydown", () => press("hi75-medium"));
  input.addEventListener("keyup", () => release("hi75-medium"));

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

    // Anfrage parallel zum Formular-Exit starten, damit die Eingabe sofort reagiert.
    const request = getClassification(message);

    await fadeOutForm();

    const minLoading = gsap.delayedCall(LOADING_MIN_DURATION, () => {});
    showLoading();

    const result = await request;
    await minLoading;
    await hideLoading();

    if (result?.antwort) {
      await gsap.delayedCall(NARRATION_ANSWER_PAUSE, () => {});
      await showNarration(result.antwort, NARRATION_ANSWER_HOLD);
    }
    await showNarration(NARRATION_LEAD_IN, NARRATION_LEAD_IN_HOLD);

    const shaderReady = showShader(result);
    showResult(result);
    playEmotionMusic(result?.dominant, result?.arousal);
    stopAmbientNoise(FADE);
    appearTimeline = createAppearTimeline({ withShader: shaderReady });
    appearTimeline.play();
    shaderViewActive = true;
  });
}
