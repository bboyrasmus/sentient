import { gsap } from "gsap";
import { form, loading, narration } from "./dom.js";
import { EASE, FADE, NARRATION_FADE } from "./constants.js";

/**
 * @param {string} text
 * @param {number} holdSeconds Haltezeit in Sekunden
 * @returns {Promise<void>} löst nach dem Ausfaden auf
 */
export function showNarration(text, holdSeconds) {
  if (!narration || typeof text !== "string" || !text.trim()) {
    return Promise.resolve();
  }

  narration.textContent = text;

  return gsap
    .timeline({ defaults: { ease: EASE } })
    .fromTo(narration, { opacity: 0 }, { opacity: 1, duration: NARRATION_FADE })
    .to(narration, { opacity: 0, duration: NARRATION_FADE }, `+=${holdSeconds}`)
    .call(() => {
      narration.textContent = "";
    });
}

/** @returns {import("gsap").gsap.core.Timeline} */
export function fadeOutForm() {
  return gsap
    .timeline({ defaults: { ease: EASE } })
    .to(form, {
      opacity: 0,
      scale: 2,
      pointerEvents: "none",
      duration: FADE,
    })
    .set(form, { display: "none" });
}

// GSAP statt CSS-Keyframes, damit die Punkte im VHS-Abgriff ankommen. Timeline wird faul erstellt.
let loadingTimeline = null;

function getLoadingTimeline() {
  if (loadingTimeline) return loadingTimeline;

  const dots = [...(loading?.querySelectorAll("span") ?? [])];
  if (!dots.length) return null;

  const timeline = gsap.timeline({
    repeat: -1,
    repeatDelay: 0.5,
    paused: true,
  });

  dots.forEach((dot, index) => {
    const start = index * 0.2;
    timeline
      .fromTo(
        dot,
        { opacity: 0.15 },
        { opacity: 1, duration: 0.2, ease: "power1.inOut" },
        start,
      )
      .to(
        dot,
        { opacity: 0.15, duration: 0.2, ease: "power1.inOut" },
        start + 0.2,
      );
  });

  loadingTimeline = timeline;
  return loadingTimeline;
}

export function showLoading() {
  if (!loading) return;
  loading.style.display = "flex";
  gsap.to(loading, { opacity: 1, duration: 0.35, ease: EASE });
  getLoadingTimeline()?.play(0);
}

export function hideLoading() {
  if (!loading) return Promise.resolve();
  return gsap.to(loading, {
    opacity: 0,
    duration: 0.35,
    ease: EASE,
    onComplete: () => {
      loading.style.display = "none";
      loadingTimeline?.pause(0);
    },
  });
}
