import { wireUp } from "button-sounds";
import { initAudio } from "./audio.js";
import { confirmButton, DEBUG, input, skipButton } from "./dom.js";
import { initVolume } from "./volume.js";
import { initIntro } from "./intro.js";
import { initFlow } from "./flow.js";
import { initVHS } from "./vhs-effect.js";
import { initDebug } from "./debug.js";

/** @module Einstieg: verdrahtet Audio, Lautstärke, Intro, Ablauf, VHS-Effekt und Debug-Modus. */
wireUp(input, "hi75-medium");
wireUp(skipButton, "hi75-medium");
wireUp(confirmButton, "hi75-medium");

// Im Debug-Modus nur Emotionsmusik, kein Grundrauschen.
initAudio({ ambientNoise: !DEBUG });

initVolume();
initIntro();
initFlow();
initVHS();
initDebug();
