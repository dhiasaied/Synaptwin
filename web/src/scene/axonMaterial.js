// A nerve fibre drawn on the GPU: a tube around a cubic curve, with the bead-like sheath of a
// real axon, a bouton at the end and up to four travelling impulses. Moving an end point only
// changes a uniform, so nerves can follow the robot without rebuilding geometry.
import { BufferGeometry, Color, Float32BufferAttribute, ShaderMaterial, Vector3 } from 'three'
import { COLORS } from '../lib/palette.js'

export const MAX_PULSES = 4

export function axonGeometry(segments = 128, sides = 12) {
  const position = []  // (t along the fibre, angle around it); rings are denser at the bouton
  const index = []
  for (let i = 0; i <= segments; i++) {
    for (let j = 0; j <= sides; j++) position.push(1 - (1 - i / segments) ** 1.5, (j / sides) * Math.PI * 2, 0)
  }
  const row = sides + 1
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * row + j
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setIndex(index)
  return geometry
}

const vertexShader = /* glsl */ `
  uniform vec3 p0, p1, p2, p3;
  uniform float radius, beads, grow, bouton;
  uniform vec4 pulse;
  uniform vec3 tone0, tone1, tone2, tone3;
  varying vec3 vNormal, vView, vGlow;
  varying float vSheath;

  float bump(float t, float at, float width) { float d = (t - at) / width; return exp(-d * d); }

  void main() {
    float t = position.x * grow;
    float s = 1.0 - t;
    vec3 c = s*s*s*p0 + 3.0*s*s*t*p1 + 3.0*s*t*t*p2 + t*t*t*p3;
    vec3 d = normalize(3.0*s*s*(p1-p0) + 6.0*s*t*(p2-p1) + 3.0*t*t*(p3-p2) + vec3(1e-5));
    vec3 n = normalize(cross(d, vec3(0.31, 0.2, 0.93)));
    vec3 b = cross(d, n);

    vSheath = smoothstep(0.0, 0.42, abs(sin(3.14159 * beads * t)));
    vec4 w = vec4(bump(t, pulse.x, 0.035), bump(t, pulse.y, 0.035), bump(t, pulse.z, 0.035), bump(t, pulse.w, 0.035));
    float swell = max(max(w.x, w.y), max(w.z, w.w));
    vGlow = tone0*w.x + tone1*w.y + tone2*w.z + tone3*w.w;

    float r = radius * (0.5 + 0.5 * vSheath) * mix(1.0, 0.6, t);
    r += radius * 2.6 * exp(-t / 0.035);
    r += radius * bouton * bump(t, 0.985, 0.022);
    r += radius * 1.3 * swell;
    r *= smoothstep(grow, grow - 0.012, t) * step(0.001, grow);

    vec3 dir = cos(position.y) * n + sin(position.y) * b;
    vec4 view = modelViewMatrix * vec4(c + dir * r, 1.0);
    vNormal = normalMatrix * dir;
    vView = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 color, sheath;
  uniform vec2 fade;
  varying vec3 vNormal, vView, vGlow;
  varying float vSheath;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vView);
    float key = max(dot(n, normalize(vec3(0.35, 0.8, 0.5))), 0.0);
    float gloss = pow(max(dot(reflect(-normalize(vec3(0.35, 0.8, 0.5)), n), v), 0.0), 28.0);
    vec3 base = mix(color, sheath, vSheath);
    vec3 lit = base * (0.5 + 0.75 * key) + 0.16 * gloss;
    float g = clamp(max(max(vGlow.r, vGlow.g), vGlow.b) * 1.25, 0.0, 1.0);
    // Fibres that pass right in front of the camera fade out instead of blocking the view.
    float near = smoothstep(fade.x, fade.y, length(vView));
    gl_FragColor = vec4(mix(lit, vGlow * 1.1, g), near);
    #include <colorspace_fragment>
  }
`

export function axonMaterial({ radius = 0.01, beads = 12, bouton = 2.2, fade = [0, 0.01], color = '#8fa9a6', sheath = COLORS.pine } = {}) {
  const uniforms = {
    p0: { value: new Vector3() }, p1: { value: new Vector3() }, p2: { value: new Vector3() }, p3: { value: new Vector3() },
    radius: { value: radius }, beads: { value: beads }, bouton: { value: bouton }, grow: { value: 1 }, fade: { value: fade },
    pulse: { value: [-9, -9, -9, -9] },
    color: { value: new Color(color) }, sheath: { value: new Color(sheath) },
  }
  for (let i = 0; i < MAX_PULSES; i++) uniforms[`tone${i}`] = { value: new Color(COLORS.impulse) }
  return new ShaderMaterial({ transparent: true, uniforms, vertexShader, fragmentShader })
}
