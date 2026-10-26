// --- WebGL2-Hintergrundshader ---------------------------------------------
//
// Rendert shader1.frag als Fullscreen-Quad auf einen Canvas. Die Dateien in
// src/shaders bleiben die einzige Quelle der Wahrheit: Vite liefert sie mit
// `?raw` als Text, es wird nichts hierein kopiert.
//
// Der Renderer pflegt selbst zwei Uniforms:
//   uTime        Sekunden seit start()
//   uResolution  Canvas-Größe in Pixeln
//
// Alle übrigen Uniforms kommen aus DEFAULTS bzw. setParams(). Der Uniform-Typ
// wird aus dem JS-Wert abgeleitet: number -> float, [x, y] -> vec2,
// [r, g, b, a] -> vec4. Die Namen müssen exakt den `uniform`-Deklarationen in
// shader1.frag entsprechen; unbekannte Namen werden verworfen und geloggt.

import shaderFragment from "./shaders/shader1.frag?raw";
import shaderVertex from "./shaders/shader1.vert?raw";

/** Startwerte der Shader-Parameter. */
const DEFAULTS = {
  mu: [25, 25],
  level1: 3.6,
  level2: 6,
  objectColorLight: [0.8392, 1.0, 0.9647, 1.0],
  objectColorDark: [0.2157, 0.2118, 0.2235, 1.0],
  backgroundColor: [0.0667, 0.0745, 0.0706, 1.0],
  center: 0.95,
  foci: 1.21,
};

/** Fehlermeldungen des GLSL-Compilers auf Zeilen im Quelltext zeigen. */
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

/** Einen JS-Wert als Uniform schreiben; der Typ ergibt sich aus dem Wert. */
function writeUniform(gl, location, value) {
  if (typeof value === "number") {
    gl.uniform1f(location, value);
    return;
  }

  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    switch (value.length) {
      case 2:
        gl.uniform2fv(location, value);
        return;
      case 3:
        gl.uniform3fv(location, value);
        return;
      case 4:
        gl.uniform4fv(location, value);
        return;
    }
  }

  throw new TypeError(
    `Shader-Parameter hat keinen Uniform-Typ: ${JSON.stringify(value)}`,
  );
}

/**
 * Shader auf einem Canvas rendern.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 * @param {string} [options.fragment] Fragment-Quelltext (Default: shader1.frag)
 * @param {string} [options.vertex] Vertex-Quelltext (Default: shader1.vert)
 * @param {object} [options.params] Startwerte für die Shader-Parameter
 * @param {number} [options.maxPixels] Auflösungsdeckel (der Raymarch ist teuer)
 * @param {number} [options.maxPixelRatio] DPR-Deckel
 * @param {number} [options.fps] Frame-Deckel; 0 = jedes Frame (Raymarch ist teuer)
 * @param {(time: number) => void} [options.onFrame] nach jedem Frame
 */
export function createShader(canvas, options = {}) {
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

  const vertexShader = compile(gl, gl.VERTEX_SHADER, vertex, "Vertex-Shader");
  const fragmentShader = compile(
    gl,
    gl.FRAGMENT_SHADER,
    fragment,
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

  const uTime = gl.getUniformLocation(program, "uTime");
  const uResolution = gl.getUniformLocation(program, "uResolution");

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
  /** Aktuelle Werte, Name -> Wert. */
  const params = {};
  /** Name -> WebGLUniformLocation (null, wenn es das Uniform nicht gibt). */
  const locations = new Map();

  function setParams(values) {
    for (const [name, value] of Object.entries(values)) {
      let location = locations.get(name);
      if (location === undefined) {
        location = gl.getUniformLocation(program, name) ?? null;
        locations.set(name, location);
        if (!location) {
          console.warn(`shader: Uniform "${name}" gibt es im Shader nicht`);
        }
      }
      if (!location) continue;
      params[name] = value;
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
    gl.uniform2f(uResolution, canvas.width, canvas.height);
    gl.uniform1f(uTime, time);
    for (const [name, value] of Object.entries(params)) {
      writeUniform(gl, locations.get(name), value);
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
  setParams({ ...DEFAULTS, ...initialParams });

  return {
    /** Aktuelle Werte aller Shader-Parameter. */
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
