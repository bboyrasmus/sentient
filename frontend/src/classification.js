import { resultReadout } from "./dom.js";

/**
 * Vollständige Antwort von `/api/classify`; `antwort` wird von `showResult` nicht angezeigt.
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
 * @returns {Promise<Classification|null>} null bei Fehler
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

    return await response.json();
  } catch (error) {
    console.error(error);
    return null;
  }
}

/** Angezeigte Scores (0–1); `antwort` bleibt außen vor. */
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
