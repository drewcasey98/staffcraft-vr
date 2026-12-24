import * as THREE from 'three';
import { airy } from './light';
import { SHINE, TILE, skins } from './atlas';
import type { Peaks } from './realm';

/**
 * The mountains. A peak is a cone broken up by ridged noise, so spurs run down
 * from the summit with gullies between them. What lies on it is worked out for
 * every pixel, the way it comes about on a real one: snow rests high up and
 * where the slope will hold it, forest climbs until it is too cold or too
 * steep, and everything else is bare rock in tilted layers.
 */
const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number, z: number) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t: number) => t * t * (3 - 2 * t), u = f(x - X), v = f(y - Y), w = f(z - Z), L = THREE.MathUtils.lerp;
  const row = (j: number, k: number) => L(hash(X, Y + j, Z + k), hash(X + 1, Y + j, Z + k), u);
  return L(L(row(0, 0), row(1, 0), v), L(row(0, 1), row(1, 1), v), w);
}
/** Sharp along the crests, round in the hollows: 0 to 1. */
function ridged(x: number, y: number, z: number, octaves: number) {
  let sum = 0, amp = 0.5, all = 0, last = 1;
  for (let i = 0; i < octaves; i++) {
    const n = (1 - Math.abs(noise(x, y, z) * 2 - 1)) ** 1.6;
    sum += n * amp * last; all += amp; last = 0.35 + 0.65 * n; amp *= 0.5; x = x * 2.07 + 17.3; y = y * 2.07 + 5.1; z = z * 2.07 + 9.7;
  }
  return sum / all;
}

export function peakGeometry(seed: number, baseR: number, height: number, wooded: boolean, lite: boolean) {
  const seg = Math.round((wooded ? 40 : 76) * (lite ? 0.62 : 1)), rows = Math.round((wooded ? 14 : 34) * (lite ? 0.62 : 1));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], S = seed * 13.7;
  const leanA = hash(seed, 1, 2) * 6.283, lean = baseR * 0.2 * hash(seed, 3, 4);
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i < seg; i++) {
      // each row is turned half a step, so the triangles do not line up into seams
      const a = ((i + (j % 2) * 0.5) / seg) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
      // spurs are drawn out down the slope, and there are more of them lower down
      const spur = ridged(cx * 1.55 + S, t * 0.7, cz * 1.55, 4), crag = ridged(cx * 3.4 * (1.1 - t) + S, t * 4.5 + 7, cz * 3.4 * (1.1 - t), 3);
      const body = Math.sin(Math.min(1, t * 1.12 + 0.1) * Math.PI) ** 0.7;
      const rad = j === rows ? 0 : baseR * ((1 - t) ** (wooded ? 0.72 : 1.02)) * (1 + (spur - 0.42) * (wooded ? 0.6 : 1.15) * body) * (1 + (crag - 0.4) * 0.22 * body);
      const y = height * (wooded ? Math.sin(t * 1.5708) ** 1.15 : t) * (j === rows ? 1 : 0.9 + 0.2 * spur) + (j === rows ? 0 : (crag - 0.4) * height * 0.05 * body) - 6;
      pos.push(cx * rad + Math.cos(leanA) * lean * t, y, cz * rad + Math.sin(leanA) * lean * t);
      uv.push(THREE.MathUtils.clamp(y / height, 0, 1), wooded ? 1 : 0);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const n = (i + 1) % seg, a = j * seg + i, b = j * seg + n, c = a + seg, d = b + seg;
    if (j % 2) idx.push(a, c, d, a, d, b); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const LOOK = {
  uForest: { value: new THREE.Color() }, uMeadow: { value: new THREE.Color() }, uRock: { value: new THREE.Color() }, uDark: { value: new THREE.Color() },
  uSnow: { value: new THREE.Color() }, uFar: { value: new THREE.Color() }, uLines: { value: new THREE.Vector2() },
};
/** Dresses every mountain for the map being played. */
export function dressPeaks(p: Peaks) {
  LOOK.uForest.value.set(p.forest); LOOK.uMeadow.value.set(p.meadow); LOOK.uRock.value.set(p.rock); LOOK.uDark.value.set(p.dark);
  LOOK.uSnow.value.set(p.snow); LOOK.uFar.value.set(p.haze); LOOK.uLines.value.set(p.snowLine, p.treeLine);
}

export function peakMaterial(detail: THREE.Texture, sun: THREE.Vector3) {
  const mat = new THREE.MeshLambertMaterial();
  mat.customProgramCacheKey = () => 'peaks';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, LOOK, { uCloud: { value: detail }, uPeakSun: { value: sun }, uAtlas: skins.uAtlas, uRelief: skins.uRelief, uWet: skins.uWet, uFine: skins.uFine });
    shader.vertexShader = 'varying vec3 vAt; varying vec2 vPeak; varying vec3 vPeakN;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vAt = position; vPeak = uv; vPeakN = normal;');
    shader.fragmentShader = /* glsl */ `#define GLOSSY
      precision highp sampler2DArray;
      uniform sampler2DArray uAtlas; uniform sampler2DArray uRelief; uniform float uWet; uniform float uFine; float gloss = 0.0;
      uniform sampler2D uCloud; uniform vec3 uForest, uMeadow, uRock, uDark, uSnow, uFar, uPeakSun; uniform vec2 uLines;
      varying vec3 vAt; varying vec2 vPeak; varying vec3 vPeakN;
      vec3 peakBump = vec3(0.0);
      ` + shader.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 pN = normalize(vPeakN), pA = abs(pN);
        // everything is laid on from the side the slope faces most, so nothing smears down a cliff
        vec3 pU, pV; vec2 pP;
        if (pA.x > pA.z) { pP = vAt.zy; pU = vec3(0.0, 0.0, 1.0); } else { pP = vAt.xy; pU = vec3(1.0, 0.0, 0.0); }
        pV = vec3(0.0, 1.0, 0.0);
        float wood = vPeak.y;
        float big = texture2D(uCloud, vAt.xz * 0.0021 + 0.13).g, mid = texture2D(uCloud, pP * 0.0085).g, fine = texture2D(uCloud, pP * 0.031 + 0.4).g, grit = texture2D(uCloud, pP * 0.11).r;
        // the carving, large and small
        vec4 c1 = texture(uRelief, vec3(pP / 95.0, ${TILE.crag}.0)), c2 = texture(uRelief, vec3(pP / 27.0 + 0.3, ${TILE.crag}.0));
        vec2 cut = (c1.rg - 0.502) * 2.4 + (c2.rg - 0.502) * 1.5;
        peakBump = pU * cut.x + pV * cut.y;
        float up = normalize(pN - peakBump * 0.55).y;
        // rock: layers a few metres thick, tilted, some of them pale and some dark
        float bed = pP.y * 0.085 + pP.x * 0.021 + mid * 3.2 + big * 5.0;
        float layer = texture2D(uCloud, vec2(bed * 0.12, 0.37)).g * 0.65 + texture2D(uCloud, vec2(bed * 0.47, 0.71)).g * 0.35;
        vec3 rockC = mix(uDark, uRock, smoothstep(0.32, 0.68, layer)) * (0.55 + 0.42 * c1.b + 0.34 * c2.b) * (0.86 + 0.28 * grit);
        rockC = mix(rockC, rockC * vec3(1.16, 0.98, 0.8), smoothstep(0.5, 0.75, fine) * 0.6);
        // scree gathers where the rock lies back a little
        rockC = mix(rockC, uRock * (0.62 + 0.3 * grit), smoothstep(0.5, 0.72, up) * 0.55);
        // forest: dark, and mottled like the tops of many trees, with clearings
        float tops = texture2D(uCloud, vAt.xz * 0.052).g, tops2 = texture2D(uCloud, vAt.xz * 0.19 + 0.2).r;
        vec3 woodC = uForest * (0.45 + 0.75 * smoothstep(0.3, 0.72, tops * 0.6 + tops2 * 0.4));
        woodC = mix(woodC, uMeadow * (0.75 + 0.35 * grit), smoothstep(0.52, 0.66, mid * 0.6 + big * 0.4) * 0.85);
        float line = mix(uLines.y, 0.86, wood), climb = vPeak.x + (mid - 0.5) * 0.26 + (fine - 0.5) * 0.1;
        float green = (1.0 - smoothstep(line - 0.05, line + 0.07, climb)) * smoothstep(0.3, 0.46, up + (fine - 0.5) * 0.24);
        vec3 pc = mix(rockC, woodC, green);
        peakBump *= 1.0 - 0.6 * green;
        // snow: from its line up, thicker the higher, never on what is too steep to hold it
        float snowAt = mix(uLines.x, uLines.x * 3.6, wood), over = vPeak.x + (mid - 0.5) * 0.2 + (fine - 0.5) * 0.09 - snowAt;
        float hold = up + (fine - 0.5) * 0.3 + (c2.b - 0.5) * 0.2 + clamp(over, 0.0, 0.4) * 0.35;
        float white = smoothstep(-0.03, 0.06, over) * smoothstep(0.4, 0.52, hold);
        // tongues of it lie in the gullies further down
        white = max(white, smoothstep(-0.24, 0.0, over) * smoothstep(0.62, 0.72, hold) * 0.9);
        pc = mix(pc, uSnow * (0.86 + 0.14 * fine), white);
        peakBump *= 1.0 - 0.62 * white;
        gloss = 0.12 * white;
        // far away things take on the colour of the air, most of all at their feet
        float air = mix(0.2 + 0.26 * (1.0 - vPeak.x), 0.13, wood);
        diffuseColor.rgb = mix(pc, uFar, air);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        normal = normalize(normal - (viewMatrix * vec4(peakBump * 0.85, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', SHINE)
      .replace('#include <opaque_fragment>', /* glsl */ `
        // snow and rock in shade are lit by the blue of the sky
        float pSun = dot(normal, normalize((viewMatrix * vec4(uPeakSun, 0.0)).xyz));
        outgoingLight *= mix(vec3(0.76, 0.9, 1.2), vec3(1.07, 1.01, 0.9), smoothstep(-0.25, 0.5, pSun));
        #include <opaque_fragment>`);
  };
  return airy(mat);
}
