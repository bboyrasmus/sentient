import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";
import {
  getStoredVolume,
  initAudio,
  playEmotionMusic,
  setMusicMuted,
  setVolume,
  startAmbientNoise,
  stopAmbientNoise,
  stopEmotionMusic,
  volumeToGain,
} from "./audio.js";
import { createShader } from "./shader.js";
import { gsap } from "gsap";
import { press, release, wireUp } from "button-sounds";
import { Howler } from "howler";

// Elemente
const page = document.querySelector("#page");
const source = document.querySelector("#vhs-source");
const output = document.querySelector("#vhs-output");
const form = document.querySelector("form.main");
const input = document.querySelector("#input");
const confirmButton = document.querySelector("#confirm");
const volumeSlider = document.querySelector("#volume-slider");
const volumeValue = document.querySelector("#volume-value");
const shaderLayer = document.querySelector("#c");
const resultReadout = document.querySelector("#result");
const narration = document.querySelector("#narration");
const loading = document.querySelector("#loading");
const video = document.querySelector(".video");
const skipButton = document.querySelector("#skip");
const logo = document.querySelector(".logo");

// Debug-Modus: `?debug` bzw. `?debug=zorn` (siehe unten). Wird schon hier
// gebraucht, damit im Debug nur die Emotionsmusik statt des Grundrauschens läuft.
const query = new URLSearchParams(location.search);
const DEBUG = query.has("debug");
const DEBUG_EMOTION = query.get("debug") || null;

// --- Button Sounds einfügen ----------------------------------------------
// Sounds kommen von https://buttons.joshwcomeau.com/
wireUp(input, "hi75-medium");
wireUp(skipButton, "hi75-medium");
wireUp(confirmButton, "hi75-medium");

// --- Animation (GSAP) ----------------------------------------------------
const FADE = 1.8;
const EASE = "power2.inOut";

const VIDEO_FADE = 0.8;

// Übergangswerte der Shader-Ansicht, die GSAP über Proxy-Objekte animiert:
// VHS-Backdrop-Mix (0..1) und Shader-Maske (Breite/Höhe in Bildschirm-
// Einheiten). Sie liegen auf Modulebene, damit der Rückweg zur Eingabe
// denselben Zustand zurücksetzen kann, den createAppearTimeline() aufbaut.
const vhsBackdrop = { mix: 0 };
const shaderMask = { width: 0, height: 0 };

// Die beiden Texte zwischen Eingabe und Shader. Beide haben eine eigene,
// feste Haltezeit; die Fades kommen jeweils obendrauf.
const NARRATION_FADE = 1;
// Mindestdauer der Ladeanimation. Sie übernimmt die Kunstpause vor der
// Antwort, zeigt dem User aber sichtbar, dass noch etwas passiert.
const LOADING_MIN_DURATION = 3;
// Kurze Pause zwischen Ladeanimation und Antwort.
const NARRATION_ANSWER_PAUSE = 2;
const NARRATION_ANSWER_HOLD = 8;
const NARRATION_LEAD_IN = "Lass mich dir was zeigen...";
const NARRATION_LEAD_IN_HOLD = 4;

/**
 * Blendet einen Text mittig ein, hält ihn für `holdSeconds` sichtbar und
 * blendet ihn wieder aus.
 *
 * @param {string} text
 * @param {number} holdSeconds feste Haltezeit in Sekunden
 * @returns {Promise} löst auf, wenn der Text vollständig ausgefadet ist
 */
function showNarration(text, holdSeconds) {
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

/** Zoomt das Eingabefeld raus und nimmt es aus dem Layout. */
function fadeOutForm() {
  return gsap
    .timeline({ defaults: { ease: EASE } })
    .to(form, {
      opacity: 0,
      scale: 2,
      pointerEvents: "none", // während des Fades nicht mehr klickbar
      duration: FADE,
    })
    .set(form, { display: "none" });
}

// --- Ladeanimation -------------------------------------------------------
// Drei Punkte, die während der API-Anfrage von links nach rechts aufblinken.
// GSAP statt CSS-Keyframes, damit jedes Style-Update als Änderung im
// abgegriffenen Inhalt ankommt und vom VHS-Effekt mitgenommen wird.
const loadingTimeline = (() => {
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

  return timeline;
})();

function showLoading() {
  if (!loading) return;
  loading.style.display = "flex";
  gsap.to(loading, { opacity: 1, duration: 0.35, ease: EASE });
  loadingTimeline?.play(0);
}

function hideLoading() {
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
          onUpdate: () => vhs?.setOptions({ backdrop: vhsBackdrop.mix }),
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
            shader?.setParams({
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

// --- Audio starten -------------------------------------------------------
// Auch im Debug-Modus, damit die Musik zur gewählten Emotion hörbar wird.
// Dort ohne Grundrauschen: es soll nur das Emotions-Preset laufen.
initAudio({ ambientNoise: !DEBUG });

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

if (volumeSlider) {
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

// --- Einstieg: Hinweis -> Video -> Formular ------------------------------
// Beim Besuch der Seite ist nur die Warnung zu sehen (CSS: .main ist
// display: none). Der Klick auf "Los gehts!" startet die Reihenfolge:
// Warnung raus, Video abspielen, danach das Eingabefeld einblenden. Alle
// Elemente liegen in #page und laufen damit durch den VHS-Capture.
const warning = document.querySelector("#warning");
const warningButton = warning?.querySelector("button");

wireUp(warningButton, "hi75-medium");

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

warningButton?.addEventListener("click", revealForm, { once: true });

// --- API -----------------------------------------------------------------
/**
 * Vollständige Antwort von /api/classify. Sie wird komplett empfangen und
 * zurückgegeben – inklusive "antwort". Nur die Anzeige (showResult) lässt
 * das Antwortfeld bewusst aus.
 *
 * @typedef {Object} Classification
 * @property {number} ekel
 * @property {number} freude
 * @property {number} angst
 * @property {number} liebe
 * @property {number} trauer
 * @property {number} zorn
 * @property {number} arousal
 * @property {string} antwort
 * @property {string} dominant
 */

/**
 * @param {string} message
 * @returns {Promise<Classification|null>}
 */
async function getClassification(message) {
  try {
    const response = await fetch("/api/classify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail);
    }

    // Unverändert zurückgeben, damit "antwort" im Frontend ankommt und dort
    // bei Bedarf genutzt werden kann. Angezeigt wird es nicht.
    return await response.json();
  } catch (error) {
    console.error(error);
    return null;
  }
}

// --- Anzeige der Klassifikation ------------------------------------------
// Empfangen wird die komplette Response (siehe Classification), angezeigt
// werden hier aber nur:
// - 7 Scores von 0 bis 1,
// - die dominante Emotion als String.
// "antwort" bleibt bewusst außen vor: showResult() greift nur auf die
// Schlüssel unten und "dominant" zu.
const RESULT_KEYS = [
  "ekel",
  "freude",
  "angst",
  "liebe",
  "trauer",
  "zorn",
  "arousal",
];

/**
 * @param {Classification|null} result
 */
function showResult(result) {
  if (!result) return;

  const entries = [
    ...RESULT_KEYS.map((key) => [key, result[key]]),
    ["dominant", result.dominant],
  ];

  resultReadout.replaceChildren(
    ...entries.map(([key, value]) => {
      const row = document.createElement("div");
      row.className = "result-row";
      if (key === "dominant") row.classList.add("result-dominant");

      const label = document.createElement("span");
      label.className = "result-key";
      label.textContent = key;

      const score = document.createElement("span");
      score.className = "result-value";
      score.textContent = value ?? "–"; // 0 ist ein gültiger Score

      row.append(label, score);
      return row;
    }),
  );
}

// --- Shader (Ebene hinter der UI, unter dem VHS-Effekt) ------------------
// `#c` ist der Container der Shader-Ebene. Den eigentlichen Canvas legt der
// Shader selbst hinein; er wird dem VHS-Effekt als Backdrop gereicht, sodass
// er mitverzerrt wird, statt daneben zu liegen.

// Ein Preset je Emotion
//
// colors: [color1, color2, color3] als Hex für die Palette
// params: beliebige Shader-Parameter aus BASE_SETTINGS (shader.js), auch
//         verschachtelt ({ lens: { spread: 0.4 } }). Was hier nicht steht,
//         behält den Startwert aus shader.js.
const PRESETS = {
  trauer: {
    colors: ["#D6FFF6", "#373639", "#111312"],
    params: {
      glow: 28,
      lightTravel: 30,
      saturation: 40,
      grainAmount: 38,
    },
  },
  zorn: {
    colors: ["#D80404", "#751F00", "#020402"],
    params: {
      glow: 90,
      wobble: 85,
      chromaSplit: 55,
      curve: "valley",
      curveDepth: 55,
      shading: 55,
    },
  },
  ekel: {
    colors: ["#45120C", "#646464", "#383609"],
    params: {
      glow: 50,
      grainAmount: 85,
      grainScale: 85,
      saturation: 70,
      softness: 35,
    },
  },
  freude: {
    colors: ["#62D84A", "#DAD34A", "#4BD5C2"],
    params: {
      glow: 50,
      wobble: 60,
      secondaryMotion: 55,
      lightTravel: 92,
      softness: 85,
      saturation: 88,
    },
  },
  angst: {
    colors: ["#A9A8A9", "#3D4D6F", "#263256"],
    params: {
      glow: 55,
      wobble: 78,
      chromaSplit: 48,
      grainAmount: 72,
      shading: 45,
    },
  },
  liebe: {
    colors: ["#C97B84", "#DF3629", "#7D2E68"],
    params: {
      glow: 68,
      form: "ring",
      formRound: 80,
      softness: 88,
      secondaryMotion: 26,
      saturation: 80,
    },
  },
  neutral: {
    colors: ["#AFAFAF", "#353535", "#505050"],
    params: {},
  },
};

/** Emotion, deren Preset greift, wenn /api/classify etwas Unbekanntes liefert. */
const FALLBACK_EMOTION = "neutral";

/** "#RRGGBB" -> [r, g, b] in 0..1; die Engine-Palette kennt kein Alpha. */
function hexToRgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ];
}

/**
 * Verschachtelte Objekte in Punkt-Pfade auflösen, weil setParams() so schreibt:
 * { lens: { spread: 0.4 } } -> { "lens.spread": 0.4 }.
 * Arrays bleiben ganz (customColors, masks).
 */
function flattenParams(source, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(source)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      flattenParams(value, path, out);
    } else {
      out[path] = value;
    }
  }
  return out;
}

/**
 * Aus einem Preset die Werte für setParams() bauen.
 *
 * Erst kommen die Startwerte des Shaders, dann das Preset: so bleibt kein Wert
 * des vorherigen Durchlaufs hängen (sonst würde z. B. das `glow` von "zorn"
 * beim nächsten Abschicken mit "liebe" weiterlaufen).
 */
function presetParams(emotion) {
  // Das Backend liefert die dominante Emotion großgeschrieben ("Freude");
  // die Preset-Schlüssel sind lowercase.
  const key = typeof emotion === "string" ? emotion.trim().toLowerCase() : "";
  const preset = PRESETS[key] ?? PRESETS[FALLBACK_EMOTION];
  const [color1, color2, color3] = preset.colors.map(hexToRgb);
  return {
    ...shaderDefaults,
    ...flattenParams(preset.params),
    // Die vierte Ecke der Engine-Palette bleibt immer neutral.
    customColors: [color1, color2, color3, [0.5, 0.5, 0.5]],
  };
}

let shader = null;
/** Startwerte der Shader-Parameter, flach: "lens.spread" -> 0.97. */
let shaderDefaults = null;

// @returns {boolean} ob der Shader läuft – createAppearTimeline() legt den
//   Hintergrund nur frei, wenn dort auch wirklich etwas ist.
function showShader(classification) {
  if (!shader) {
    try {
      // Erst hier erzeugen: vor dem ersten Abschicken kostet der Shader
      // weder GPU-Zeit noch einen WebGL-Kontext.
      shader = createShader(shaderLayer, {
        // Der Shader deckt den ganzen Screen ab und wird vom VHS ohnehin
        // hochskaliert und von Grain/Scanlines überlagert – hohe Auflösung
        // kostet also nur. 0.5 hält ihn auf demselben Low-Fi-Niveau wie die
        // Capture-Auflösung der Seite.
        maxPixelRatio: 0.5,
      });
    } catch (error) {
      console.error("Shader konnte nicht gestartet werden:", error);
      return false;
    }

    // Startwerte merken: presetParams() setzt sie vor jedem Preset zurück.
    shaderDefaults = flattenParams(structuredClone(shader.params));
  }

  // Ab jetzt liest der VHS-Effekt den Shader-Canvas als Backdrop-Textur:
  // er läuft durch dieselbe Verzerrung wie die UI. Auch nach einem Rückweg
  // zur Eingabe wird der Backdrop hier wieder gesetzt.
  vhs?.setBackdrop?.(shader.canvas);

  // Parameter des Presets setzen
  shader.setParams(presetParams(classification?.dominant));

  shader.start(); // Loop läuft sofort

  // Das Erscheinen selbst (Hintergrund ausblenden, VHS-Backdrop hochziehen)
  // macht createAppearTimeline(), nachdem die beiden Texte durch sind.
  return true;
}

// --- Rückweg zur Eingabe --------------------------------------------------
// Enter auf dem Shader-Bildschirm führt zurück zur Eingabe. Dabei wird alles
// zurückgesetzt, was der Submit-Durchlauf verändert hat, damit der nächste
// Durchlauf wieder bei null beginnt.
let appearTimeline = null;
let shaderViewActive = false;
let returningToInput = false;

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
      shader?.stop();
      shader?.setParams({ "masks.0.width": 0, "masks.0.height": 0 });
      vhs?.setOptions({ backdrop: 0 });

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
        onUpdate: () => vhs?.setOptions({ backdrop: vhsBackdrop.mix }),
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
          shader?.setParams({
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

// Enter während der Shader-Ansicht führt zurück zur Eingabe. IME-Kompositionen
// und Auto-Repeat beim Gedrückthalten nicht als Auslöser nehmen.
window.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing || e.repeat) return;
  if (!shaderViewActive) return;
  e.preventDefault();
  returnToInput();
});

// --- Event Listener --------------------------------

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

// Verhindert doppelte Anfragen, wenn während des Ladens erneut abgeschickt wird.
let submitting = false;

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
  playEmotionMusic(result?.dominant);
  stopAmbientNoise(FADE);
  appearTimeline = createAppearTimeline({ withShader: shaderReady });
  appearTimeline.play();
  // Ab jetzt führt Enter zurück zur Eingabe (siehe returnToInput()).
  shaderViewActive = true;
});

// --- VHS effect -------------------------------------
// Die Seite wird als niedrig aufgelöste Textur aufgenommen und vom VHS-Shader
// auf die Bildschirmauflösung hochskaliert. So bekommt die UI denselben weichen
// Low-Fi-Look wie das 960×540-Intro; Korn und Scanlines bleiben scharf.
// CAPTURE_SHORT_EDGE begrenzt die kürzere Bildschirmkante; 0 = volle Auflösung.
const CAPTURE_SHORT_EDGE = 560;

// Ruhezustand
const VHS_BASE = {
  maxCaptureShortEdge: CAPTURE_SHORT_EDGE, // 0 = volle Auflösung
  speed: 0.05,
  wave: 1,
  jitter: 0.15,
  crease: 0.1,
  switching: 0.15,
  bloom: 0.4,
  aberration: 2,
  acBeat: 1,
  grain: 0.05,
  scanlines: 0.2,
  vignette: 0.25,
  barrel: 0,
  saturation: 1,
  exposure: 1,
};

// Kurz nach Tastendruck
const VHS_KEY_PUNCH = {
  jitter: 3,
};

const VHS_PUNCH_MS = 60;
let vhs;
let punchTimer = null;

// Effekt für kurze Zeit nach Tastendruck
function punchVHS() {
  if (!vhs) return;

  vhs.setOptions(VHS_KEY_PUNCH);

  // jeder Tastendruck resettet den Timer
  clearTimeout(punchTimer);
  punchTimer = setTimeout(() => vhs.setOptions(VHS_BASE), VHS_PUNCH_MS);
}

if (supportsHtmlInCanvas()) {
  // Inhalt erst jetzt in den Canvas hängen – vorher wäre er Fallback-Content
  // und würde von keinem Canvas-fähigen Browser gerendert.
  source.appendChild(page);
  page.setAttribute("drawable", ""); // prepareHtmlInCanvas setzt das ohnehin

  vhs = createVHS({ source, content: page, output }, VHS_BASE);

  if (vhs) {
    input.addEventListener("keydown", punchVHS);
  } else {
    // WebGL fehlgeschlagen: Inhalt zurück in den Body – hinter dem
    // Shader-Canvas, damit die UI über der Shader-Ebene bleibt.
    document.body.insertBefore(page, source);
    output.remove();
  }
} else {
  // Kein HTML-in-Canvas: normales Rendering. Der VHS-Effekt braucht diese
  // experimentelle Browser-Funktion (CanvasRenderingContext2D.drawElementImage),
  // sonst gibt es keinen Seitenabgriff – und damit auch keinen Effekt auf dem
  // Shader. Deshalb hier deutlich sagen, warum nichts tape-t:
  console.warn(
    "VHS-Effekt aus: Dieser Browser kann HTML nicht in ein Canvas zeichnen " +
      "(experimentelles HTML-in-Canvas / CanvasDrawElement, in Chrome per " +
      "chrome://flags freischaltbar). Shader und UI laufen ungefiltert.",
  );
  output.remove();
}

// --- Debug-Modus ---------------------------------------------------------
// `?debug` zeigt den Shader sofort – ohne Warnung, Video und Formular – und
// blendet eine Leiste mit den Emotions-Presets ein; `?debug=zorn` startet
// direkt damit. Der Klick auf eine Emotion stellt Shader und Musik um.
// Gedacht zum Durchprobieren: Preset in PRESETS ändern, neu laden, Emotion
// anklicken.

/**
 * Preset anwenden und dabei überspringen, was sonst die Timeline macht
 * (Maske aufblenden, VHS-Backdrop hochziehen).
 *
 * @returns {boolean} ob der Shader läuft
 */
function debugShowShader(emotion) {
  if (!showShader({ dominant: emotion })) return false;
  // Ohne die Timeline bliebe die Einblend-Maske auf 0, der Shader wäre
  // unsichtbar. Im Debug-Modus stört sie ohnehin nur.
  shader.setParams({ masksEnabled: false });
  // VHS-Backdrop sofort voll, sonst bliebe der Shader hinter der Seite.
  vhs?.setOptions({ backdrop: 1 });
  return true;
}

/** Leiste mit einem Button je Preset; der aktive ist gedrückt. */
function createEmotionPicker(active) {
  const picker = document.createElement("div");
  picker.id = "shader-debug";
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", "Shader-Debug: dominante Emotion");

  const buttons = Object.keys(PRESETS).map((emotion) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = emotion;
    button.setAttribute("aria-pressed", String(emotion === active));
    button.addEventListener("click", () => {
      debugShowShader(emotion);
      playEmotionMusic(emotion);
      for (const other of buttons) {
        other.setAttribute("aria-pressed", String(other === button));
      }
    });
    return button;
  });

  picker.append(...buttons);
  return picker;
}

if (DEBUG) {
  // Nicht `display: none`: der VHS-Effekt braucht die Breite des Inhalts für
  // den Abgriff (contentMaxX), die Seite muss also Layout haben.
  page.style.opacity = "0";

  const emotion = DEBUG_EMOTION ?? FALLBACK_EMOTION;
  // Musik passend zur Start-Emotion vormerken; der erste Klick auf die Seite
  // gibt den AudioContext frei und startet sie.
  playEmotionMusic(emotion);

  if (debugShowShader(emotion)) {
    // Zum Ausprobieren in der Konsole: shader.setParams({ glow: 70 })
    window.shader = shader;
    document.body.append(createEmotionPicker(emotion));
  }
}
