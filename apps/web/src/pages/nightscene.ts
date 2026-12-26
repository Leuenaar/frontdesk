/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/pages/nightscene.ts
 * TUJUAN  : Latar 3D hero halaman produk: blok HDB di malam hari. Jendela
 *           menyala satu per satu (pelanggan bertanya di luar jam kerja),
 *           lalu pesannya terbang sebagai titik kuning ke HP yang berisi
 *           widget asli. Dibuat ringan untuk laptop Windows biasa:
 *           semua blok, jendela, lampu koridor dan jejak titik masing-masing
 *           satu draw call, tanpa cahaya atau bayangan, piksel dibatasi,
 *           maksimal 60 fps, berhenti saat tidak terlihat, dan turun kualitas
 *           sendiri kalau frame lambat.
 * BAGIAN  : 1 Warna dan angka  2 Kota (blok, jendela, koridor, lampu)
 *           3 Paket pesan  4 Kamera dan titik tujuan  5 Loop dan kualitas
 *           6 Pasang dan bongkar
 * KALAU DIMINTA MENGUBAH
 *   - Warna: BAGIAN 1 (COLORS)
 *   - Seberapa sering jendela bertanya: BAGIAN 1 (SPAWN_EVERY)
 * ========================================================================== */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Fog,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

// ===== BAGIAN 1: Colours and numbers =====
const COLORS = {
  fog: 0x0d1d2b,
  block: 0x08131d,
  ground: 0x060e16,
  windowOff: 0x0f1f2d,
  warm: [0xffb44c, 0xf0a040, 0xffc978],
  cool: [0xcfe4ee, 0xa9cfe0],
  corridor: 0x5f9c8c,
  packet: 0xffc21a,
  aviation: 0xff4b3a,
  lamp: 0xffa646,
};
const SPAWN_EVERY = 0.85; // seconds between enquiries
const MAX_PACKETS = 12;
const TRAIL = 14;
const FLOOR_H = 2.8;
const COL_W = 2.3;

export interface NightScene {
  destroy: () => void;
}

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function glowTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.25, "rgba(255,255,255,0.75)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

// ===== BAGIAN 6 (entry): Mount =====
export function mountNightScene(canvas: HTMLCanvasElement, anchorEl: () => HTMLElement | null, onArrive: () => void): NightScene {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "default", stencil: false, depth: true });
  let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  scene.fog = new Fog(COLORS.fog, 180, 470);
  const camera = new PerspectiveCamera(34, 1, 1, 900);
  const rand = rng(2347);
  const disposables: Array<{ dispose: () => void }> = [];

  // ===== BAGIAN 2: The city =====
  interface Block {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
  }
  const blocks: Block[] = [];
  // Rows of HDB slabs receding into the fog; the near rows are what the camera sees clearly.
  const rows = [-18, -52, -92, -140, -200, -270];
  for (const z of rows) {
    let x = -190 + rand() * 20;
    while (x < 210) {
      const w = 20 + Math.round(rand() * 14);
      const floors = 12 + Math.round(rand() * (z > -60 ? 9 : 14));
      const h = floors * FLOOR_H + 3;
      const gap = 8 + rand() * 16;
      // Leave a clearing in the near row so the sky shows behind the phone.
      if (!(z === -18 && x > 30 && x < 80)) blocks.push({ x: x + w / 2, z: z + (rand() - 0.5) * 8, w, h, d: 7 });
      x += w + gap;
    }
  }

  const unit = new BoxGeometry(1, 1, 1);
  unit.translate(0, 0.5, 0);
  disposables.push(unit);
  const blockMat = new MeshBasicMaterial({ color: COLORS.block });
  disposables.push(blockMat);
  const blockMesh = new InstancedMesh(unit, blockMat, blocks.length);
  const m = new Matrix4();
  const dummy = new Object3D();
  blocks.forEach((b, i) => {
    dummy.position.set(b.x, 0, b.z);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    blockMesh.setMatrixAt(i, dummy.matrix);
  });
  scene.add(blockMesh);

  // Ground
  const groundGeo = new PlaneGeometry(1400, 900);
  const groundMat = new MeshBasicMaterial({ color: COLORS.ground });
  disposables.push(groundGeo, groundMat);
  const ground = new Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.z = -200;
  scene.add(ground);

  // Windows: one instanced plane per window on the face that looks at the camera.
  interface Win {
    pos: Vector3;
    state: 0 | 1 | 2; // 0 off, 1 lit at rest, 2 flashing (asking)
    flash: number;
    base: Color;
    near: boolean;
  }
  const wins: Win[] = [];
  for (const b of blocks) {
    const cols = Math.floor((b.w - 2) / COL_W);
    const floors = Math.floor((b.h - 3) / FLOOR_H);
    const startX = b.x - ((cols - 1) * COL_W) / 2;
    for (let f = 1; f < floors; f++) {
      for (let c = 0; c < cols; c++) {
        const lit = rand() < 0.16;
        const warm = rand() < 0.72;
        const base = new Color(lit ? (warm ? COLORS.warm : COLORS.cool)[Math.floor(rand() * (warm ? 3 : 2))]! : COLORS.windowOff);
        wins.push({ pos: new Vector3(startX + c * COL_W, f * FLOOR_H + 1.2, b.z + b.d / 2 + 0.06), state: lit ? 1 : 0, flash: 0, base, near: b.z > -110 });
      }
    }
  }
  const winGeo = new PlaneGeometry(1.25, 1.05);
  const winMat = new MeshBasicMaterial({ color: 0xffffff });
  disposables.push(winGeo, winMat);
  const winMesh = new InstancedMesh(winGeo, winMat, wins.length);
  const winColors = new Float32Array(wins.length * 3);
  wins.forEach((w, i) => {
    m.makeTranslation(w.pos.x, w.pos.y, w.pos.z);
    winMesh.setMatrixAt(i, m);
    w.base.toArray(winColors, i * 3);
  });
  winMesh.instanceColor = new InstancedBufferAttribute(winColors, 3);
  scene.add(winMesh);

  // Corridor lights: the thin cool strip along every floor that makes an HDB block readable at night.
  const strips: Array<{ x: number; y: number; z: number; w: number }> = [];
  for (const b of blocks) {
    const floors = Math.floor((b.h - 3) / FLOOR_H);
    for (let f = 1; f < floors; f++) if (rand() < 0.82) strips.push({ x: b.x, y: f * FLOOR_H + 0.15, z: b.z + b.d / 2 + 0.08, w: b.w - 1.2 });
  }
  const stripGeo = new PlaneGeometry(1, 0.16);
  const stripMat = new MeshBasicMaterial({ color: COLORS.corridor, transparent: true, opacity: 0.55 });
  disposables.push(stripGeo, stripMat);
  const stripMesh = new InstancedMesh(stripGeo, stripMat, strips.length);
  strips.forEach((s, i) => {
    dummy.position.set(s.x, s.y, s.z);
    dummy.scale.set(s.w, 1, 1);
    dummy.updateMatrix();
    stripMesh.setMatrixAt(i, dummy.matrix);
  });
  scene.add(stripMesh);

  const glow = glowTexture();
  disposables.push(glow);

  // Street lamps along the road in front, and red aviation lights on the tallest roofs.
  const lampPos: number[] = [];
  for (let x = -200; x <= 220; x += 13) lampPos.push(x, 0.8, 6, x + 6, 0.8, -36);
  const lampGeo = new BufferGeometry();
  lampGeo.setAttribute("position", new BufferAttribute(new Float32Array(lampPos), 3));
  const lampMat = new PointsMaterial({ color: COLORS.lamp, size: 5, sizeAttenuation: false, map: glow, transparent: true, depthWrite: false, blending: AdditiveBlending });
  disposables.push(lampGeo, lampMat);
  scene.add(new Points(lampGeo, lampMat));

  const tall = [...blocks].sort((a, b) => b.h - a.h).slice(0, 9);
  const avPos = new Float32Array(tall.length * 3);
  tall.forEach((b, i) => avPos.set([b.x + b.w / 2 - 1, b.h + 0.6, b.z], i * 3));
  const avGeo = new BufferGeometry();
  avGeo.setAttribute("position", new BufferAttribute(avPos, 3));
  const avMat = new PointsMaterial({ color: COLORS.aviation, size: 6, sizeAttenuation: false, map: glow, transparent: true, depthWrite: false, blending: AdditiveBlending });
  disposables.push(avGeo, avMat);
  scene.add(new Points(avGeo, avMat));

  // Far city lights on the horizon.
  const farN = 900;
  const far = new Float32Array(farN * 3);
  for (let i = 0; i < farN; i++) far.set([-420 + rand() * 840, 1 + Math.pow(rand(), 2.4) * 40, -330 - rand() * 120], i * 3);
  const farGeo = new BufferGeometry();
  farGeo.setAttribute("position", new BufferAttribute(far, 3));
  const farMat = new PointsMaterial({ color: 0xffd9a0, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: false });
  disposables.push(farGeo, farMat);
  scene.add(new Points(farGeo, farMat));

  // ===== BAGIAN 3: Enquiry packets =====
  interface Packet {
    on: boolean;
    t: number;
    speed: number;
    start: Vector3;
    lift: number;
    win: number;
  }
  const packets: Packet[] = Array.from({ length: MAX_PACKETS }, () => ({ on: false, t: 0, speed: 0.5, start: new Vector3(), lift: 30, win: 0 }));
  const trailPos = new Float32Array(MAX_PACKETS * TRAIL * 3);
  const trailCol = new Float32Array(MAX_PACKETS * TRAIL * 3);
  const trailGeo = new BufferGeometry();
  trailGeo.setAttribute("position", new BufferAttribute(trailPos, 3));
  trailGeo.setAttribute("color", new BufferAttribute(trailCol, 3));
  const trailMat = new PointsMaterial({ size: 10, sizeAttenuation: false, map: glow, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, fog: false });
  disposables.push(trailGeo, trailMat);
  const trail = new Points(trailGeo, trailMat);
  trail.frustumCulled = false;
  trail.renderOrder = 5;
  scene.add(trail);

  const headMat = new SpriteMaterial({ map: glow, color: COLORS.packet, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, fog: false });
  disposables.push(headMat);
  const heads = packets.map(() => {
    const s = new Sprite(headMat);
    s.scale.setScalar(6.5);
    s.visible = false;
    s.renderOrder = 6;
    scene.add(s);
    return s;
  });

  // Arrival ring at the phone.
  const ringGeo = new RingGeometry(0.92, 1, 48);
  const ringMat = new MeshBasicMaterial({ color: COLORS.packet, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false });
  disposables.push(ringGeo, ringMat);
  const ring = new Mesh(ringGeo, ringMat);
  ring.renderOrder = 7;
  scene.add(ring);
  let ringT = 1;

  const packetColor = new Color(COLORS.packet);
  const tmpA = new Vector3();
  const tmpB = new Vector3();
  const ctrl = new Vector3();
  function bezier(p: Packet, t: number, end: Vector3, out: Vector3) {
    ctrl.copy(p.start).lerp(end, 0.5);
    ctrl.y += p.lift;
    const u = 1 - t;
    out.set(0, 0, 0).addScaledVector(p.start, u * u).addScaledVector(ctrl, 2 * u * t).addScaledVector(end, t * t);
    return out;
  }
  const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  const nearIdx = wins.map((w, i) => (w.near ? i : -1)).filter((i) => i >= 0);
  const ndc = new Vector3();
  function pickWindow(): number {
    for (let tries = 0; tries < 24; tries++) {
      const i = nearIdx[Math.floor(Math.random() * nearIdx.length)]!;
      const w = wins[i]!;
      if (w.state === 2) continue;
      ndc.copy(w.pos).project(camera);
      if (ndc.x > -0.95 && ndc.x < 0.92 && ndc.y > -0.85 && ndc.y < 0.9 && ndc.z < 1) return i;
    }
    return -1;
  }

  let dirtyColors = false;
  function setWin(i: number, c: Color) {
    c.toArray(winColors, i * 3);
    dirtyColors = true;
  }
  const flashColor = new Color(COLORS.packet);
  const answered = new Color(COLORS.warm[0]);
  const scratch = new Color();

  function spawn() {
    const p = packets.find((x) => !x.on);
    if (!p) return;
    const i = pickWindow();
    if (i < 0) return;
    const w = wins[i]!;
    w.state = 2;
    w.flash = 1;
    setWin(i, flashColor);
    p.on = true;
    p.t = 0;
    p.win = i;
    p.start.copy(w.pos);
    p.lift = 14 + Math.random() * 26;
    p.speed = 0.42 + Math.random() * 0.22;
  }

  // ===== BAGIAN 4: Camera and the phone target =====
  const base = { pos: new Vector3(-10, 9, 190), look: new Vector3(18, 31, -80) };
  const pointer = new Vector2(0, 0);
  const pointerEased = new Vector2(0, 0);
  const anchorNdc = new Vector2(0.55, 0.1);
  const anchor = new Vector3();
  const look = new Vector3();
  function measureAnchor() {
    const el = anchorEl();
    const r = canvas.getBoundingClientRect();
    if (!el || r.width === 0) return;
    const a = el.getBoundingClientRect();
    const cx = a.left + a.width / 2 - r.left;
    const cy = a.top + a.height * 0.42 - r.top;
    anchorNdc.set((cx / r.width) * 2 - 1, -(cy / r.height) * 2 + 1);
  }
  function placeCamera(time: number) {
    pointerEased.lerp(pointer, 0.04);
    camera.position.set(base.pos.x + Math.sin(time * 0.045) * 7 + pointerEased.x * 5, base.pos.y + Math.sin(time * 0.06) * 1.2 + pointerEased.y * 2.5, base.pos.z);
    look.copy(base.look);
    look.x += pointerEased.x * 2;
    camera.lookAt(look);
    camera.updateMatrixWorld();
    // The phone's screen position, pushed 34 units in front of the camera.
    tmpA.set(anchorNdc.x, anchorNdc.y, 0.5).unproject(camera).sub(camera.position).normalize();
    anchor.copy(camera.position).addScaledVector(tmpA, 60);
    ring.position.copy(anchor);
    ring.quaternion.copy(camera.quaternion);
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Narrow screens: pull back so the blocks still fill the frame.
    camera.fov = w / h < 0.9 ? 52 : w / h < 1.3 ? 42 : 34;
    camera.updateProjectionMatrix();
    measureAnchor();
  }

  // ===== BAGIAN 5: Loop and quality =====
  let last = performance.now();
  let clock = 0;
  let spawnIn = 0.4;
  let raf = 0;
  let visible = true;
  let frameAvg = 16;
  let frames = 0;
  let lowQuality = false;

  function update(dt: number) {
    clock += dt;
    placeCamera(clock);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawn();
      spawnIn = (lowQuality ? 1.6 : 1) * SPAWN_EVERY * (0.6 + Math.random() * 0.8);
    }

    // Asking windows fade from hi-vis to a warm "answered" light.
    for (const p of packets) {
      if (!p.on) continue;
      const w = wins[p.win]!;
      if (w.flash > 0) {
        w.flash = Math.max(0, w.flash - dt * 0.5);
        scratch.copy(answered).lerp(flashColor, w.flash);
        setWin(p.win, scratch);
      }
    }

    let k = 0;
    packets.forEach((p, n) => {
      const head = heads[n]!;
      if (!p.on) {
        head.visible = false;
        for (let j = 0; j < TRAIL; j++, k++) trailCol.fill(0, k * 3, k * 3 + 3);
        return;
      }
      p.t += dt * p.speed;
      const t = Math.min(1, p.t);
      bezier(p, ease(t), anchor, tmpB);
      head.visible = true;
      head.position.copy(tmpB);
      for (let j = 0; j < TRAIL; j++, k++) {
        const tj = Math.max(0, t - j * 0.018);
        bezier(p, ease(tj), anchor, tmpA);
        tmpA.toArray(trailPos, k * 3);
        const f = (1 - j / TRAIL) * (lowQuality ? 0.7 : 1) * (t >= 1 ? 0 : 1);
        trailCol[k * 3] = packetColor.r * f;
        trailCol[k * 3 + 1] = packetColor.g * f;
        trailCol[k * 3 + 2] = packetColor.b * f;
      }
      if (t >= 1) {
        p.on = false;
        head.visible = false;
        const w = wins[p.win]!;
        w.state = 1;
        w.flash = 0;
        setWin(p.win, answered);
        ringT = 0;
        onArrive();
      }
    });
    trailGeo.attributes.position!.needsUpdate = true;
    trailGeo.attributes.color!.needsUpdate = true;

    if (ringT < 1) {
      ringT = Math.min(1, ringT + dt * 1.6);
      ring.scale.setScalar(1 + ringT * 5);
      ringMat.opacity = (1 - ringT) * 0.7;
    }

    // Aviation lights blink together, the way they do on real roofs.
    avMat.opacity = Math.sin(clock * 3.2) > 0.2 ? 1 : 0.12;

    // A few resting windows switch on or off now and then, so the city breathes.
    if (Math.random() < dt * 1.5) {
      const i = Math.floor(Math.random() * wins.length);
      const w = wins[i]!;
      if (w.state !== 2) {
        if (w.state === 0) {
          w.state = 1;
          setWin(i, new Color(COLORS.warm[Math.floor(Math.random() * 3)]!));
        } else {
          w.state = 0;
          setWin(i, new Color(COLORS.windowOff));
        }
      }
    }

    if (dirtyColors) {
      winMesh.instanceColor!.needsUpdate = true;
      dirtyColors = false;
    }
  }

  function adapt(ms: number) {
    frameAvg = frameAvg * 0.95 + ms * 0.05;
    frames++;
    if (frames < 90) return;
    if (frameAvg > 22 && dpr > 1) {
      dpr = 1;
      renderer.setPixelRatio(dpr);
      resize();
      frames = 0;
    } else if (frameAvg > 26 && !lowQuality) {
      lowQuality = true;
      renderer.setPixelRatio(0.75);
      resize();
      frames = 0;
    }
  }

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    const ms = now - last;
    // Cap at about 60 fps on 120 and 144 Hz screens.
    if (ms < 15.5) return;
    last = now;
    adapt(ms);
    update(Math.min(0.05, ms / 1000));
    renderer.render(scene, camera);
  }

  function start() {
    if (raf || reduced || !visible || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  // ===== BAGIAN 6: Mount and teardown =====
  resize();
  placeCamera(0);
  if (reduced) {
    // One still frame: a lit city, no motion.
    wins.forEach((w, i) => {
      if (w.near && Math.random() < 0.1) setWin(i, answered);
    });
    winMesh.instanceColor!.needsUpdate = true;
    renderer.render(scene, camera);
  }

  const ro = new ResizeObserver(() => {
    resize();
    if (reduced) {
      placeCamera(0);
      renderer.render(scene, camera);
    }
  });
  ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    if (visible) start();
    else stop();
  });
  io.observe(canvas);
  const onVis = () => (document.hidden ? stop() : start());
  document.addEventListener("visibilitychange", onVis);
  const onMove = (e: PointerEvent) => {
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  const onScroll = () => measureAnchor();
  window.addEventListener("scroll", onScroll, { passive: true });
  // The phone loads its widget after the scene starts; measure again once it settles.
  const remeasure = window.setTimeout(measureAnchor, 900);
  start();

  return {
    destroy() {
      stop();
      clearTimeout(remeasure);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      blockMesh.dispose();
      winMesh.dispose();
      stripMesh.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    },
  };
}
