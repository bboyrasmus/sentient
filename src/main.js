import { createVHS, supportsHtmlInCanvas } from "./vhs.ts";

const page = document.querySelector("#page");
const source = document.querySelector("#vhs-source");
const output = document.querySelector("#vhs-output");
const form = document.getElementsByClassName("main")[0];

form.addEventListener("submit", (e) => {
  e.preventDefault();
  console.log(e);
  form.classList.add("dissolving");
});

if (supportsHtmlInCanvas()) {
  // Inhalt erst jetzt in den Canvas hängen – vorher wäre er Fallback-Content
  // und würde von keinem Canvas-fähigen Browser gerendert.
  source.appendChild(page);
  page.setAttribute("drawable", ""); // prepareHtmlInCanvas setzt das ohnehin

  const vhs = createVHS(
    { source, content: page, output },
    {
      speed: 0.05,
      wave: 1,
      jitter: 0.25,
      crease: 0.1,
      switching: 0.15,
      bloom: 0.4,
      aberration: 2,
      acBeat: 1,
      grain: 0.05,
      scanlines: 0.35,
      vignette: 0.25,
      barrel: 0,
      saturation: 1,
      exposure: 1,
    },
  );

  if (!vhs) {
    // WebGL fehlgeschlagen: Inhalt zurück in den Body, Overlay weg.
    document.body.insertBefore(page, document.body.firstChild);
    output.remove();
  }
} else {
  // Kein HTML-in-Canvas: normales Rendering, Overlay nicht nötig.
  output.remove();
}
