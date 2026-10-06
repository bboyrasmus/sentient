// --- Canvas --------------------------------------------------------------
// Alles, was die Zeichenfläche selbst betrifft: Element, Kontext, Größe,
// Viewport und Hintergrundfarbe.

const canvas = document.querySelector("#c");
const gl = canvas.getContext("webgl2");

// canvas.width setzt die Puffergröße in Gerätepixeln — danach muss der
// Viewport neu gesetzt werden, sonst zeichnet WebGL in einen Teilbereich.
canvas.width = canvas.height = 400;
gl.viewport(0, 0, 400, 400);

// Einmal gesetzt, bleibt als Kontext-Zustand erhalten — gehört nicht in den Loop.
const BACKGROUND = [0.06, 0.07, 0.09];
gl.clearColor(...BACKGROUND, 1);

// --- Shader --------------------------------------------------------------
// `#version 300 es` muss die allererste Zeile sein, und der Fragment-Shader
// braucht eine explizite Präzision für float.

// Der Vertex-Shader reicht a_position.z als v_depth weiter. Der Wert landet
// bewusst nicht in gl_Position — er ist reine Information für den Fragment-
// Shader, kein Teil der Position.
const vertexSource = `#version 300 es
precision mediump float;
in vec3 a_position;
out float v_depth;
void main() {
  v_depth = a_position.z;
  gl_Position = vec4(a_position.xy, 0.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision mediump float;
in float v_depth;
uniform vec3 u_fogColor;
uniform float u_fogDensity;
out vec4 outColor;
void main() {
  vec3 base = vec3(1.0, 0.5, 0.2);

  // 1.0 = klar, 0.0 = vollständig in Nebel getaucht. Anders als linear
  // erreicht der Wert nie exakt 0 — Nebel endet nicht bei einer festen
  // Entfernung, er nimmt stetig zu.
  float fog = exp(-u_fogDensity * v_depth);

  outColor = vec4(mix(u_fogColor, base, fog), 1.0);
}`;

function createShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }

  return shader;
}

// --- Programm ------------------------------------------------------------
// Beide Shader kompilieren, linken, aktivieren.

const program = gl.createProgram();
gl.attachShader(program, createShader(gl.VERTEX_SHADER, vertexSource));
gl.attachShader(program, createShader(gl.FRAGMENT_SHADER, fragmentSource));
gl.linkProgram(program);
gl.useProgram(program);

// Die Nebelparameter ändern sich nicht pro Frame, also reicht einmal setzen.
const uFogColor = gl.getUniformLocation(program, "u_fogColor");
const uFogDensity = gl.getUniformLocation(program, "u_fogDensity");
// Wichtig: die Nebelfarbe muss dem clearColor entsprechen, sonst blenden die
// Fragmente in eine andere Farbe als den Hintergrund — das sieht man sofort.
gl.uniform3f(uFogColor, ...BACKGROUND);
// 1.4 ergibt bei z = 0.5 (der Basis) rund 50 % Nebel — optisch vergleichbar
// mit der linearen Variante vorher. Höherer Wert = dichterer Nebel.
gl.uniform1f(uFogDensity, 1.4);

// --- Geometrie -----------------------------------------------------------
// Drei Eckpunkte: x und y in Clip-Space (-1..1), z als Entfernung zur Kamera.
// Eckpunkt 0 ist nah (kein Nebel), die Basis liegt weiter hinten.

const vertices = new Float32Array([
  //  x     y     z
  0, 0.7, 0, //
  -0.7, -0.5, 0.5, //
  0.7, -0.5, 0.5, //
]);

// --- Buffer & Attribut ---------------------------------------------------
// Der Weg dieser Daten auf die GPU: Buffer anlegen, Daten hochladen, dem
// Shader sagen wo er sie findet.

const buffer = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
// DYNAMIC_DRAW: der Inhalt ändert sich laufend.
gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);

const position = gl.getAttribLocation(program, "a_position");
if (position < 0) {
  throw new Error("Attribut a_position nicht gefunden");
}
gl.enableVertexAttribArray(position);
// 3 Komponenten pro Vertex (x, y, z), ohne Zwischenraum, ab Offset 0.
gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);

// --- Eingabe -------------------------------------------------------------
// Ab hier läuft das Programm: Maus fangen und pro Frame zeichnen.

const mapNumRange = (num, inMin, inMax, outMin, outMax) =>
  ((num - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin;

// Eckpunkt 0 soll der Maus folgen — x und y liegen auf Index 0 und 1, z auf 2.
let pointerX = vertices[0];
let pointerY = vertices[1];

canvas.addEventListener("mousemove", (e) => {
  // offsetX/offsetY sind relativ zum Canvas — clientX/clientY wären relativ
  // zum Viewport und damit um die Header-Höhe verschoben.
  pointerX = mapNumRange(e.offsetX, 0, canvas.width, -1, 1);
  // Maus-Y läuft nach unten, Clip-Space-Y nach oben: outMin/outMax getauscht.
  pointerY = mapNumRange(e.offsetY, 0, canvas.height, 1, -1);
});

// --- Render-Loop ---------------------------------------------------------

function frame() {
  requestAnimationFrame(frame);

  // In das CPU-Array schreiben — nur x und y, z von Eckpunkt 0 bleibt 0.
  vertices[0] = pointerX;
  vertices[1] = pointerY;

  // … und nur die ersten zwei floats hochladen. Der Buffer ist noch aus dem
  // Setup gebunden — bufferSubData schreibt immer in den gerade gebundenen.
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, 2);

  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

requestAnimationFrame(frame);
