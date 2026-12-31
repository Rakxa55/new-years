import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

const small = innerWidth < 700,
  N = small ? 2600 : 6200,
  COL = [0xf5d68a, 0xfff8e7, 0xc83e54, 0xe87b8a, 0xffd27a];

const R = new T.WebGLRenderer({ antialias: true });
R.toneMapping = T.ACESFilmicToneMapping;
R.toneMappingExposure = 0.80;
R.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.prepend(R.domElement);

const S = new T.Scene();
S.background = new T.Color(0x050203);
const cam = new T.PerspectiveCamera(55, 1, 0.1, 200);
const V = (x, y, z) => new T.Vector3(x, y, z),
  rnd = (a, b) => a + Math.random() * (b - a);

// Subtle twinkling starfield
const starCount = small ? 260 : 520;
const starPos = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i++) {
  starPos[i * 3] = rnd(-34, 34);
  starPos[i * 3 + 1] = rnd(-4, 22);
  starPos[i * 3 + 2] = rnd(-34, -18);
}
const starGeo = new T.BufferGeometry();
starGeo.setAttribute("position", new T.BufferAttribute(starPos, 3));
const stars = new T.Points(
  starGeo,
  new T.PointsMaterial({
    color: 0xfff4df,
    size: 0.09,
    transparent: true,
    opacity: 0.58,
    blending: T.AdditiveBlending,
    depthWrite: false,
  }),
);
S.add(stars);

// === City Skyline (Dense Manhattan Silhouette + Central Iconic Spire) ===
const WATER_Y = -7.6;
const SKYLINE_W = 86;
const SKYLINE_Z = -22;

function createBuildingTexture(baseColor, cols, rows, litProb, seedOffset, brighten = 1) {
  const cw = Math.max(64, cols * 14);
  const ch = Math.max(96, rows * 14);
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const g = c.getContext("2d");
  g.fillStyle = baseColor;
  g.fillRect(0, 0, cw, ch);

  const grad = g.createLinearGradient(0, 0, cw, 0);
  grad.addColorStop(0, "rgba(255,220,165,0.08)");
  grad.addColorStop(0.5, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.28)");
  g.fillStyle = grad;
  g.fillRect(0, 0, cw, ch);

  const winColors = ["#fff6dc", "#f6d88e", "#ebb35f", "#ffd98c", "#d88d48", "#fff0c4"];
  const padX = Math.floor(cw / cols);
  const padY = Math.floor(ch / rows);

  let s = seedOffset * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  // Warm base street glow along bottom edge
  const baseGlow = g.createLinearGradient(0, ch, 0, ch * 0.8);
  baseGlow.addColorStop(0, "rgba(255, 206, 120, 0.55)");
  baseGlow.addColorStop(1, "rgba(255, 206, 120, 0)");
  g.fillStyle = baseGlow;
  g.fillRect(0, ch * 0.8, cw, ch * 0.2);

  for (let r = 1; r < rows - 1; r++) {
    const bandBoost = rand() > 0.68 ? 0.32 : 0;
    const isTopFloor = r <= 2;
    for (let col = 1; col < cols - 1; col++) {
      const p = isTopFloor ? litProb + 0.35 : litProb + bandBoost;
      if (rand() < p) {
        const wc = winColors[Math.floor(Math.pow(rand(), 1.35) * winColors.length)];
        g.globalAlpha = Math.min(1, (0.58 + rand() * 0.42) * brighten);
        g.fillStyle = wc;
        const wx = col * padX + 2;
        const wy = r * padY + 2;
        const ww = Math.max(3, padX - 4);
        const wh = Math.max(3, padY - 5);
        g.fillRect(wx, wy, ww, wh);
      } else {
        g.globalAlpha = 0.22;
        g.fillStyle = "#100806";
        g.fillRect(col * padX + 2, r * padY + 2, Math.max(3, padX - 4), Math.max(3, padY - 5));
      }
    }
  }
  g.globalAlpha = 1;
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.minFilter = T.LinearFilter;
  return { tex, canvas: c };
}

// Offscreen canvas for silky vertical water reflection
const reflCanvas = document.createElement("canvas");
reflCanvas.width = 512;
reflCanvas.height = 160;
const reflCtx = reflCanvas.getContext("2d");
reflCtx.fillStyle = "#060302";
reflCtx.fillRect(0, 0, reflCanvas.width, reflCanvas.height);

const layers = [
  { z: -26, color: "#120c09", stepMin: 2.0, stepMax: 3.1, hMin: 4.0, hMax: 8.8, lit: 0.28, alpha: 0.55, br: 0.78 },
  { z: -24, color: "#160d09", stepMin: 1.5, stepMax: 2.5, hMin: 2.8, hMax: 7.4, lit: 0.36, alpha: 0.80, br: 0.95 },
  { z: -22, color: "#1b100b", stepMin: 1.2, stepMax: 2.2, hMin: 1.8, hMax: 6.1, lit: 0.44, alpha: 1.0, br: 1.12 },
];

let bIdx = 0;
function addBuilding(cx, bw, bh, z, color, lit, alpha, br) {
  const cols = Math.max(4, Math.floor(bw * 4.4));
  const rows = Math.max(6, Math.floor(bh * 4.1));
  const { tex, canvas: bCanvas } = createBuildingTexture(color, cols, rows, lit, ++bIdx, br);
  const mesh = new T.Mesh(
    new T.BoxGeometry(bw, bh, 1.0),
    new T.MeshBasicMaterial({ map: tex }),
  );
  mesh.position.set(cx, WATER_Y + bh / 2, z);
  S.add(mesh);

  // Paint inverted reflection column
  const x = cx - bw / 2;
  const u0 = (x + SKYLINE_W / 2) / SKYLINE_W;
  const rx = u0 * reflCanvas.width;
  const rw = Math.max(2, (bw / SKYLINE_W) * reflCanvas.width);
  const rh = Math.min(reflCanvas.height, (bh / 9.2) * reflCanvas.height);

  reflCtx.save();
  reflCtx.globalAlpha = alpha * 0.72;
  reflCtx.filter = "blur(2.2px)";
  reflCtx.translate(rx, 0);
  reflCtx.scale(1, -1);
  reflCtx.drawImage(bCanvas, 0, -rh, rw, rh);
  reflCtx.restore();
}

for (const layer of layers) {
  for (let x = -SKYLINE_W / 2; x < SKYLINE_W / 2; ) {
    const bw = rnd(layer.stepMin, layer.stepMax);
    const bh = rnd(layer.hMin, layer.hMax);
    const gap = rnd(-0.3, 0.2);
    const cx = x + bw / 2;
    addBuilding(cx, bw, bh, layer.z, layer.color, layer.lit, layer.alpha, layer.br);

    // Occasional bright rooftop crown / spire
    if (bh > 5.2 && Math.random() > 0.58) {
      const spireH = rnd(0.9, 2.0);
      const spire = new T.Mesh(
        new T.CylinderGeometry(0.03, 0.14, spireH, 6),
        new T.MeshBasicMaterial({ color: 0xffe4aa }),
      );
      spire.position.set(cx, WATER_Y + bh + spireH / 2, layer.z);
      S.add(spire);
    }
    x += bw + gap;
  }
}

// Iconic glowing center tower (like reference skyline)
addBuilding(0, 2.1, 7.6, -22.2, "#1c120b", 0.58, 1.0, 1.25);
const centerCrown = new T.Mesh(
  new T.BoxGeometry(1.35, 1.1, 1.02),
  new T.MeshBasicMaterial({ color: 0xffe7ad }),
);
centerCrown.position.set(0, WATER_Y + 8.15, -22.2);
S.add(centerCrown);
const centerSpire = new T.Mesh(
  new T.CylinderGeometry(0.035, 0.24, 2.6, 8),
  new T.MeshBasicMaterial({ color: 0xfff5d8 }),
);
centerSpire.position.set(0, WATER_Y + 9.95, -22.2);
S.add(centerSpire);

// Soft golden shoreline ribbon sitting directly on top of water
const shoreGlowCanvas = document.createElement("canvas");
shoreGlowCanvas.width = 512;
shoreGlowCanvas.height = 16;
const sg = shoreGlowCanvas.getContext("2d");
const sGrad = sg.createLinearGradient(0, 0, 0, 16);
sGrad.addColorStop(0, "rgba(255,220,145,0)");
sGrad.addColorStop(0.5, "rgba(255,220,145,0.68)");
sGrad.addColorStop(1, "rgba(255,200,110,0.08)");
sg.fillStyle = sGrad;
sg.fillRect(0, 0, 512, 16);
const shoreGlowTex = new T.CanvasTexture(shoreGlowCanvas);
const shoreRibbon = new T.Mesh(
  new T.PlaneGeometry(SKYLINE_W, 0.9),
  new T.MeshBasicMaterial({
    map: shoreGlowTex,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
  }),
);
shoreRibbon.position.set(0, WATER_Y + 0.1, SKYLINE_Z + 0.7);
S.add(shoreRibbon);

// Soft vertical fade mask on reflection texture
const fadeGrad = reflCtx.createLinearGradient(0, 0, 0, reflCanvas.height);
fadeGrad.addColorStop(0, "rgba(8, 4, 2, 0.08)");
fadeGrad.addColorStop(0.6, "rgba(6, 2, 4, 0.55)");
fadeGrad.addColorStop(1, "rgba(6, 2, 4, 0.94)");
reflCtx.fillStyle = fadeGrad;
reflCtx.fillRect(0, 0, reflCanvas.width, reflCanvas.height);

const reflTex = new T.CanvasTexture(reflCanvas);
reflTex.colorSpace = T.SRGBColorSpace;
reflTex.minFilter = T.LinearFilter;
reflTex.magFilter = T.LinearFilter;

// Silky dark water reflection shader with vertical shimmer & firework glow
const water = new T.ShaderMaterial({
  uniforms: {
    t: { value: 0 },
    f: { value: new T.Color(0) },
    uRefl: { value: reflTex },
  },
  vertexShader:
    "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: `
    uniform float t;
    uniform vec3 f;
    uniform sampler2D uRefl;
    varying vec2 v;
    void main() {
      vec3 base = mix(vec3(0.012, 0.006, 0.006), vec3(0.04, 0.018, 0.014), v.y);

      float dist = sin(v.y * 55.0 + t * 1.4) * 0.0022 + sin(v.y * 120.0 - t * 0.9) * 0.0011;
      float rUvY = clamp(1.0 - v.y, 0.0, 1.0);
      vec3 r1 = texture2D(uRefl, vec2(clamp(v.x + dist, 0.0, 1.0), rUvY)).rgb;
      vec3 r2 = texture2D(uRefl, vec2(clamp(v.x - dist * 0.7, 0.0, 1.0), clamp(rUvY + 0.02, 0.0, 1.0))).rgb;
      vec3 cityRefl = mix(r1, r2, 0.45) * smoothstep(0.0, 0.92, v.y) * 1.05;

      // Very gentle low-opacity horizontal ripples
      float rip = smoothstep(0.55, 1.0, sin(v.y * 110.0 - t * 1.5 + sin(v.x * 26.0 + t * 0.4) * 1.1) * 0.5 + 0.5);
      float rip2 = smoothstep(0.7, 1.0, sin(v.y * 180.0 + t * 0.8 + sin(v.x * 48.0)) * 0.5 + 0.5);
      vec3 rippleTint = vec3(0.92, 0.72, 0.44) * (rip * 0.04 + rip2 * 0.025) * v.y;

      // Firework bloom on water surface (sparkling scatter + warm glow)
      float fwZone = pow(v.y, 1.9) * (0.6 + 0.4 * sin(v.x * 16.0 - t * 0.8));
      float spark = pow(max(0.0, sin(v.x * 140.0 + sin(v.y * 90.0 + t * 2.0) * 3.0) * sin(v.y * 160.0 - t * 1.7)), 4.0);
      vec3 fwGlow = f * (fwZone * 0.34 + spark * v.y * 0.42);

      // Thin warm shoreline gleam
      float edge = smoothstep(0.965, 1.0, v.y) * 0.38;
      gl_FragColor = vec4(base + cityRefl + rippleTint + fwGlow + vec3(1.0, 0.82, 0.5) * edge, 1.0);
    }
  `,
});

const SEA_H = 12;
const sea = new T.Mesh(new T.PlaneGeometry(SKYLINE_W, SEA_H), water);
sea.position.set(0, WATER_Y - SEA_H / 2, SKYLINE_Z + 0.6);
S.add(sea);

// === Crisp Faceted Mirror Disco Ball with Hanging Wire ===
function createDiscoTextures() {
  const cw = 512,
    ch = 256;
  const colC = document.createElement("canvas");
  colC.width = cw;
  colC.height = ch;
  const cg = colC.getContext("2d");

  const bumpC = document.createElement("canvas");
  bumpC.width = cw;
  bumpC.height = ch;
  const bg = bumpC.getContext("2d");

  cg.fillStyle = "#0e0a0d";
  cg.fillRect(0, 0, cw, ch);
  bg.fillStyle = "#111111";
  bg.fillRect(0, 0, cw, ch);

  const cols = 30,
    rows = 15;
  const tw = cw / cols,
    th = ch / rows;
  const shades = ["#1a1518", "#3d383d", "#807e88", "#b9b8c2", "#e2e2ea", "#ffffff", "#f5d896"];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = Math.random();
      let color = shades[2];
      if (p < 0.16) color = shades[0];
      else if (p < 0.34) color = shades[1];
      else if (p < 0.55) color = shades[2];
      else if (p < 0.74) color = shades[3];
      else if (p < 0.88) color = shades[4];
      else if (p < 0.96) color = shades[5];
      else color = shades[6];

      const x = c * tw + 1.1;
      const y = r * th + 1.1;
      cg.fillStyle = color;
      cg.fillRect(x, y, tw - 2.2, th - 2.2);
      bg.fillStyle = "#eaeaea";
      bg.fillRect(x, y, tw - 2.2, th - 2.2);
    }
  }
  const map = new T.CanvasTexture(colC);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = T.RepeatWrapping;
  const bumpMap = new T.CanvasTexture(bumpC);
  bumpMap.wrapS = T.RepeatWrapping;
  return { map, bumpMap };
}

const discoGroup = new T.Group();
discoGroup.position.set(0, 4.15, -3);

const discoTex = createDiscoTextures();
const ball = new T.Mesh(
  new T.SphereGeometry(1.12, 30, 16),
  new T.MeshStandardMaterial({
    map: discoTex.map,
    bumpMap: discoTex.bumpMap,
    bumpScale: 0.07,
    metalness: 0.95,
    roughness: 0.12,
    flatShading: true,
    emissive: new T.Color(0x2d1b24),
    emissiveIntensity: 0.25,
  }),
);
discoGroup.add(ball);

const cap = new T.Mesh(
  new T.CylinderGeometry(0.14, 0.21, 0.12, 16),
  new T.MeshStandardMaterial({ color: 0xd8d0c8, metalness: 0.92, roughness: 0.18 }),
);
cap.position.y = 1.12;
discoGroup.add(cap);

const wire = new T.Mesh(
  new T.CylinderGeometry(0.016, 0.016, 14, 8),
  new T.MeshBasicMaterial({ color: 0xe6ddd4 }),
);
wire.position.y = 1.16 + 7;
discoGroup.add(wire);
S.add(discoGroup);

for (const [c, x, y, z, intensity] of [
  [0xf6d88e, -4, 5, 2.2, 85],
  [0x9e243a, 4, 4.6, 1.8, 65],
  [0xffffff, 1.2, 5.5, 3.2, 75],
  [0xffe8c2, -1.5, 2.5, 2.6, 40],
]) {
  const l = new T.PointLight(c, intensity);
  l.position.set(x, y, z);
  S.add(l);
}
S.add(new T.AmbientLight(0x3a1822, 0.65));

// === Radiant Streaked Chrysanthemum / Willow Fireworks ===
const bursts = [];
export function burst(
  p = V(rnd(-11, 11), rnd(1.0, 8.2), rnd(-17, -11)),
  n = small ? 130 : 260,
  speed = 8.2,
  color = COL[(Math.random() * COL.length) | 0],
) {
  const group = new T.Group();
  group.position.copy(p);

  const dirs = [];
  const headPos = new Float32Array(n * 3);
  const trailPos = new Float32Array(n * 6);
  const trailCol = new Float32Array(n * 6);

  const baseC = new T.Color(color);
  const warmC = new T.Color(0xfff8e6).lerp(baseC, 0.35);

  for (let i = 0; i < n; i++) {
    // Slightly spherical shell distribution with subtle inner sparks
    const shell = Math.random() > 0.2 ? rnd(0.72, 1.05) : rnd(0.3, 0.72);
    const d = V(0, 0, 0).randomDirection().multiplyScalar(speed * shell);
    dirs.push(d);

    trailCol[i * 6] = 0;
    trailCol[i * 6 + 1] = 0;
    trailCol[i * 6 + 2] = 0;
    trailCol[i * 6 + 3] = warmC.r;
    trailCol[i * 6 + 4] = warmC.g;
    trailCol[i * 6 + 5] = warmC.b;
  }

  // Sparkling tip points
  const pGeo = new T.BufferGeometry();
  pGeo.setAttribute("position", new T.BufferAttribute(headPos, 3));
  const pMat = new T.PointsMaterial({
    color: warmC,
    size: speed > 3 ? 0.14 : 0.09,
    transparent: true,
    opacity: 1,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const heads = new T.Points(pGeo, pMat);
  group.add(heads);

  // Tapered glowing radial trails (chrysanthemum streaks)
  const lGeo = new T.BufferGeometry();
  lGeo.setAttribute("position", new T.BufferAttribute(trailPos, 3));
  lGeo.setAttribute("color", new T.BufferAttribute(trailCol, 3));
  const lMat = new T.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const trails = new T.LineSegments(lGeo, lMat);
  group.add(trails);

  const life = speed > 3 ? 2.8 : 1.1;
  group.userData = { t: 0, life, dirs, headPos, trailPos, pGeo, lGeo, pMat, lMat };
  S.add(group);
  bursts.push(group);

  // Illuminate water reflection softly
  if (speed > 3) water.uniforms.f.value.lerp(baseC, 0.72);
}

// === Multi-colored Sparkling Particle Text ("Happy / New / Year", Countdown, "2027") ===
const tp = new Float32Array(N * 3).map(() => rnd(-20, 20)),
  goal = tp.slice(),
  tCols = new Float32Array(N * 3);

const palette = [
  new T.Color(0xf6d88e), // champagne gold
  new T.Color(0xfff9ee), // sparkling white
  new T.Color(0xc94258), // ruby maroon
];

for (let i = 0; i < N; i++) {
  const c = palette[i % 3];
  tCols[i * 3] = c.r;
  tCols[i * 3 + 1] = c.g;
  tCols[i * 3 + 2] = c.b;
}

const tGeo = new T.BufferGeometry();
tGeo.setAttribute("position", new T.BufferAttribute(tp, 3));
tGeo.setAttribute("color", new T.BufferAttribute(tCols, 3));
const text = new T.Points(
  tGeo,
  new T.PointsMaterial({
    size: 0.095,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
  }),
);
S.add(text);

// Dark backdrop panel behind countdown text for contrast & clarity
const countdownBackdrop = new T.Mesh(
  new T.PlaneGeometry(14, 8),
  new T.MeshBasicMaterial({ color: 0x020101, transparent: true, opacity: 0.55, depthWrite: false })
);
countdownBackdrop.position.set(0, 0.3, -2);
countdownBackdrop.visible = false;
S.add(countdownBackdrop);

export function say(str) {
  if (!str) {
    text.userData.on = 0;
    return;
  }
  const lines = String(str).split("\n");
  const isSingle = lines.length === 1;
  const is2027 = str === "2027";
  const isCountdown = isSingle && /^\d{1,2}$/.test(str);
  countdownBackdrop.visible = isCountdown;
  text.material.blending = isCountdown ? T.NormalBlending : T.AdditiveBlending;
  text.material.size = isCountdown ? 0.05 : 0.095;
  const cw = 920;
  const maxContentH = isSingle ? 260 : 580;

  const c = document.createElement("canvas");
  c.width = cw;
  c.height = 760;
  const g = c.getContext("2d");

  let fontSize = isCountdown ? 120 : (isSingle ? 215 : 185);
  const maxLineW = cw - 70;
  while (fontSize > 38) {
    g.font = `700 ${fontSize}px Georgia, serif`;
    const widest = Math.max(...lines.map((l) => g.measureText(l || "M").width));
    const totalH = lines.length * fontSize * 1.08;
    if (widest <= maxLineW && totalH <= maxContentH) break;
    fontSize -= 4;
  }

  const lineHeight = fontSize * 1.08;
  const ch = Math.max(280, Math.ceil(lines.length * lineHeight + 80));
  c.height = ch;

  g.clearRect(0, 0, cw, ch);
  g.font = `700 ${fontSize}px Georgia, serif`;
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";

  // Draw each character with a unique palette index in the green channel so letters glow in alternating gold/white/ruby!
  const q = [];
  const step = isSingle ? 3 : 4;
  lines.forEach((line, li) => {
    const y = ch / 2 + (li - (lines.length - 1) / 2) * lineHeight;
    const totalW = g.measureText(line).width;
    let cx = cw / 2 - totalW / 2;
    for (let ci = 0; ci < line.length; ci++) {
      const chStr = line[ci];
      const w = g.measureText(chStr).width;
      g.textAlign = "left";
      if (isCountdown) {
        // Dark outline for readability against bright city background
        g.strokeStyle = "#2a1e16";
        g.lineWidth = 10;
        g.lineJoin = "round";
        g.strokeText(chStr, cx, y);
        g.fillStyle = "#a88a5a"; // dim elegant gold
        g.fillText(chStr, cx, y);
      } else {
        const colCode = ((li * 2 + ci) % 3) + 1; // 1=gold, 2=white, 3=ruby
        g.fillStyle = colCode === 1 ? "#f6d88e" : colCode === 2 ? "#ffffff" : "#d0455a";
        g.fillText(chStr, cx, y);
      }
      cx += w;
    }
  });

  const d = g.getImageData(0, 0, cw, ch).data;
  for (let y = 0; y < ch; y += step) {
    for (let x = 0; x < cw; x += step) {
      const idx = (y * cw + x) * 4;
      if (d[idx + 3] > 120) {
        q.push([x, y, d[idx] / 255, d[idx + 1] / 255, d[idx + 2] / 255]);
      }
    }
  }
  if (!q.length) return;

  const worldW = Math.min(isCountdown ? 6 : (isSingle ? 13 : 15.2), 12 * cam.aspect);
  const scale = worldW / cw;
  const yOffset = is2027 ? -2.1 : isCountdown ? -0.5 : (isSingle ? 0.35 : 0.7);

  const colAttr = tGeo.attributes.color;
  for (let i = 0; i < N; i++) {
    const [x, y, cr, cg, cb] = q[(Math.random() * q.length) | 0];
    goal.set(
      [(x - cw / 2) * scale, (ch / 2 - y) * scale + yOffset, rnd(-0.22, 0.22)],
      i * 3,
    );
    colAttr.array[i * 3] = cr;
    colAttr.array[i * 3 + 1] = cg;
    colAttr.array[i * 3 + 2] = cb;
  }
  colAttr.needsUpdate = true;
  text.userData.on = 1;
}

// === Sleek Aesthetic 3D Origami Dart Airplane (Cotton Paper + Fine Creases) ===
function createPaperGrainTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");

  // Warm ivory cotton paper gradient
  const bg = g.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, "#fdf9f1");
  bg.addColorStop(0.55, "#f5ede0");
  bg.addColorStop(1, "#ece0cc");
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);

  // Subtle woven linen grain (minimal, organic)
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    g.fillStyle = i % 2 ? "rgba(180,155,120,0.06)" : "rgba(255,255,255,0.12)";
    g.fillRect(x, y, Math.random() * 10 + 2, 1);
  }

  // Ultra-faint handwritten ink lines hinting at the folded love letter inside
  g.fillStyle = "rgba(96, 54, 52, 0.14)";
  for (let y = 52; y < 200; y += 16) {
    const w = 85 + ((y * 19) % 70);
    g.fillRect(42, y, w, 1.4);
  }

  // Delicate champagne trim line along the edge
  g.strokeStyle = "rgba(205, 168, 108, 0.28)";
  g.lineWidth = 2;
  g.strokeRect(10, 10, 236, 236);

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

const paperTex = createPaperGrainTexture();

// Classic dart origami coordinates (nose at +X, tail at -X, wings along ±Z, keel at -Y)
const nose = [1.45, 0.02, 0];
const keelBack = [-0.95, -0.44, 0];
const ridgeL = [-0.88, 0.0, -0.14];
const ridgeR = [-0.88, 0.0, 0.14];
const wingTipL = [-1.02, 0.24, -0.92];
const wingTipR = [-1.02, 0.24, 0.92];
const wingletL = [-1.08, 0.36, -0.98];
const wingletR = [-1.08, 0.36, 0.98];

function makeOrigamiPlane() {
  const g = new T.Group();

  // Outer wings + inner valley folds + winglets (distinct fold planes for natural light catch)
  const makePanel = (verts, color, roughness = 0.62) => {
    const geo = new T.BufferGeometry().setFromPoints(verts.map((a) => V(...a)));
    geo.computeVertexNormals();
    geo.setAttribute(
      "uv",
      new T.Float32BufferAttribute([1, 0.5, 0, 0.1, 0.05, 0.9], 2),
    );
    const mat = new T.MeshStandardMaterial({
      color,
      map: paperTex,
      roughness,
      metalness: 0.04,
      side: T.DoubleSide,
      emissive: new T.Color(0x2a1814),
      emissiveIntensity: 0.18,
    });
    return new T.Mesh(geo, mat);
  };

  // Left & Right top wings (bright warm ivory)
  g.add(makePanel([nose, ridgeL, wingTipL], 0xfffaf2, 0.58));
  g.add(makePanel([nose, wingTipR, ridgeR], 0xf6eee0, 0.60));

  // Left & Right upturned mini winglets (crisp aesthetic silhouette)
  g.add(makePanel([nose, wingTipL, wingletL], 0xf4e8d4, 0.55));
  g.add(makePanel([nose, wingletR, wingTipR], 0xecdec6, 0.55));

  // Left & Right keel valley folds (slightly warmer shadowed parchment for 3D depth)
  g.add(makePanel([nose, keelBack, ridgeL], 0xdfd0ba, 0.72));
  g.add(makePanel([nose, ridgeR, keelBack], 0xd3c1a8, 0.74));

  // Razor-thin champagne crease highlights along the folds
  const edgeVerts = [
    nose, wingTipL,
    nose, wingTipR,
    nose, ridgeL,
    nose, ridgeR,
    nose, keelBack,
    wingTipL, wingletL,
    wingTipR, wingletR,
    ridgeL, wingTipL,
    ridgeR, wingTipR,
    ridgeL, keelBack,
    ridgeR, keelBack,
  ].map((a) => V(...a));
  const edges = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(edgeVerts),
    new T.LineBasicMaterial({
      color: 0xe8c98e,
      transparent: true,
      opacity: 0.36,
    }),
  );
  g.add(edges);

  // Soft warm key light attached to the plane so folds always look crisp and luminous
  const pLight = new T.PointLight(0xffe7ba, 6, 8);
  pLight.position.set(0.5, 1.4, 1.2);
  g.add(pLight);

  g.visible = false;
  return g;
}

const plane = makeOrigamiPlane();
S.add(plane);

let flight,
  push = 0;
export function fly(points, sec) {
  return new Promise((done) => {
    flight = {
      c: new T.CatmullRomCurve3(points.map((a) => V(...a))),
      t: 0,
      sec,
      done,
      last: 0,
    };
    plane.visible = true;
  });
}

export const ballShow = (v) => {
  discoGroup.visible = v;
  push = v ? 0 : 1.5;
};

let comp;
try {
  comp = new EffectComposer(R);
  comp.addPass(new RenderPass(S, cam));
  comp.addPass(
    new UnrealBloomPass(new T.Vector2(innerWidth, innerHeight), 0.34, 0.42, 0.82),
  );
} catch {
  comp = null;
}

function size() {
  R.setSize(innerWidth, innerHeight);
  comp?.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.fov = cam.aspect < 1 ? 70 : 55;
  cam.updateProjectionMatrix();
}
addEventListener("resize", size);
size();

let mx = 0,
  my = 0,
  last = 0,
  next = 0;
addEventListener("pointermove", (e) => {
  mx = e.clientX / innerWidth - 0.5;
  my = e.clientY / innerHeight - 0.5;
});

R.setAnimationLoop((ms) => {
  const t = ms / 1000,
    dt = Math.min(0.05, t - last);
  last = t;
  ball.rotation.y += dt * 0.5;
  water.uniforms.t.value = t;
  water.uniforms.f.value.multiplyScalar(0.965);
  stars.material.opacity = 0.48 + Math.sin(t * 1.4) * 0.14;

  cam.position.x += (mx * 1.5 - cam.position.x) * 0.04;
  cam.position.y += (-my - cam.position.y) * 0.04;
  cam.position.z += (12 - push - cam.position.z) * 0.02;
  cam.lookAt(0, 0, -6);

  if (t > next) {
    burst();
    next = t + rnd(0.65, 1.35);
  }

  // Update streaked fireworks
  for (let i = bursts.length; i--; ) {
    const o = bursts[i];
    const ud = o.userData;
    ud.t += dt;
    const bt = ud.t;
    const btTail = Math.max(0, bt - 0.24);
    const fade = Math.max(0, 1 - bt / ud.life);

    const k1 = (1 - Math.exp(-1.75 * bt)) / 1.75;
    const g1 = 0.58 * bt * bt;
    const k0 = (1 - Math.exp(-1.75 * btTail)) / 1.75;
    const g0 = 0.58 * btTail * btTail;

    for (let j = 0; j < ud.dirs.length; j++) {
      const d = ud.dirs[j];
      const hx = d.x * k1,
        hy = d.y * k1 - g1,
        hz = d.z * k1;
      const tx = d.x * k0,
        ty = d.y * k0 - g0,
        tz = d.z * k0;
      ud.headPos[j * 3] = hx;
      ud.headPos[j * 3 + 1] = hy;
      ud.headPos[j * 3 + 2] = hz;

      ud.trailPos[j * 6] = tx;
      ud.trailPos[j * 6 + 1] = ty;
      ud.trailPos[j * 6 + 2] = tz;
      ud.trailPos[j * 6 + 3] = hx;
      ud.trailPos[j * 6 + 4] = hy;
      ud.trailPos[j * 6 + 5] = hz;
    }

    ud.pGeo.attributes.position.needsUpdate = true;
    ud.lGeo.attributes.position.needsUpdate = true;
    ud.pMat.opacity = fade * fade;
    ud.lMat.opacity = fade * 0.92;

    if (bt > ud.life) {
      S.remove(o);
      ud.pGeo.dispose();
      ud.lGeo.dispose();
      ud.pMat.dispose();
      ud.lMat.dispose();
      bursts.splice(i, 1);
    }
  }

  text.material.opacity += ((text.userData.on || 0) - text.material.opacity) * 0.14;
  for (let i = 0; i < N * 3; i++)
    tp[i] += (goal[i] - tp[i]) * 0.13 + Math.sin(t * 3.2 + i) * 0.0028;
  tGeo.attributes.position.needsUpdate = true;

  if (flight) {
    const f = flight;
    f.t = Math.min(1, f.t + dt / f.sec);
    const p = f.c.getPointAt(f.t);
    plane.position.copy(p);
    plane.quaternion.setFromUnitVectors(V(1, 0, 0), f.c.getTangentAt(f.t));
    if (t - f.last > 0.09) {
      burst(p, 16, 1.35, COL[(Math.random() * COL.length) | 0]);
      f.last = t;
    }
    if (f.t === 1) {
      flight = null;
      plane.visible = false;
      burst(p, 320, 6.8, 0xf6d88e);
      f.done();
    }
  }

  comp ? comp.render() : R.render(S, cam);
});

export { plane, V };
