import { wireUp } from "button-sounds";
import { initAudio } from "./audio.js";
import { confirmButton, DEBUG, input, skipButton } from "./dom.js";
import { initVolume } from "./volume.js";
import { initIntro } from "./intro.js";
import { initFlow } from "./flow.js";
import { initVHS } from "./vhs-effect.js";
import { initDebug } from "./debug.js";

// --- Einstieg --------------------------------------------------------------
// main.js ist nur noch die Verdrahtung: Es startet Audio, Regler, Einstieg,
// Eingabe-Ablauf, VHS-Effekt und Debug-Modus in dieser Reihenfolge. Die
// eigentliche Logik liegt in den Modulen:
//   dom.js               Elemente und Debug-Query-Parameter
//   constants.js         Timing-Konstanten der Animationen
//   animation.js         Narration, Formular-Exit, Ladeanimation
//   intro.js             Warnung -> Video -> Formular
//   flow.js              Abschicken -> Shader-Ansicht -> zurück zur Eingabe
//   classification.js    /api/classify-Anfrage und Ergebnis-Anzeige
//   presets.js           Ein Preset je Emotion
//   shader-controller.js Shader-Lebenszyklus (faul beim ersten Abschicken)
//   vhs-effect.js        VHS-Effekt und Tastatur-Punch
//   volume.js            Lautstärke-Regler
//   debug.js             ?debug-Ansicht mit Emotions-Leiste

// --- Button Sounds einfügen ----------------------------------------------
// Sounds kommen von https://buttons.joshwcomeau.com/
wireUp(input, "hi75-medium");
wireUp(skipButton, "hi75-medium");
wireUp(confirmButton, "hi75-medium");

// --- Audio starten -------------------------------------------------------
// Auch im Debug-Modus, damit die Musik zur gewählten Emotion hörbar wird.
// Dort ohne Grundrauschen: es soll nur das Emotions-Preset laufen.
initAudio({ ambientNoise: !DEBUG });

initVolume();
initIntro();
initFlow();
initVHS();
initDebug();
