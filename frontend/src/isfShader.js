// --- ISF-Shader als normaler WebGL2-Shader --------------------------------
//
// ISF (Interactive Shader Format) ist GLSL plus ein JSON-Header, der die
// Parameter beschreibt. Dieses Modul baut daraus ein gewöhnliches
// WebGL2-Programm:
//
//   ISF                       ->  hier
//   -------------------------------------------------------------------------
//   TIME                      ->  uniform float uTime
//   RENDERSIZE                ->  uniform vec2  uResolution
//   gl_FragColor              ->  out vec4 isf_out        (per #define)
//   isf_FragNormCoord         ->  Ableitung aus gl_FragCoord (per #define)
//   isf_vertShaderInit()      ->  Fullscreen-Quad im Vertex-Shader
//   INPUTS[] (JSON-Header)    ->  uniform <typ> <name>    (per setParams)
//
// Die Dateien in src/shaders bleiben die einzige Quelle der Wahrheit: Vite
// liefert sie mit `?raw` als Text, es wird nichts hierein kopiert.

import shaderFragment from "./shaders/shader1.frag?raw";
import shaderVertex from "./shaders/shader1.vert?raw";

// ISF-TYPE -> GLSL-Typ und Default, falls der Header keinen angibt.
const ISF_TYPES = {
  float: { glsl: "float", default: 0 },
  long: { glsl: "int", default: 0 },
  bool: { glsl: "bool", default: false },
  event: { glsl: "bool", default: false },
  point2D: { glsl: "vec2", default: [0, 0] },
  color: { glsl: "vec4", default: [0, 0, 0, 1] },
};

const PREAMBLE = `#version 300 es
precision highp float;
precision highp int;
`;

const HEADER_RE = /\/\*\s*(\{[\s\S]*?\})\s*\*\//;

/** ISF-Quelltext in JSON-Header und GLSL-Body trennen. */
export function parseIsf(source) {
  let header = null;
  const match = HEADER_RE.exec(source);
  if (match) {
    try {
      header = JSON.parse(match[1]);
    } catch (error) {
      console.warn("isfShader: ISF-Header ist kein gültiges JSON", error);
    }
  }

  const body = source
    .replace(HEADER_RE, "") // JSON ist kein GLSL
    .replace(/^\s*#version[^\n]*\n/, ""); // das #version setzen wir selbst

  return { header, body };
}

/** Fehlermeldungen des GLSL-Compilers auf Zeilen im zusammengebauten Text zeigen. */
function numberLines(source) {
  return source
    .split("\n")
    .map((line, index) => `${String(index + 1).padStart(3)} | ${line}`)
    .join("\n");
}

function compile(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "(kein Log)";
    gl.deleteShader(shader);
    throw new Error(
      `${label} nicht kompiliert:\n${log}\n\n${numberLines(source)}`,
    );
  }

  return shader;
}

/** Wert auf MIN/MAX des ISF-Inputs begrenzen, damit nichts weggeclamped wird. */
function clampToInput(input, value) {
  const { MIN, MAX } = input;
  const clampPart = (part, min, max) =>
    Math.min(max ?? Infinity, Math.max(min ?? -Infinity, part));

  if (Array.isArray(value)) {
    return value.map((part, index) =>
      clampPart(
        part,
        Array.isArray(MIN) ? MIN[index] : undefined,
        Array.isArray(MAX) ? MAX[index] : undefined,
      ),
    );
  }

  if (typeof value === "number") {
    return clampPart(
      value,
      typeof MIN === "number" ? MIN : undefined,
      typeof MAX === "number" ? MAX : undefined,
    );
  }

  return value;
}

/**
 * ISF-Shader auf einem Canvas rendern.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 * @param {string} [options.fragment] Fragment-Quelltext (Default: shader1.frag)
 * @param {string} [options.vertex] Vertex-Quelltext (Default: shader1.vert)
 * @param {object} [options.params] Startwerte für die ISF-INPUTS
 * @param {number} [options.maxPixels] Auflösungsdeckel (der Raymarch ist teuer)
 * @param {number} [options.maxPixelRatio] DPR-Deckel
 * @param {number} [options.fps] Frame-Deckel; 0 = jedes Frame (Raymarch ist teuer)
 * @param {(time: number) => void} [options.onFrame] nach jedem Frame
 */
export function createIsfShader(canvas, options = {}) {
  const {
    fragment = shaderFragment,
    vertex = shaderVertex,
    params: initialParams = {},
    maxPixels = 1_200_000,
    maxPixelRatio = 1,
    fps = 30,
    onFrame,
  } = options;

  const gl = canvas.getContext("webgl2", {
    alpha: false, // der Shader ist deckend
    depth: false,
    stencil: false,
    antialias: false,
    // Muss an bleiben, wenn der Canvas im HTML-in-Canvas-Inhalt des
    // VHS-Effekts liegt: der liest das Bild erst beim nächsten Paint.
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  if (!gl || gl.isContextLost()) throw new Error("WebGL2 ist nicht verfügbar.");

  // --- Quelltext zusammensetzen -------------------------------------------
  const { header, body } = parseIsf(fragment);
  const vertexBody =
    parseIsf(vertex).body.trim() || "void main () { isf_vertShaderInit(); }";

  const inputs = [];
  for (const input of header?.INPUTS ?? []) {
    if (!ISF_TYPES[input.TYPE]) {
      console.warn(
        `isfShader: ISF-TYPE "${input.TYPE}" wird nicht unterstützt (${input.NAME})`,
      );
      continue;
    }
    inputs.push(input);
  }

  const declarations = inputs
    .map((input) => `uniform ${ISF_TYPES[input.TYPE].glsl} ${input.NAME};`)
    .join("\n");

  // gl_FragColor/gl_FragData gibt es in GLSL ES 3.0 nicht mehr. Statt eines
  // #define auf den gl_-Namen (das nicht jeder Treiber akzeptiert) wird der Name
  // im Body umgeschrieben und hier als out deklariert.
  const glslBody = body.replace(/\bgl_Frag(Color|Data)\b/g, "isf_out");

  const fragmentSource = `${PREAMBLE}
uniform vec2 uResolution;
uniform float uTime;
${declarations}

in vec2 vUv;
out vec4 isf_out;

// ISF-Namen auf das abbilden, was WebGL2 ohnehin mitbringt.
#define RENDERSIZE uResolution
#define TIME uTime
#define isf_FragNormCoord vec2(gl_FragCoord.x / uResolution.x, 1.0 - gl_FragCoord.y / uResolution.y)
#define PI 3.141592653589793
#define TWOPI 6.283185307179586
#define HALFPI 1.5707963267948966

${glslBody}`;

  const vertexSource = `${PREAMBLE}
in vec2 aPos;
out vec2 vUv;

// In ISF ruft jeder Vertex-Shader das auf; hier baut es das Fullscreen-Quad.
void isf_vertShaderInit () {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}

${vertexBody}`;

  const vertexShader = compile(
    gl,
    gl.VERTEX_SHADER,
    vertexSource,
    "Vertex-Shader",
  );
  const fragmentShader = compile(
    gl,
    gl.FRAGMENT_SHADER,
    fragmentSource,
    "Fragment-Shader",
  );

  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(
      `Shader-Programm nicht gelinkt: ${gl.getProgramInfoLog(program)}`,
    );
  }

  const locations = {
    uResolution: gl.getUniformLocation(program, "uResolution"),
    uTime: gl.getUniformLocation(program, "uTime"),
  };
  for (const input of inputs) {
    locations[input.NAME] = gl.getUniformLocation(program, input.NAME);
  }

  // Ein Dreieck-Strip über den ganzen Screen, plus Attribut-Setup im VAO.
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const aPos = gl.getAttribLocation(program, "aPos");
  if (aPos >= 0) {
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  }
  gl.bindVertexArray(null);

  // --- Parameter ----------------------------------------------------------
  const params = {};
  for (const input of inputs) {
    params[input.NAME] = input.DEFAULT ?? ISF_TYPES[input.TYPE].default;
  }

  function writeParam(input, value) {
    const location = locations[input.NAME];
    switch (input.TYPE) {
      case "float":
        gl.uniform1f(location, value);
        break;
      case "long":
        gl.uniform1i(location, value | 0);
        break;
      case "bool":
      case "event":
        gl.uniform1i(location, value ? 1 : 0);
        break;
      case "point2D":
        gl.uniform2fv(location, value);
        break;
      case "color":
        gl.uniform4fv(location, value);
        break;
    }
  }

  function setParams(values) {
    for (const [name, value] of Object.entries(values)) {
      const input = inputs.find((candidate) => candidate.NAME === name);
      if (!input) {
        console.warn(
          `isfShader: Parameter "${name}" gibt es in diesem Shader nicht`,
        );
        continue;
      }
      params[name] = clampToInput(input, value);
    }
    return params;
  }

  // --- Zeichnen -----------------------------------------------------------
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function resize() {
    const limit = Math.max(
      1,
      Math.min(window.devicePixelRatio || 1, maxPixelRatio),
    );
    let width = Math.max(1, Math.round(canvas.clientWidth * limit));
    let height = Math.max(1, Math.round(canvas.clientHeight * limit));

    const pixels = width * height;
    if (pixels > maxPixels) {
      const scale = Math.sqrt(maxPixels / pixels);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  let time = 0;
  let raf = 0;
  let lastDraw = 0;
  let running = false;
  let wanted = false;
  let destroyed = false;
  const frameGap = fps > 0 ? 1000 / fps : 0;

  function render() {
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform2f(locations.uResolution, canvas.width, canvas.height);
    gl.uniform1f(locations.uTime, time);
    for (const input of inputs) {
      writeParam(input, params[input.NAME]);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);

    // Der Raymarch ist der teure Teil: über `fps` lässt sich die Rate deckeln,
    // ohne dass die Animation langsamer wird (die Zeit bleibt Wanduhr-Zeit).
    if (frameGap && now - lastDraw < frameGap - 0.5) return;

    const delta = lastDraw ? Math.min((now - lastDraw) / 1000, 1 / 30) : 0;
    lastDraw = now;
    time += delta;

    render();
    onFrame?.(time);
  }

  function start() {
    wanted = true;
    if (destroyed || running) return;

    if (motionQuery.matches) {
      // prefers-reduced-motion: ein statisches Bild statt einer Animation.
      resize();
      render();
      return;
    }

    running = true;
    lastDraw = 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    wanted = false;
    running = false;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function onMotionChange() {
    if (motionQuery.matches) {
      // Animation aus, aber der Shader bleibt sichtbar (statisches Bild).
      running = false;
      cancelAnimationFrame(raf);
      raf = 0;
      render();
    } else if (wanted) {
      start();
    }
  }
  motionQuery.addEventListener("change", onMotionChange);

  const observer = new ResizeObserver(() => {
    resize();
    // Nur weiterlaufen lassen, wenn der Shader auch laufen soll – ohne den
    // Check würde schon das erste Observe-Event der ResizeObserver den
    // Render-Loop starten, auch wenn der Shader noch unsichtbar ist.
    if (motionQuery.matches) {
      if (wanted) render();
    } else if (wanted && !running) {
      start();
    }
  });
  observer.observe(canvas);

  function destroy() {
    stop();
    destroyed = true;
    observer.disconnect();
    motionQuery.removeEventListener("change", onMotionChange);
    gl.deleteBuffer(quad);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
  }

  resize();
  setParams(initialParams);

  return {
    /** Aktuelle Werte aller ISF-INPUTS. */
    params,
    setParam(name, value) {
      return setParams({ [name]: value });
    },
    setParams,
    start,
    stop,
    resize,
    destroy,
    get running() {
      return running;
    },
  };
}
