// --- DOM-Elemente ----------------------------------------------------------
// Alle Referenzen zur Seite an einem Ort. Die Elemente werden abgefragt,
// sobald dieses Modul geladen wird – das Skript im HTML steht am Ende des
// Body und läuft als Modul (deferred), der DOM ist dann vollständig da.

export const page = document.querySelector("#page");
export const source = document.querySelector("#vhs-source");
export const output = document.querySelector("#vhs-output");
export const form = document.querySelector("form.main");
export const input = document.querySelector("#input");
export const confirmButton = document.querySelector("#confirm");
export const volumeSlider = document.querySelector("#volume-slider");
export const volumeValue = document.querySelector("#volume-value");
export const shaderLayer = document.querySelector("#c");
export const resultReadout = document.querySelector("#result");
export const narration = document.querySelector("#narration");
export const loading = document.querySelector("#loading");
export const video = document.querySelector(".video");
export const skipButton = document.querySelector("#skip");
export const logo = document.querySelector(".logo");
export const warning = document.querySelector("#warning");
export const warningButton = warning?.querySelector("button");

// Debug-Modus: `?debug` bzw. `?debug=zorn` (siehe debug.js). Wird schon in
// main.js gebraucht, damit im Debug nur die Emotionsmusik statt des
// Grundrauschens läuft.
const query = new URLSearchParams(location.search);
export const DEBUG = query.has("debug");
export const DEBUG_EMOTION = query.get("debug") || null;
