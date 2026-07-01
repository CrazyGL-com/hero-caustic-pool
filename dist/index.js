import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import * as React from 'react';
import CrazyGLWrapper, { useContent, useHeroAnimationFrame, useHeroReady } from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';
/* ─────────────────────────────────────────────────────────────────────────
   Caustic Pool Light — animated caustic networks.

   Physics statement
     Caustics form when a wavy water surface focuses parallel sun light onto
     a flat floor. The light ray bundles converge along some lines and
     diverge along others, producing a bright net pattern that flickers as
     the surface waves move. We don't simulate ray bundles directly; the
     well-known visual approximation is N stacked sin-lattices raised to a
     high power, summed and FBM-WARPED so the pattern is non-repeating:

       lattice_n = pow(max(0, sin(p·k_n + t·ω_n) * sin(p·m_n + t·ψ_n)), N)
       caustics  = Σ lattice_n at warpedP = p + α · fbm(p)

   Algorithm
     - 3 stacked lattices at different frequencies + phase offsets.
     - Domain warp via 2-octave FBM (multi-step non-linear hash).
     - Pool floor colour gradient (deep → shallow) with caustic added.
     - Pointer parallax: cursor pans the pattern slowly.

   References
     - Inigo Quilez "domain warping" technique (iquilezles.org).
     - Skill catalog: never fract(sin) for noise; use multi-step hash.

   Coordinate spaces
     fragUV — aspect-corrected centred [-aspect/2..aspect/2] × [-0.5..0.5]
   ───────────────────────────────────────────────────────────────────────── */
const VERT = `#version 300 es
in vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2  u_resolution;
uniform float u_time;
uniform vec2  u_input;
uniform float u_inputActive;
uniform vec3  u_deep;
uniform vec3  u_shallow;
uniform vec3  u_caustic;
uniform float u_intensity;
uniform float u_scale;
uniform float u_speed;
uniform float u_warp;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}
float vNoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash21(i + vec2(0,0));
	float b = hash21(i + vec2(1,0));
	float c = hash21(i + vec2(0,1));
	float d = hash21(i + vec2(1,1));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
	float v = 0.0, a = 0.55;
	for (int i = 0; i < 3; i++) { v += a * vNoise(p); p = p * 2.05 + vec2(11.1, -7.7); a *= 0.5; }
	return v;
}

float lattice(vec2 p, vec2 k1, vec2 k2, float t1, float t2, float power) {
	float a = sin(dot(p, k1) + t1);
	float b = sin(dot(p, k2) + t2);
	return pow(max(0.0, a * b), power);
}

void main() {
	vec2 res = u_resolution;
	vec2 fragUV = (gl_FragCoord.xy - 0.5 * res) / min(res.x, res.y);

	float t = u_time * u_speed;

	// Pointer parallax shifts the pattern.
	vec2 pan = (u_inputActive > 0.5) ? (u_input - 0.5) * 0.6 : vec2(0.0);
	vec2 p = (fragUV + pan) * (6.0 * u_scale);

	// Domain warp — surface waves distort where each fragment "samples"
	// the underlying lattice. Warping is what kills the obvious sin-tile.
	vec2 q = p + vec2(fbm(p + vec2(0.0, t * 0.3)), fbm(p + vec2(t * 0.4, 11.0))) * u_warp;

	// Three lattices at different frequencies / phase / orientation.
	float c1 = lattice(q, vec2(1.0, 0.7), vec2(-0.6, 1.1), t * 0.9, t * 1.2, 12.0);
	float c2 = lattice(q + vec2(2.3, 0.0), vec2(1.4, -1.0), vec2(0.7, 1.5), t * 1.4, t * 0.7, 16.0);
	float c3 = lattice(q + vec2(0.0, 5.7), vec2(2.1, 1.3), vec2(-1.2, 0.9), t * 1.7, t * 1.1, 20.0);
	float caustic = (c1 + c2 + c3) * (1.0 / 3.0);

	// Floor colour: gradient from deep (top of frame, far away under
	// water) to shallow (bottom, closer to surface). Light scatters more
	// in the shallows, so the caustic appears brighter there too.
	float floorT = clamp(0.5 - fragUV.y, 0.0, 1.0);
	vec3 floorCol = mix(u_deep, u_shallow, floorT);

	// Caustic adds light multiplicatively too so dark deep stays dark
	// when caustics are absent there.
	vec3 col = floorCol + u_caustic * caustic * u_intensity * (0.5 + 0.6 * floorT);

	// Subtle horizontal "underwater" colour drift — simulating the ambient
	// light of being below the surface.
	col = mix(col, col * vec3(0.92, 0.98, 1.10), 0.5);

	// Vignette + grain.
	float r = length(fragUV);
	col *= 1.0 - smoothstep(0.6, 1.4, r) * 0.45;
	uvec2 g = uvec2(gl_FragCoord.xy) ^ uvec2(uint(u_time * 71.41));
	g = g * 1664525u + 1013904223u; g ^= (g >> 16u);
	col += (float(g.x & 0xFFu) / 255.0 - 0.5) * 0.012;

	outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
function parseHex(hex) {
    const h = hex.replace('#', '');
    const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(f, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function compile(gl, t, s) {
    const sh = gl.createShader(t);
    gl.shaderSource(sh, s);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error('[caustic-pool]', gl.getShaderInfoLog(sh));
        throw new Error('compile');
    }
    return sh;
}
function CausticPoolHero(props) {
    const { size, input, reducedMotion, deepColor = '#0d3a5e', shallowColor = '#28a4d8', causticColor = '#dff5ff', intensity = 1, scale = 1, speed = 0.5, warp = 1, } = props;
    const content = useContent(props);
    useHeroReady(props);
    const canvasRef = React.useRef(null);
    const glRef = React.useRef(null);
    const programRef = React.useRef(null);
    const uRef = React.useRef({});
    React.useEffect(() => {
        const c = canvasRef.current;
        if (!c)
            return;
        const gl = c.getContext('webgl2', { antialias: false, alpha: false });
        if (!gl)
            return;
        glRef.current = gl;
        try {
            const p = gl.createProgram();
            gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
            gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FRAG));
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS))
                throw new Error('link');
            programRef.current = p;
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            const loc = gl.getAttribLocation(p, 'a_position');
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
            for (const n of ['u_resolution', 'u_time', 'u_input', 'u_inputActive', 'u_deep', 'u_shallow', 'u_caustic', 'u_intensity', 'u_scale', 'u_speed', 'u_warp']) {
                uRef.current[n] = gl.getUniformLocation(p, n);
            }
            gl.useProgram(p);
        }
        catch { }
    }, []);
    React.useEffect(() => {
        const c = canvasRef.current, gl = glRef.current;
        if (!c || !gl)
            return;
        const dpr = Math.min(size.dpr, 2);
        const w = Math.max(1, Math.floor(size.width * dpr)), h = Math.max(1, Math.floor(size.height * dpr));
        if (c.width !== w)
            c.width = w;
        if (c.height !== h)
            c.height = h;
        gl.viewport(0, 0, w, h);
    }, [size.width, size.height, size.dpr]);
    const eff = reducedMotion ? 0 : speed;
    useHeroAnimationFrame(props.rootRef, ({ elapsed }) => {
        const gl = glRef.current, p = programRef.current, c = canvasRef.current;
        if (!gl || !p || !c)
            return;
        const u = uRef.current;
        const [dR, dG, dB] = parseHex(deepColor);
        const [sR, sG, sB] = parseHex(shallowColor);
        const [cR, cG, cB] = parseHex(causticColor);
        gl.uniform2f(u.u_resolution, c.width, c.height);
        gl.uniform1f(u.u_time, elapsed);
        gl.uniform2f(u.u_input, input.x, input.y);
        gl.uniform1f(u.u_inputActive, input.active ? 1 : 0);
        gl.uniform3f(u.u_deep, dR, dG, dB);
        gl.uniform3f(u.u_shallow, sR, sG, sB);
        gl.uniform3f(u.u_caustic, cR, cG, cB);
        gl.uniform1f(u.u_intensity, intensity);
        gl.uniform1f(u.u_scale, scale);
        gl.uniform1f(u.u_speed, eff);
        gl.uniform1f(u.u_warp, warp);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    return (_jsxs(_Fragment, { children: [_jsx("crazygl-stage", { style: { background: deepColor }, children: _jsx("canvas", { ref: canvasRef, className: "crazygl-caustic-canvas", "aria-hidden": "true" }) }), _jsx("crazygl-content", { children: content.node })] }));
}
export default function CausticPool(props) {
    return _jsx(CrazyGLWrapper, { hero: CausticPoolHero, metadata: metadata, ...props });
}
export { metadata };
