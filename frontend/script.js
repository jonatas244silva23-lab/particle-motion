import * as THREE from "three";

/* =====================================================================
   PARTICLE MOTION
   Milhares de partículas douradas que flutuam e formam o texto digitado.
   Toda a simulação roda no navegador (CPU para a física, GPU para desenhar).
   ===================================================================== */

const DEFAULTS = {
  projectName: "PARTICLE MOTION",
  domain: "localhost",
  url: "",
  particles: { desktop: 40000, mobile: 18000 },
};

const $ = (id) => document.getElementById(id);
const canvas = $("scene");
const form = $("form");
const input = $("text");
const clearBtn = $("clear");
const titleEl = $("title");
const hintEl = $("hint");

const isTouch = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
const isMobile = isTouch || Math.min(innerWidth, innerHeight) < 700;

/* O backend é opcional: se /api/config não responder (ex.: site estático),
   usa os valores padrão e tudo continua funcionando. */
async function loadConfig() {
  try {
    const res = await fetch("/api/config", { cache: "no-store" });
    if (!res.ok) throw new Error("sem config");
    const data = await res.json();
    return { ...DEFAULTS, ...data, particles: { ...DEFAULTS.particles, ...(data.particles || {}) } };
  } catch {
    return DEFAULTS;
  }
}

loadConfig().then(start);

function start(cfg) {
  document.title = cfg.projectName;
  titleEl.textContent = cfg.projectName;
  if (cfg.domain && cfg.domain !== "localhost" && cfg.url) {
    const link = document.createElement("link");
    link.rel = "canonical";
    link.href = cfg.url;
    document.head.appendChild(link);
  }

  const N = Math.max(1000, isMobile ? cfg.particles.mobile : cfg.particles.desktop);
  const AMBIENT_EVERY = 10;                       // 1 em cada 10 partículas fica solta ao redor do texto
  const M = N - Math.floor(N / AMBIENT_EVERY);    // partículas que formam o texto

  /* ---------------------------- Renderer ---------------------------- */
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
  } catch (err) {
    $("fallback").hidden = false;
    return;
  }
  let dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const CAM_Z = 14;
  camera.position.set(0, 0, CAM_Z);

  let W = innerWidth, H = innerHeight;
  let visW = 1, visH = 1;   // tamanho visível (unidades do mundo) no plano z = 0
  let R = 1;                // raio da nuvem

  function measure() {
    W = innerWidth;
    H = innerHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    visH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * CAM_Z;
    visW = visH * camera.aspect;
    R = Math.min(visW, visH) * 0.42;
  }
  measure();

  /* --------------------------- Partículas --------------------------- */
  const pos = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const tgt = new Float32Array(N * 3);
  const active = new Uint8Array(N);          // 1 = indo para / parada no alvo do texto
  const startAt = new Float32Array(N);       // instante em que começa a ir ao alvo
  const seed = new Float32Array(N);
  const glow = new Float32Array(N);          // 0 = nuvem (mais fraca), 1 = texto (mais brilhante)
  const aSize = new Float32Array(N);
  const streamChar = new Int32Array(N).fill(-1); // índice da letra no fluxo (letreiro), -1 = fora
  const prevAxis = new Float32Array(N);          // posição anterior do alvo no eixo (detecta wrap)
  const aColor = new Float32Array(N * 3);

  const PALETTE = [
    [1.0, 0.83, 0.38],
    [1.0, 0.72, 0.2],
    [1.0, 0.92, 0.62],
    [0.86, 0.6, 0.14],
  ];

  for (let i = 0; i < N; i++) {
    // posição inicial: dentro de uma esfera
    let x, y, z;
    do {
      x = Math.random() * 2 - 1;
      y = Math.random() * 2 - 1;
      z = Math.random() * 2 - 1;
    } while (x * x + y * y + z * z > 1);
    pos[i * 3] = x * R;
    pos[i * 3 + 1] = y * R;
    pos[i * 3 + 2] = z * R;

    seed[i] = Math.random();
    const r = Math.random();
    aSize[i] = 1.7 + r * r * 2.8;
    const c = PALETTE[(Math.random() * PALETTE.length) | 0];
    const v = 0.85 + Math.random() * 0.15;
    aColor[i * 3] = c[0] * v;
    aColor[i * 3 + 1] = c[1] * v;
    aColor[i * 3 + 2] = c[2] * v;
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const glowAttr = new THREE.BufferAttribute(glow, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", posAttr);
  geometry.setAttribute("aGlow", glowAttr);
  geometry.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(aColor, 3));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPR: { value: dpr },
      uSize: { value: isMobile ? 1.15 : 1.2 },
      uAmbient: { value: 1 }, // 1 = nuvem cheia (sem texto); ~0 = some pra não tampar o texto
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aSeed;
      attribute float aGlow;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPR;
      uniform float uSize;
      uniform float uAmbient;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.75 + 0.25 * sin(uTime * (1.5 + aSeed * 2.0) + aSeed * 50.0);
        float depth = clamp(1.15 - (-mv.z - 10.0) / 20.0, 0.4, 1.0);
        float amb = mix(uAmbient, 1.0, aGlow);
        gl_PointSize = aSize * uSize * uPR * (14.0 / -mv.z) * mix(1.05, 0.55, aGlow) * mix(0.3, 1.0, amb);
        vColor = aColor;
        vAlpha = mix(0.5, 0.72, aGlow) * tw * depth * amb * amb;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(vColor, a * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });

  const THEMES = {
    gold:    { css: "#ffcb5c", soft: "rgba(255,203,92,.35)", faint: "rgba(255,203,92,.14)",
               palette: [[1,.83,.38],[1,.72,.2],[1,.92,.62],[.86,.6,.14]] },
    purple:  { css: "#b388ff", soft: "rgba(179,136,255,.35)", faint: "rgba(179,136,255,.14)",
               palette: [[.72,.53,1],[.55,.35,1],[.85,.72,1],[.45,.25,.9]] },
    crimson: { css: "#ff3355", soft: "rgba(255,51,85,.35)", faint: "rgba(255,51,85,.14)",
               palette: [[1,.2,.33],[.85,.08,.2],[1,.5,.55],[.65,.05,.15]] },
    cyan:    { css: "#33ddff", soft: "rgba(51,221,255,.35)", faint: "rgba(51,221,255,.14)",
               palette: [[.2,.87,1],[.1,.65,1],[.65,.95,1],[.05,.45,.85]] },
    green:   { css: "#33ff99", soft: "rgba(51,255,153,.35)", faint: "rgba(51,255,153,.14)",
               palette: [[.2,1,.6],[.1,.85,.45],[.65,1,.8],[.05,.65,.35]] },
  };
  let currentTheme = "gold";
  function applyTheme(name) {
    const th = THEMES[name] || THEMES.gold;
    currentTheme = THEMES[name] ? name : "gold"; customHex = null;
    for (let i = 0; i < N; i++) {
      const c = th.palette[(Math.random() * th.palette.length) | 0];
      const v = 0.85 + Math.random() * 0.15;
      aColor[i*3] = c[0]*v; aColor[i*3+1] = c[1]*v; aColor[i*3+2] = c[2]*v;
    }
    geometry.attributes.aColor.needsUpdate = true;
    const root = document.documentElement.style;
    root.setProperty("--gold", th.css);
    root.setProperty("--gold-soft", th.soft);
    root.setProperty("--gold-faint", th.faint);
    document.querySelectorAll(".dot").forEach(d => d.classList.toggle("active", d.dataset.theme === currentTheme));
    const cc = document.querySelector(".color-current");
    if (cc) cc.style.background = th.css;
  }

  let customHex = null;
  function applyCustomColor(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    customHex = hex.toLowerCase();
    currentTheme = "custom";
    const n = parseInt(hex.slice(1), 16);
    const base = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    const mixW = (c, k) => c.map(v => v + (1 - v) * k);
    const palette = [base, mixW(base, .35), mixW(base, .65), base.map(v => v * .65)];
    for (let i = 0; i < N; i++) {
      const c = palette[(Math.random() * palette.length) | 0];
      const v = 0.85 + Math.random() * 0.15;
      aColor[i*3] = c[0]*v; aColor[i*3+1] = c[1]*v; aColor[i*3+2] = c[2]*v;
    }
    geometry.attributes.aColor.needsUpdate = true;
    const [r, g, b] = base.map(v => Math.round(v * 255));
    const root = document.documentElement.style;
    root.setProperty("--gold", hex);
    root.setProperty("--gold-soft", `rgba(${r},${g},${b},.35)`);
    root.setProperty("--gold-faint", `rgba(${r},${g},${b},.14)`);
    document.querySelectorAll(".dot").forEach(d => d.classList.remove("active"));
    const cc = document.querySelector(".color-current");
    if (cc) cc.style.background = hex;
    const picker = $("customColor");
    if (picker) picker.value = hex;
  }

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  /* ------------------- Texto -> pontos-alvo (canvas 2D) ------------------- */
  const sampler = document.createElement("canvas");
  const sctx = sampler.getContext("2d", { willReadFrequently: true });
  const FONT_FAMILY = '"Inter", "Segoe UI", Roboto, Arial, sans-serif';
  const MAX_LINE_PX = 1400;

  function wrapLines(text, size) {
    sctx.font = `700 ${size}px ${FONT_FAMILY}`;
    const fits = (t) => sctx.measureText(t).width <= MAX_LINE_PX;
    // Palavra maior que a linha é cortada em pedaços que cabem.
    const words = [];
    for (const word of text.split(" ")) {
      if (fits(word)) { words.push(word); continue; }
      let chunk = "";
      for (const ch of word) {
        if (chunk && !fits(chunk + ch)) { words.push(chunk); chunk = ch; }
        else chunk += ch;
      }
      if (chunk) words.push(chunk);
    }
    const lines = [];
    let current = "";
    for (const word of words) {
      const test = current ? current + " " + word : word;
      if (fits(test) || !current) current = test;
      else { lines.push(current); current = word; }
    }
    if (current) lines.push(current);
    let widest = 0;
    for (const l of lines) widest = Math.max(widest, sctx.measureText(l).width);
    return { lines, widest };
  }

  /** Gera os alvos 3D (em unidades do mundo) para o texto informado. */
  function buildLayout(raw) {
    const text = raw.trim().replace(/\s+/g, " ");
    if (!text) return null;
    if (typeof motion !== "undefined" && motion.dir !== "none") return buildStreamLayout(text);

    const maxLines = isMobile ? 4 : 3;
    let size = 220;
    let wrapped = wrapLines(text, size);
    while ((wrapped.lines.length > maxLines || wrapped.widest > MAX_LINE_PX) && size > 28) {
      size = Math.floor(size * 0.92);
      wrapped = wrapLines(text, size);
    }

    const pad = 40;
    const lineH = Math.round(size * 1.18);
    const cw = Math.min(4096, Math.ceil(wrapped.widest) + pad * 2);
    const ch = Math.min(4096, wrapped.lines.length * lineH + pad * 2);
    sampler.width = cw;
    sampler.height = ch;

    sctx.clearRect(0, 0, cw, ch);
    sctx.font = `700 ${size}px ${FONT_FAMILY}`;
    sctx.fillStyle = "#fff";
    sctx.textAlign = "center";
    sctx.textBaseline = "middle";
    wrapped.lines.forEach((line, i) => sctx.fillText(line, cw / 2, pad + (i + 0.5) * lineH));

    const data = sctx.getImageData(0, 0, cw, ch).data;
    const lit = new Uint32Array(cw * ch);
    let L = 0;
    let minX = cw, maxX = 0, minY = ch, maxY = 0;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        if (data[(y * cw + x) * 4 + 3] > 140) {
          lit[L++] = y * cw + x;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (L === 0) return null; // só espaços/símbolos sem forma visível

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const wpx = Math.max(1, maxX - minX);
    const hpx = Math.max(1, maxY - minY);
    const scale = Math.min((visW * 0.88) / wpx, (visH * 0.55) / hpx);
    const depth = visH * 0.05;

    // Amostragem em grade espaçada: poucas partículas por letra, sem borrão.
    // A quantidade cresce com o texto, mas tem teto — legibilidade primeiro.
    const chars = text.replace(/ /g, "").length;
    const target = Math.min(M, Math.round(Math.min(
      isMobile ? 6500 : 9000,
      Math.max(1300, chars * (isMobile ? 430 : 560))
    )));
    const step = Math.max(2, Math.sqrt(L / target));
    const pts = [];
    for (let y = step / 2; y < ch; y += step) {
      for (let x = step / 2; x < cw; x += step) {
        const xi = Math.min(cw - 1, Math.round(x));
        const yi = Math.min(ch - 1, Math.round(y));
        if (data[(yi * cw + xi) * 4 + 3] > 140) pts.push([x, y]);
      }
    }
    const count = Math.max(1, Math.min(pts.length, M));
    const tg = new Float32Array(count * 3);
    for (let k = 0; k < count; k++) {
      const [px0, py0] = pts[Math.floor(k * pts.length / count)];
      const px = px0 + (Math.random() - 0.5) * step * 0.35;
      const py = py0 + (Math.random() - 0.5) * step * 0.35;
      tg[k * 3] = (px - cx) * scale;
      tg[k * 3 + 1] = -(py - cy) * scale;
      tg[k * 3 + 2] = (Math.random() - 0.5) * depth;
    }
    return { tg, count, w: wpx * scale, h: hpx * scale };
  }


  /** Letreiro LED: cada letra é amostrada sozinha, numa célula própria.
      Os alvos ficam relativos ao centro da letra; quem posiciona cada letra
      na fila (uma atrás da outra, entrando pelo canto) é o loop, via streamChar. */
  function buildStreamLayout(text) {
    const horizontal = motion.dir === "left" || motion.dir === "right";
    const chars = [...text];
    const glyphH = horizontal
      ? Math.min(visH * 0.30, visW * 0.34)
      : Math.min(visH * 0.22, visW * 0.55);
    const advance = horizontal ? glyphH * 0.72 : glyphH * 1.12;
    const S = 240, FONT = 170;
    sampler.width = S; sampler.height = S;
    const scale = glyphH / FONT;
    const visible = chars.filter(c => c !== " ").length || 1;
    const perChar = Math.max(90, Math.min(isMobile ? 430 : 560,
      Math.floor((isMobile ? 6500 : 9000) / visible)));
    const pts = [], pointChar = [];
    chars.forEach((ch, idx) => {
      if (ch === " ") return; // espaço é só um vão na fila
      sctx.clearRect(0, 0, S, S);
      sctx.font = `700 ${FONT}px ${FONT_FAMILY}`;
      sctx.fillStyle = "#fff";
      sctx.textAlign = "center";
      sctx.textBaseline = "middle";
      sctx.fillText(ch, S / 2, S / 2 + FONT * 0.04);
      const data = sctx.getImageData(0, 0, S, S).data;
      let lit = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 140) lit++;
      if (!lit) return;
      const step = Math.max(2, Math.sqrt(lit / perChar));
      for (let y = step / 2; y < S; y += step) {
        for (let x = step / 2; x < S; x += step) {
          const xi = Math.min(S - 1, Math.round(x)), yi = Math.min(S - 1, Math.round(y));
          if (data[(yi * S + xi) * 4 + 3] > 140) {
            pts.push([(x - S / 2) * scale, -(y - S / 2) * scale]);
            pointChar.push(idx);
          }
        }
      }
    });
    if (!pts.length) return null;
    const count = Math.min(pts.length, M);
    const tg = new Float32Array(count * 3);
    const pc = new Uint16Array(count);
    const depth = visH * 0.03;
    for (let k = 0; k < count; k++) {
      const src = Math.floor(k * pts.length / count);
      tg[k * 3] = pts[src][0];
      tg[k * 3 + 1] = pts[src][1];
      tg[k * 3 + 2] = (Math.random() - 0.5) * depth;
      pc[k] = pointChar[src];
    }
    return {
      tg, count, pointChar: pc,
      w: horizontal ? chars.length * advance : glyphH,
      h: horizontal ? glyphH : chars.length * advance,
      stream: { nChars: chars.length, advance, glyph: glyphH, horizontal },
    };
  }

  /** Distribui os alvos entre as partículas (ordenando por X para voos mais limpos). */
  function assign(layout, t, maxDelay) {
    const { tg } = layout;
    const count = layout.count || (tg.length / 3);
    textW = layout.w || 0;
    textH = layout.h || 0;
    const bornOffscreen = typeof motion !== "undefined" && motion.dir !== "none" && motion.needsReset;
    streamMode = !!layout.stream;
    if (layout.stream) {
      streamN = layout.stream.nChars;
      streamAdvance = layout.stream.advance;
      streamGlyph = layout.stream.glyph;
      streamHorizontal = layout.stream.horizontal;
      if (bornOffscreen) flowD = 0;
      computeCharAxis();
    }

    const order = new Uint32Array(N);
    for (let i = 0; i < N; i++) order[i] = i;
    order.sort((a, b) => pos[a * 3] - pos[b * 3]);

    const tOrder = new Uint32Array(count);
    for (let i = 0; i < count; i++) tOrder[i] = i;
    tOrder.sort((a, b) => tg[a * 3] - tg[b * 3]);

    let k = 0, eligible = 0;
    for (let r = 0; r < N; r++) {
      const p = order[r];
      if (r % AMBIENT_EVERY === AMBIENT_EVERY - 1) { active[p] = 0; streamChar[p] = -1; continue; }
      const e = eligible++;
      // Espalha as partículas do texto entre todas, sem concentrar de um lado.
      const chosen = k < count && Math.floor((e + 1) * count / M) > Math.floor(e * count / M);
      if (!chosen) { active[p] = 0; streamChar[p] = -1; continue; }
      const target = tOrder[k++];
      tgt[p * 3] = tg[target * 3];
      tgt[p * 3 + 1] = tg[target * 3 + 1];
      tgt[p * 3 + 2] = tg[target * 3 + 2];
      startAt[p] = t + Math.random() * maxDelay;
      active[p] = 1;
      streamChar[p] = layout.pointChar ? layout.pointChar[target] : -1;
      prevAxis[p] = streamMode && streamChar[p] >= 0
        ? (streamHorizontal ? charAxisX[streamChar[p]] : charAxisY[streamChar[p]]) : 0;
    }
    if (bornOffscreen) { motion.needsReset = false; snapToStream(); }
  }

  /* Estado do fluxo do letreiro (letra por letra em fila) */
  let streamMode = false, streamN = 0, streamAdvance = 1, streamGlyph = 1;
  let streamHorizontal = true, flowD = 0;
  let charAxisX = new Float32Array(0), charAxisY = new Float32Array(0);
  function streamCycle() {
    const vis = streamHorizontal ? visW : visH;
    return vis + streamGlyph + Math.max(0, streamN - 1) * streamAdvance + streamAdvance * 2.5;
  }
  // Posição de cada letra no eixo: s = quanto ela já viajou desde a entrada.
  // A letra i entra advance depois da anterior (fila), e o wrap só acontece
  // fora da tela (na entrada), então nada volta pra trás visível.
  function computeCharAxis() {
    if (charAxisX.length < streamN) {
      charAxisX = new Float32Array(streamN);
      charAxisY = new Float32Array(streamN);
    }
    const cycle = streamCycle();
    const dir = typeof motion !== "undefined" ? motion.dir : "left";
    for (let i = 0; i < streamN; i++) {
      let sv = (flowD - i * streamAdvance) % cycle;
      if (sv < 0) sv += cycle;
      if (dir === "left")       { charAxisX[i] =  visW / 2 + streamGlyph / 2 - sv; charAxisY[i] = 0; }
      else if (dir === "right") { charAxisX[i] = -visW / 2 - streamGlyph / 2 + sv; charAxisY[i] = 0; }
      else if (dir === "up")    { charAxisX[i] = 0; charAxisY[i] = -visH / 2 - streamGlyph / 2 + sv; }
      else                      { charAxisX[i] = 0; charAxisY[i] =  visH / 2 + streamGlyph / 2 - sv; }
    }
  }
  function snapToStream() {
    if (!streamMode) return;
    computeCharAxis();
    for (let i = 0; i < N; i++) {
      if (active[i] !== 1 || streamChar[i] < 0) continue;
      pos[i * 3] = tgt[i * 3] + charAxisX[streamChar[i]];
      pos[i * 3 + 1] = tgt[i * 3 + 1] + charAxisY[streamChar[i]];
      pos[i * 3 + 2] = tgt[i * 3 + 2];
      vel[i * 3] = vel[i * 3 + 1] = vel[i * 3 + 2] = 0;
      prevAxis[i] = streamHorizontal ? charAxisX[streamChar[i]] : charAxisY[streamChar[i]];
    }
  }

  let onBurstSound = null; // ligado pelo módulo de som, mais abaixo
  /** Explosão: solta as partículas e dá um empurrão em direções aleatórias. */
  function burst(strength) {
    if (onBurstSound) onBurstSound(strength);
    for (let i = 0; i < N; i++) {
      active[i] = 0;
      let x, y, z, d;
      do {
        x = Math.random() * 2 - 1;
        y = Math.random() * 2 - 1;
        z = Math.random() * 2 - 1;
        d = x * x + y * y + z * z;
      } while (d > 1 || d < 0.01);
      const inv = 1 / Math.sqrt(d);
      const speed = R * strength * (0.5 + Math.random());
      vel[i * 3] += x * inv * speed;
      vel[i * 3 + 1] += y * inv * speed;
      vel[i * 3 + 2] += z * inv * speed;
    }
  }

  /* ---------------------- Estado e controles de texto ---------------------- */
  let clock = 0;               // tempo atual da animação (s)
  let currentText = "";
  let textW = 0, textH = 0;   // tamanho da formação atual (unidades do mundo)
  let pending = null;          // { layout, at } aguardando o fim da "explosão"

  /** Forma o texto. live = true: acompanha a digitação, sem explosão (fluido a cada letra). */
  function formText(raw, live = false) {
    const text = raw.trim();
    if (!text) return clearText();
    if (live && text === currentText) return;
    const layout = buildLayout(text);
    if (!layout) return clearText();
    currentText = text;
    hintEl.classList.add("hidden");
    if (live) {
      pending = null;
      assign(layout, clock, 0.25);               // as partículas fluem direto para o novo texto
    } else {
      burst(1.1);                                // 1) desfaz o que existia
      pending = { layout, at: clock + 0.38 };    // 2) depois forma o novo texto
    }
  }

  function clearText() {
    currentText = "";
    if (typeof motion !== "undefined" && motion.dir !== "none") motion.needsReset = true;
    pending = null;
    burst(0.7);
  }

  // Forma o texto enquanto o usuário digita (pequeno atraso para não recalcular a cada tecla).
  let typeTimer = 0;
  input.addEventListener("input", () => {
    clearTimeout(typeTimer);
    typeTimer = setTimeout(() => formText(input.value, true), 90);
  });

  // Enter só fecha o teclado no celular, para ver o resultado.
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(typeTimer);
    formText(input.value, true);
    input.blur();
  });

  clearBtn.addEventListener("click", () => {
    animateBtn(clearBtn, "anim-spin");
    clearTimeout(typeTimer);
    input.value = "";
    clearText();
    if (!isTouch) input.focus();
  });

  /* ---------------- Ferramentas: tema, foto, link, tela cheia ---------------- */
  let toastTimer = 0;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => { el.hidden = true; }, 320);
    }, 2200);
  }
  // Feedback animado: reaplica a classe de animação no botão clicado.
  function animateBtn(btn, cls = "anim-pop") {
    if (!btn) return;
    btn.classList.remove(cls);
    void btn.offsetWidth;
    btn.classList.add(cls);
    btn.addEventListener("animationend", () => btn.classList.remove(cls), { once: true });
  }
  // Troca o ícone por um check de sucesso por instantes (copiar/baixar).
  function successBtn(btn, ms = 1400) {
    if (!btn) return;
    const original = btn.innerHTML;
    btn.innerHTML = "&#x2713;";
    btn.classList.add("success");
    animateBtn(btn, "anim-pop");
    setTimeout(() => { btn.innerHTML = original; btn.classList.remove("success"); }, ms);
  }

  document.querySelectorAll(".dot").forEach(d =>
    d.addEventListener("click", () => { applyTheme(d.dataset.theme); burst(0.35); animateBtn(d, "anim-ring"); setTimeout(() => { $("themes").hidden = true; $("colorBtn").setAttribute("aria-expanded", "false"); }, 260); }));

  const PHRASES = ["ZUKI", "SATANO", "PARTICLE MOTION", "FELIZ NATAL", "2027", "SONHE GRANDE",
                   "NUNCA DESISTA", "MODO DEV", "TERMUX DO ZERO", "BOA NOITE"];

  // Barra lateral recolhível + um botão de cor que abre as opções
  const toolsNav = document.querySelector(".tools");
  $("toolsToggle").addEventListener("click", (e) => {
    const open = toolsNav.classList.toggle("open");
    e.currentTarget.setAttribute("aria-expanded", String(open));
    e.currentTarget.setAttribute("aria-label", open ? "Fechar ferramentas" : "Abrir ferramentas");
    $("toolsPanel").setAttribute("aria-hidden", String(!open));
    animateBtn(e.currentTarget, "anim-pop");
  });
  $("colorBtn").addEventListener("click", (e) => {
    const themes = $("themes");
    themes.hidden = !themes.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!themes.hidden));
    animateBtn(e.currentTarget, "anim-pop");
  });

  $("customColor").addEventListener("input", (e) => applyCustomColor(e.target.value));
  $("customColor").addEventListener("change", () => { burst(0.35); animateBtn($("colorBtn"), "anim-ring"); });

  $("shot").addEventListener("click", (e) => {
    animateBtn(e.currentTarget, "anim-download");
    renderer.render(scene, camera);
    const a = document.createElement("a");
    a.download = "particle-motion.png";
    a.href = canvas.toDataURL("image/png");
    a.click();
    successBtn($("shot")); toast("Imagem baixada \uD83D\uDCF8");
  });

  $("share").addEventListener("click", async (e) => {
    animateBtn(e.currentTarget, "anim-wiggle");
    const url = new URL(location.href);
    url.search = "";
    if (currentText) url.searchParams.set("t", currentText);
    if (customHex) url.searchParams.set("cor", customHex.slice(1)); else if (currentTheme !== "gold") url.searchParams.set("tema", currentTheme);
    try {
      await navigator.clipboard.writeText(url.toString());
      successBtn($("share")); toast("Link copiado! Cola onde quiser \uD83D\uDD17");
    } catch {
      toast(url.toString());
    }
  });

  /* -------- Movimento do texto (letreiro LED) + tamanho da partícula --------
     NÃO é o bloco inteiro passando: é letra por letra em fila, uma atrás
     da outra, entrando pelo canto, atravessando devagar e saindo pelo outro
     canto, em fluxo contínuo (a frase repete com um vão). Parado (⏸) o
     texto volta a ser o bloco central legível. */
  const motion = { dir: "none", speed: 0.35, needsReset: false };
  document.querySelectorAll(".motion-dirs button").forEach(b =>
    b.addEventListener("click", () => {
      motion.dir = b.dataset.dir;
      if (currentText) {
        const layout = buildLayout(currentText); // stream ou bloco, conforme a direção
        if (layout) {
          flowD = 0;
          assign(layout, clock, 0.15);
          if (motion.dir !== "none") snapToStream(); // nasce na fila, entrando pelo canto
        }
      } else motion.needsReset = motion.dir !== "none";
      document.querySelectorAll(".motion-dirs button").forEach(x =>
        x.classList.toggle("active", x === b));
      const slide = { left: ["-7px","0"], right: ["7px","0"], up: ["0","-7px"], down: ["0","7px"], none: ["0","0"] }[motion.dir];
      b.style.setProperty("--dx", slide[0]); b.style.setProperty("--dy", slide[1]);
      animateBtn(b, motion.dir === "none" ? "anim-pop" : "anim-slide");
      demoOn = false;
      lastTouch = clock;
    }));
  $("speed").addEventListener("input", (e) => { motion.speed = e.target.value / 100; });
  const baseSize = isMobile ? 1.15 : 1.2;
  $("psize").addEventListener("input", (e) => {
    material.uniforms.uSize.value = baseSize * (e.target.value / 100);
  });

  /* ---------------- Somzinho das partículas (WebAudio) ----------------
     Ligado por padrão: começa no primeiro toque/tecla (regra do navegador).
     Som musical suave, sem ruído: pad harmônico que troca de acorde devagar
     + sininhos pentatônicos aleatórios com eco leve. Explosão = arpejo.
     Se o som estiver ligado ao gravar, a mesma trilha entra no vídeo. */
  const sound = { ctx: null, master: null, recDest: null, on: true, started: false, timers: [] };
  const PAD_CHORDS = [
    [110.0, 164.81, 261.63, 329.63],   // Lá menor
    [87.31, 174.61, 220.0, 261.63],    // Fá maior
    [130.81, 196.0, 261.63, 329.63],   // Dó maior
    [98.0, 146.83, 246.94, 293.66],    // Sol maior
  ];
  const BELLS = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
  function soundBuild() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ctx = new AC();
    sound.ctx = ctx;
    sound.master = ctx.createGain();
    sound.master.gain.value = 0;
    // Eco leve para os sininhos (delay com realimentação baixa)
    const delay = ctx.createDelay(1); delay.delayTime.value = 0.34;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const wet = ctx.createGain(); wet.gain.value = 0.28;
    sound.echoIn = ctx.createGain();
    sound.echoIn.connect(delay); delay.connect(fb).connect(delay);
    delay.connect(wet).connect(sound.master);
    sound.master.connect(ctx.destination);
    try { // destino extra para misturar o som na gravação do vídeo
      sound.recDest = ctx.createMediaStreamDestination();
      sound.master.connect(sound.recDest);
    } catch { sound.recDest = null; }
    return true;
  }
  function padChord(freqs) {
    const ctx = sound.ctx, t = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.value = 900; filter.Q.value = 0.4;
    filter.connect(sound.master);
    freqs.forEach((freq, i) => {
      [-4, 4].forEach((cents) => {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? "sine" : "triangle";
        osc.frequency.value = freq;
        osc.detune.value = cents;
        const g = ctx.createGain();
        const peak = i === 0 ? 0.055 : 0.028;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 2.6);
        g.gain.setValueAtTime(peak, t + 6.4);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 9.6);
        osc.connect(g).connect(filter);
        osc.start(t); osc.stop(t + 9.8);
      });
    });
  }
  function bell(freq, vol = 0.05, when = 0) {
    const ctx = sound.ctx, t = ctx.currentTime + when;
    [[1, vol], [2, vol * 0.35], [3.01, vol * 0.12]].forEach(([mult, g0]) => {
      const osc = ctx.createOscillator();
      osc.type = "sine"; osc.frequency.value = freq * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(g0, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      osc.connect(g); g.connect(sound.master); g.connect(sound.echoIn);
      osc.start(t); osc.stop(t + 2.5);
    });
  }
  function soundLoops() {
    sound.timers.forEach(clearTimeout); sound.timers = [];
    if (!sound.on || !sound.ctx) return;
    let chord = 0;
    const padLoop = () => {
      if (!sound.on) return;
      padChord(PAD_CHORDS[chord++ % PAD_CHORDS.length]);
      sound.timers.push(setTimeout(padLoop, 8000));
    };
    const bellLoop = () => {
      if (!sound.on) return;
      bell(BELLS[(Math.random() * BELLS.length) | 0], 0.03 + Math.random() * 0.035);
      const moving = motion.dir !== "none";
      const base = moving ? 1500 - motion.speed * 800 : 2600;
      sound.timers.push(setTimeout(bellLoop, base + Math.random() * 1800));
    };
    padLoop();
    sound.timers.push(setTimeout(bellLoop, 700));
  }
  function soundUI() {
    const btn = $("sound");
    btn.classList.toggle("sound-on", sound.on);
    btn.setAttribute("aria-pressed", String(sound.on));
    btn.setAttribute("aria-label", sound.on ? "Desligar som das partículas" : "Ligar som das partículas");
    btn.innerHTML = sound.on ? "&#x1F50A;" : "&#x1F507;";
  }
  async function soundStart(announce = false) {
    if (!sound.ctx && !soundBuild()) return false;
    await sound.ctx.resume();
    sound.started = true;
    if (sound.on) {
      sound.master.gain.setTargetAtTime(0.9, sound.ctx.currentTime, 0.6);
      soundLoops();
      if (announce) toast("Somzinho ligado \uD83D\uDD0A (entra no vídeo gravado)");
    }
    return true;
  }
  function soundUpdate() { /* velocidade do letreiro ajusta o ritmo dos sininhos no loop */ }
  onBurstSound = (strength) => {
    if (!sound.ctx || !sound.on || !sound.started) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => bell(f, Math.min(0.07, 0.03 * strength), i * 0.09));
  };
  $("sound").addEventListener("click", async (e) => {
    sound.on = !sound.on;
    soundUI();
    animateBtn(e.currentTarget, sound.on ? "anim-wiggle" : "anim-pop");
    if (sound.on) {
      if (!(await soundStart())) { toast("Seu navegador não suporta o somzinho 😕"); return; }
      toast("Somzinho ligado 🔊 (entra no vídeo gravado)");
    } else {
      sound.timers.forEach(clearTimeout); sound.timers = [];
      if (sound.ctx) sound.master.gain.setTargetAtTime(0, sound.ctx.currentTime, 0.25);
      toast("Somzinho desligado 🔇");
    }
  });
  // Ligado por padrão: primeiro toque/tecla em qualquer lugar liga o som
  // (menos no próprio botão de som, que é quem desliga/liga).
  const firstGesture = (e) => {
    if (e.target && e.target.closest && e.target.closest("#sound")) return;
    window.removeEventListener("pointerdown", firstGesture);
    window.removeEventListener("keydown", firstGesture);
    if (sound.on && !sound.started) soundStart(true);
  };
  window.addEventListener("pointerdown", firstGesture);
  window.addEventListener("keydown", firstGesture);
  soundUI();

  /* ---------------- Gravar vídeo das partículas ---------------- */
  let recorder = null, recChunks = [], recStart = 0, recTimer = 0;
  $("record").addEventListener("click", async () => {
    if (sound.on && !sound.started) await soundStart();
    const btn = $("record");
    if (recorder && recorder.state !== "inactive") { recorder.stop(); return; }
    if (!canvas.captureStream || typeof MediaRecorder === "undefined") {
      toast("Seu navegador não suporta gravar vídeo 😕");
      return;
    }
    const mime = ["video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
      .find(m => MediaRecorder.isTypeSupported(m)) || "";
    try {
      // Vídeo + somzinho: se o som estiver ligado, mistura a trilha WebAudio.
      const tracks = [...canvas.captureStream(30).getVideoTracks()];
      if (sound.on && sound.recDest) tracks.push(...sound.recDest.stream.getAudioTracks());
      recorder = new MediaRecorder(new MediaStream(tracks),
        mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
    } catch {
      toast("Não consegui iniciar a gravação 😕");
      return;
    }
    recChunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) recChunks.push(e.data); };
    recorder.onstop = () => {
      clearInterval(recTimer);
      btn.classList.remove("recording");
      btn.innerHTML = "&#x1F3A5;";
      const type = recorder.mimeType || mime || "video/webm";
      const ext = type.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(recChunks, { type });
      const a = document.createElement("a");
      a.download = `particle-motion.${ext}`;
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      successBtn(btn); toast(`Vídeo baixado (.${ext}) 🎥`);
    };
    recorder.start(250);
    recStart = Date.now();
    btn.classList.add("recording"); animateBtn(btn, "anim-pop");
    const tick = () => {
      const s = Math.floor((Date.now() - recStart) / 1000);
      btn.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      if (s >= 60) recorder.stop(); // limite de 1 minuto
    };
    tick();
    recTimer = setInterval(tick, 500);
    toast("Gravando… toca de novo pra parar 🎥");
  });

  $("full").addEventListener("click", (e) => {
    animateBtn(e.currentTarget, "anim-spin");
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  });

  // Clique duplo / toque duplo: explode e forma o texto de novo
  canvas.addEventListener("dblclick", () => {
    burst(1.4);
    if (currentText) {
      const layout = buildLayout(currentText);
      if (layout) pending = { layout, at: clock + 0.45 };
    }
  });

  /* Modo demonstração: parado por alguns segundos, o site mostra frases sozinho */
  let lastTouch = 0;
  let demoOn = true;
  let demoIdx = 0;
  let nextDemo = 5;
  window.addEventListener("pointerdown", () => { lastTouch = clock; }, { passive: true });
  input.addEventListener("input", () => { demoOn = false; lastTouch = clock; });

  // Permite abrir direto com ?t=Texto (útil para testar)
  const params = new URLSearchParams(location.search);
  if (params.get("cor")) applyCustomColor("#" + params.get("cor")); else if (params.get("tema")) applyTheme(params.get("tema"));
  const initial = params.get("t");
  if (initial) demoOn = false;
  if (initial) {
    input.value = initial.slice(0, 60);
    setTimeout(() => formText(initial), 400);
  }

  /* ------------------------- Mouse / toque ------------------------- */
  const pointer = { nx: 0, ny: 0, active: false };
  const mouseWorld = new THREE.Vector3();
  const near = new THREE.Vector3();
  const far = new THREE.Vector3();

  function setPointer(e) {
    pointer.nx = (e.clientX / innerWidth) * 2 - 1;
    pointer.ny = -((e.clientY / innerHeight) * 2 - 1);
    pointer.active = true;
  }
  window.addEventListener("pointermove", setPointer, { passive: true });
  window.addEventListener("pointerdown", setPointer, { passive: true });
  window.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") pointer.active = false; });
  window.addEventListener("pointercancel", () => { pointer.active = false; });
  document.documentElement.addEventListener("mouseleave", () => { pointer.active = false; });

  function updateMouseWorld() {
    near.set(pointer.nx, pointer.ny, -1).unproject(camera);
    far.set(pointer.nx, pointer.ny, 1).unproject(camera);
    const dz = far.z - near.z;
    const k = Math.abs(dz) > 1e-6 ? -near.z / dz : 0;
    mouseWorld.set(near.x + (far.x - near.x) * k, near.y + (far.y - near.y) * k, 0);
  }

  /* ----------------------------- Resize ----------------------------- */
  let lastW = innerWidth;
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    // Teclado virtual abrindo no celular só muda a altura: ignora.
    if (innerWidth === lastW && document.activeElement === input) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      lastW = innerWidth;
      measure();
      if (currentText && !pending) {
        const layout = buildLayout(currentText);
        if (layout) assign(layout, clock, 0.2);
      }
    }, 120);
  });

  /* ------------------------------ Loop ------------------------------ */
  const STIFF_MIN = 6;
  const STIFF_MAX = 26;
  let last = 0;
  let camX = 0, camY = 0;
  let warm = 0, acc = 0, accN = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const t = now * 0.001;
    if (!last) { last = t; return; }
    const rawDt = t - last;
    last = t;
    const dt = Math.min(rawDt, 1 / 30);
    if (dt <= 0) return;
    clock += dt;

    // Qualidade adaptativa: se estiver lento, reduz a resolução de desenho.
    if (++warm > 90) {
      acc += rawDt;
      if (++accN === 90) {
        if (acc / 90 > 1 / 38 && dpr > 1) {
          dpr = Math.max(1, dpr - 0.5);
          renderer.setPixelRatio(dpr);
          renderer.setSize(W, H, false);
          material.uniforms.uPR.value = dpr;
        }
        acc = 0;
        accN = 0;
      }
    }

    // Demonstração automática quando ninguém está mexendo
    if (demoOn && clock >= nextDemo && clock - lastTouch >= 5) {
      const word = PHRASES[demoIdx++ % PHRASES.length];
      input.value = word;
      formText(word);
      nextDemo = clock + 4.5;
    }

    // Terminou a "explosão": forma o novo texto.
    if (pending && clock >= pending.at) {
      assign(pending.layout, clock, 0.55);
      pending = null;
    }

    // Câmera: leve balanço + paralaxe com o ponteiro (efeito 3D).
    const tx = (pointer.active ? pointer.nx * 0.9 : 0) + Math.sin(clock * 0.17) * 0.5;
    const ty = (pointer.active ? pointer.ny * 0.6 : 0) + Math.cos(clock * 0.13) * 0.3;
    const ease = Math.min(1, dt * 2);
    camX += (tx - camX) * ease;
    camY += (ty - camY) * ease;
    camera.position.set(camX, camY, CAM_Z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    // Letreiro LED: o fluxo avança e cada letra segue na fila atrás da anterior.
    if (motion.dir !== "none" && currentText && streamMode) {
      const axisVis = streamHorizontal ? visW : visH;
      flowD += axisVis * (0.04 + motion.speed * 0.30) * dt;
      computeCharAxis();
    }

    if (pointer.active) updateMouseWorld();
    const mActive = pointer.active;
    const mx = mouseWorld.x;
    const my = mouseWorld.y;
    const MR = Math.min(visW, visH) * (isTouch ? 0.26 : 0.17);
    const MR2 = MR * MR;
    const MS = STIFF_MAX * MR * 1.1;

    // Parâmetros da nuvem (escalam com o tamanho da tela)
    const A = R * 0.9;
    const FK = 4.0 / R;
    const PULL = 0.9;
    const SWIRL = 0.7;
    const AMB_DAMP = 1.4;
    const wobAmp = R * 0.012;
    const glowStep = dt * 3;

    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      let x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
      let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
      const s = seed[i];
      let ax, ay, az, c;

      if (active[i] === 1 && clock >= startAt[i]) {
        // Voando até / permanecendo no alvo do texto (mola suave que enrijece com o tempo)
        let u = (clock - startAt[i]) * 0.9;
        if (u > 1) u = 1;
        const k = STIFF_MIN + (STIFF_MAX - STIFF_MIN) * u * u;
        c = 1.3 * Math.sqrt(k);
        const w = wobAmp * u; // continua "respirando" depois de formar as letras
        let ox = 0, oy = 0;
        if (streamMode && streamChar[i] >= 0) {
          ox = charAxisX[streamChar[i]];
          oy = charAxisY[streamChar[i]];
          // Wrap da letra (salto fora da tela): a partícula teleporta junto,
          // senão ela atravessaria a tela voando atrás do alvo.
          const axisNow = streamHorizontal ? ox : oy;
          const jump = axisNow - prevAxis[i];
          if (Math.abs(jump) > streamCycle() / 2) {
            if (streamHorizontal) x += jump; else y += jump;
            pos[i3] = x; pos[i3 + 1] = y;
          }
          prevAxis[i] = axisNow;
        }
        const gx = tgt[i3] + ox + Math.sin(clock * 1.7 + s * 60) * w;
        const gy = tgt[i3 + 1] + oy + Math.cos(clock * 1.3 + s * 80) * w;
        const gz = tgt[i3 + 2] + Math.sin(clock * 1.1 + s * 40) * w;
        ax = (gx - x) * k;
        ay = (gy - y) * k;
        az = (gz - z) * k;
        if (glow[i] < 1) { glow[i] += glowStep; if (glow[i] > 1) glow[i] = 1; }
      } else if (currentText || pending) {
        // Com texto: ambiente foge pra longe e pra trás, pra nunca tampar as letras
        c = 2.2;
        const away = 3.2;
        ax = x * away + Math.sin(clock * 0.5 + s * 6.283) * A * 0.15;
        ay = y * away + Math.cos(clock * 0.43 + s * 12.0) * A * 0.15;
        az = (-visH * 0.9 - z) * 2.5;
      } else {
        // Nuvem: campo de fluxo suave + leve atração ao centro + giro
        c = AMB_DAMP;
        ax = Math.sin(y * FK + clock * 0.5 + s * 6.283) * A - z * SWIRL - x * PULL;
        ay = Math.sin(z * FK + clock * 0.43 + s * 12.0) * A - y * PULL;
        az = Math.sin(x * FK + clock * 0.57 + s * 9.0) * A + x * SWIRL - z * PULL;
        if (glow[i] > 0) { glow[i] -= glowStep; if (glow[i] < 0) glow[i] = 0; }
      }

      // Repulsão do mouse / dedo
      if (mActive) {
        const dx = x - mx;
        const dy = y - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < MR2) {
          const d = Math.sqrt(d2) + 1e-4;
          const f = (1 - d / MR) * MS;
          ax += (dx / d) * f;
          ay += (dy / d) * f;
          az += (s - 0.5) * f * 0.6;
        }
      }

      vx += (ax - c * vx) * dt;
      vy += (ay - c * vy) * dt;
      vz += (az - c * vz) * dt;
      pos[i3] = x + vx * dt;
      pos[i3 + 1] = y + vy * dt;
      pos[i3 + 2] = z + vz * dt;
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;
    }

    // Ambiente some (quase invisível) quando há texto; volta sem texto
    const ambTarget = (currentText || pending) ? 0.04 : 1;
    const ambU = material.uniforms.uAmbient;
    ambU.value += (ambTarget - ambU.value) * Math.min(1, dt * 4);

    posAttr.needsUpdate = true;
    glowAttr.needsUpdate = true;
    material.uniforms.uTime.value = clock;
    renderer.render(scene, camera);
  }

  requestAnimationFrame(frame);
}
