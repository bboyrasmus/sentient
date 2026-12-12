import { resultReadout } from "./dom.js";

// --- API -------------------------------------------------------------------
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
export async function getClassification(message) {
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

// --- Anzeige der Klassifikation --------------------------------------------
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
export function showResult(result) {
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
