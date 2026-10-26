#version 300 es

// aPos ist die Ecke des Fullscreen-Quads (-1..1, siehe shader.js).
in vec2 aPos;

void main() {
	gl_Position = vec4(aPos, 0.0, 1.0);
}