/* ================================================================
   main1.js — DEM Visualization Engine v4
   Modes: Satellite | Wireframe | Elevation
   Environment: Background, Cinematic Rotate, Fog, Light
   ================================================================ */

// ─── RENDERER ───────────────────────────────────────────────────
const canvas = document.getElementById("terrain-canvas");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x050c14, 1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.6;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 1, 500000);

// ─── STATE ──────────────────────────────────────────────────────
let meshSolid = null,
  meshWire = null,
  meshElev = null;
let terrainTexture = null;
let vizMode = "satellite"; // 'satellite'|'wireframe'|'elevation'
let vertExag = 2.0;
let activePalIdx = 2; // viridis default
let currentLoc = null,
  elevData = null;

// Environment
let bgHex = 0x050c14;
let cinematicOn = false;
let cinematicSpeed = 0.5;
let cinematicAngle = 0;

// ─── ELEVATION PALETTES ─────────────────────────────────────────
const PALETTES = [
  {
    name: "Terrain",
    stops: [
      [0, "#041040"],
      [0.05, "#0a3278"],
      [0.12, "#228B22"],
      [0.4, "#55a032"],
      [0.6, "#c8a850"],
      [0.78, "#8c6440"],
      [0.9, "#6e5a50"],
      [1, "#f0f0ff"],
    ],
  },
  {
    name: "Thermal",
    stops: [
      [0, "#000080"],
      [0.25, "#0080ff"],
      [0.5, "#00ff80"],
      [0.75, "#ffff00"],
      [1, "#ff2000"],
    ],
  },
  {
    name: "Viridis",
    stops: [
      [0, "#440154"],
      [0.25, "#3b528b"],
      [0.5, "#21918c"],
      [0.75, "#5ec962"],
      [1, "#fde725"],
    ],
  },
  {
    name: "Plasma",
    stops: [
      [0, "#0d0887"],
      [0.25, "#7e03a8"],
      [0.5, "#cc4778"],
      [0.75, "#f89441"],
      [1, "#f0f921"],
    ],
  },
  {
    name: "Teal",
    stops: [
      [0, "#050c14"],
      [0.3, "#0d4f6e"],
      [0.6, "#7b2fff"],
      [0.85, "#00e5a0"],
      [1, "#ffffff"],
    ],
  },
  {
    name: "Snow",
    stops: [
      [0, "#1a2f4f"],
      [0.3, "#2d6a4f"],
      [0.6, "#74c69d"],
      [0.85, "#d8f3dc"],
      [1, "#ffffff"],
    ],
  },
  {
    name: "Desert",
    stops: [
      [0, "#2c1810"],
      [0.3, "#8b4513"],
      [0.6, "#d2691e"],
      [0.8, "#f4a460"],
      [1, "#fff8dc"],
    ],
  },
  {
    name: "Night",
    stops: [
      [0, "#000000"],
      [0.25, "#1a1a2e"],
      [0.5, "#16213e"],
      [0.8, "#0f3460"],
      [1, "#533483"],
    ],
  },
];

function lerpColor(t, stops) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i],
      [t1, c1] = stops[i + 1];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0 + 1e-9);
      const p = (s) => [
        parseInt(s.slice(1, 3), 16),
        parseInt(s.slice(3, 5), 16),
        parseInt(s.slice(5, 7), 16),
      ];
      const [r0, g0, b0] = p(c0),
        [r1, g1, b1] = p(c1);
      return new THREE.Color(
        (r0 + f * (r1 - r0)) / 255,
        (g0 + f * (g1 - g0)) / 255,
        (b0 + f * (b1 - b0)) / 255,
      );
    }
  }
  return new THREE.Color(stops.at(-1)[1]);
}

// ─── LIGHTS ─────────────────────────────────────────────────────
const ambLight = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambLight);
const sunLight = new THREE.DirectionalLight(0xfff8f0, 1.0);
sunLight.position.set(-2, 3, 1).normalize().multiplyScalar(60000);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(4096, 4096);
scene.add(sunLight);
const hemiLight = new THREE.HemisphereLight(0xffffff, 0x665544, 0.3);
scene.add(hemiLight);

// ─── ORIENTATION GIZMO (separate mini renderer/scene/camera) ────
// Mirrors the main camera's spherical.phi/theta so it rotates in sync,
// but orbits at a fixed small radius around its own local origin.
// Axis mapping (terrain built via PlaneGeometry.rotateX(-90°) + setY(h)):
//   Y = vertical/elevation, X & Z = horizontal plane.
//   Red   → +X  "E"  (East–West axis)
//   Blue  → +Z  "N"  (South–North axis)
//   Green → +Y  "Up" (elevation axis)
const gizmoCanvas = document.getElementById("gizmo-canvas");
const gizmoRenderer = new THREE.WebGLRenderer({
  canvas: gizmoCanvas,
  antialias: true,
  alpha: true,
});
gizmoRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
gizmoRenderer.setSize(118, 118, false);
gizmoRenderer.setClearColor(0x000000, 0);

const gizmoScene = new THREE.Scene();
const gizmoCamera = new THREE.PerspectiveCamera(45, 1, 0.1, 10);
const GIZMO_R = 3.4; // fixed orbit distance around the gizmo's own origin

function makeAxisLabel(text, hexColor) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  ctx.font = "bold 38px Ubuntu, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = hexColor;
  ctx.fillText(text, 32, 34);
  const tex = new THREE.CanvasTexture(c);
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }),
  );
  spr.scale.set(0.42, 0.42, 0.42);
  return spr;
}

function buildAxis(dir, color, label) {
  const group = new THREE.Group();
  const tip = dir.clone().multiplyScalar(0.78); // shorter arms leave room for labels

  const lineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    tip,
  ]);
  group.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color })));

  const tipDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 12, 12),
    new THREE.MeshBasicMaterial({ color }),
  );
  tipDot.position.copy(tip);
  group.add(tipDot);

  if (label) {
    const spr = makeAxisLabel(
      label,
      "#" + new THREE.Color(color).getHexString(),
    );
    spr.position.copy(tip.clone().multiplyScalar(1.32));
    group.add(spr);
  }

  return group;
}

gizmoScene.add(buildAxis(new THREE.Vector3(1, 0, 0), 0xff3b3b, "x")); // Red → +X
gizmoScene.add(buildAxis(new THREE.Vector3(0, 0, 1), 0x3b82ff, "y")); // Blue → +Z
gizmoScene.add(buildAxis(new THREE.Vector3(0, 1, 0), 0x00e5a0, "z")); // Green → +Y

function updateGizmo() {
  gizmoCamera.position.set(
    GIZMO_R * Math.sin(spherical.phi) * Math.sin(spherical.theta),
    GIZMO_R * Math.cos(spherical.phi),
    GIZMO_R * Math.sin(spherical.phi) * Math.cos(spherical.theta),
  );
  gizmoCamera.lookAt(0, 0, 0);
  gizmoRenderer.render(gizmoScene, gizmoCamera);
}

// ─── 2D HEADING COMPASS ─────────────────────────────────────────
// Fixed N/E/S/W dial; the needle rotates to point at true North (+Z)
// as the main camera orbits (driven by spherical.theta).
const compassNeedle = document.getElementById("compass-needle");
function updateCompassNeedle() {
  if (!compassNeedle) return;
  // theta=0 → camera faces -Z (North away from camera) → needle points up (0°).
  // As the camera orbits by theta, North's apparent screen angle rotates by -theta.
  const deg = (-spherical.theta * 180) / Math.PI;
  compassNeedle.style.transform = `rotate(${deg.toFixed(2)}deg)`;
}

// ─── BUILD GEOMETRY ─────────────────────────────────────────────
function buildGeometry(loc, N, palIdx) {
  if (palIdx === undefined) palIdx = activePalIdx;
  const sizeM = loc.area_km * 1000;
  const elevRange = loc.max_elev - loc.min_elev;
  const GRID = loc.grid;

  const geo = new THREE.PlaneGeometry(sizeM, sizeM, N - 1, N - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  let minH = Infinity,
    maxH = -Infinity;

  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / sizeM + 0.5;
    const v = pos.getZ(i) / sizeM + 0.5;
    const xi = Math.min(GRID - 1, Math.floor(u * GRID));
    const yi = Math.min(GRID - 1, Math.floor(v * GRID));
    const raw = elevData[yi * GRID + xi];
    // Clamp extreme values (spike protection)
    const h =
      (loc.min_elev + Math.max(0, Math.min(1, raw)) * elevRange) * vertExag;
    pos.setY(i, h);
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }

  const pal = PALETTES[palIdx].stops;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minH) / (maxH - minH || 1);
    const c = lerpColor(t, pal);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return { geo, minH, maxH };
}

// ─── BUILD MESH ─────────────────────────────────────────────────
function buildMesh() {
  if (!currentLoc || !elevData) return;

  // Cleanup all mesh layers
  [meshSolid, meshWire, meshElev].forEach((o) => {
    if (o) {
      scene.remove(o);
      o.geometry.dispose();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material.dispose();
    }
  });
  meshSolid = meshWire = meshElev = null;

  const loc = currentLoc;
  const res = parseInt(document.getElementById("mesh-res").value) || 256;
  const N = Math.min(loc.grid, res);

  // Trong mode Satellite mà chưa có texture thật, dùng palette "Terrain"
  // (chỉ số 0 — xanh lá/nâu/đỉnh trắng) làm màu tạm thay vì palette đang
  // chọn ở mục Elevation, để nhìn gần với ảnh vệ tinh hơn là cầu vồng.
  const hasTexture =
    vizMode === "satellite" && !!(terrainTexture && terrainTexture.image);
  const palOverride = vizMode === "satellite" && !hasTexture ? 0 : activePalIdx;
  const { geo, minH, maxH } = buildGeometry(loc, N, palOverride);

  if (vizMode === "satellite") {
    // ── Solid satellite ──
    const mat = new THREE.MeshStandardMaterial({
      map: hasTexture ? terrainTexture : null,
      vertexColors: hasTexture ? false : true,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.0,
    });
    meshSolid = new THREE.Mesh(geo, mat);
    meshSolid.castShadow = meshSolid.receiveShadow = true;
    scene.add(meshSolid);

    if (hasTexture) {
      hideTextureNotice();
    } else {
      showSatelliteFallbackNotice(loc);
    }
    // (Đã bỏ wireframe overlay để texture satellite hiển thị sạch, không bị
    //  lưới tam giác phủ lên — bật lại nếu muốn xem cấu trúc mesh)
  } else if (vizMode === "wireframe") {
    hideTextureNotice();
    // ── Pure wireframe triangle mesh ──
    // Solid dark base
    const baseMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0,
      transparent: true,
      opacity: 0.3,
    });
    meshElev = new THREE.Mesh(geo.clone(), baseMat);
    scene.add(meshElev);

    // Bright wireframe lines
    const wMat = new THREE.MeshBasicMaterial({
      color: 0x00e5a0,
      wireframe: true,
    });
    meshSolid = new THREE.Mesh(geo, wMat);
    scene.add(meshSolid);
  } else {
    // elevation colormap
    hideTextureNotice();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.08,
    });
    meshElev = new THREE.Mesh(geo, mat);
    meshElev.castShadow = true;
    scene.add(meshElev);
  }

  document.getElementById("min-elev").textContent =
    Math.round(minH / vertExag) + "m";
  document.getElementById("max-elev").textContent =
    Math.round(maxH / vertExag) + "m";
  document.getElementById("resolution").textContent = N + " × " + N;
}

// ─── TEXTURE STATUS NOTICE (hiển thị rõ khi không load được ảnh vệ tinh) ──
let noticeEl = null;
let noticeDismissed = false;
function ensureNoticeEl() {
  if (noticeEl) return noticeEl;
  noticeEl = document.createElement("div");
  noticeEl.id = "texture-notice";
  noticeEl.style.cssText = [
    "position:absolute",
    "top:18px",
    "left:116px",
    "right:18px",
    "max-width:520px",
    "background:rgba(8,15,26,0.92)",
    "border:1px solid #0d2235",
    "border-left:3px solid #00e5a0",
    "color:#c8d8e8",
    'font-family:"Exo 2",sans-serif',
    "font-size:12px",
    "line-height:1.5",
    "padding:10px 36px 10px 12px",
    "border-radius:3px",
    "z-index:20",
    "display:none",
    "box-shadow:0 4px 18px rgba(0,0,0,0.4)",
  ].join(";");
  const msgEl = document.createElement("div");
  msgEl.className = "notice-msg";
  const closeBtn = document.createElement("span");
  closeBtn.textContent = "✕";
  closeBtn.style.cssText =
    "position:absolute;top:8px;right:10px;cursor:pointer;color:#4a6080;font-size:12px;";
  closeBtn.onclick = () => {
    noticeEl.style.display = "none";
    noticeDismissed = true;
  };
  noticeEl.appendChild(msgEl);
  noticeEl.appendChild(closeBtn);
  document.getElementById("viewport").appendChild(noticeEl);
  return noticeEl;
}
function showTextureNotice(html) {
  const el = ensureNoticeEl();
  el.querySelector(".notice-msg").innerHTML = html;
  el.style.display = "block";
}
function hideTextureNotice() {
  if (noticeEl) noticeEl.style.display = "none";
}
function showSatelliteFallbackNotice(loc) {
  if (noticeDismissed) return; // người dùng đã đóng — không lặp lại khi chỉ chỉnh slider
  if (loc && loc.texture_file) {
    showTextureNotice(
      "⚠ Không tìm thấy file <b>" +
        loc.texture_file +
        "</b>.<br>" +
        "Đặt file ảnh vệ tinh này cùng thư mục với <b>index.html</b>, hoặc bấm " +
        '<b>"Upload Satellite Texture"</b> ở panel bên phải. Đang hiển thị tạm bằng màu địa hình tự nhiên.',
    );
  } else {
    showTextureNotice(
      '⚠ Chưa có ảnh vệ tinh cho địa điểm này. Bấm <b>"Upload Satellite Texture"</b> ở panel bên phải ' +
        "để chọn ảnh từ máy. Đang hiển thị tạm bằng màu địa hình tự nhiên.",
    );
  }
}

// ─── TEXTURE LOADING (Blob-based, robust với base64 lớn) ─────────
function dataURLtoBlob(dataURL) {
  const parts = dataURL.split(",");
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const b64 = parts[1];
  const byteChars = atob(b64);
  const byteArr = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++)
    byteArr[i] = byteChars.charCodeAt(i);
  return new Blob([byteArr], { type: mime });
}

function loadTextureFromFile(filePath, key, fallbackDataURL) {
  if (!filePath) {
    console.warn("No texture file path for", key, "— using elevation colormap");
    return;
  }
  if (vizMode === "satellite") {
    showTextureNotice("⏳ Loading satellite of <b>" + filePath + "</b>…");
  }
  const loader = new THREE.TextureLoader();
  loader.load(
    filePath,
    (tex) => {
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      terrainTexture = tex;
      const img = tex.image;
      console.log(
        "✓ Texture file loaded for",
        key,
        filePath,
        img ? img.width + "x" + img.height : "",
      );
      hideTextureNotice();
      buildMesh();
    },
    undefined,
    (err) => {
      console.error(
        "✗ Texture file FAILED to load for",
        key,
        filePath,
        "— check that the file sits in the same folder as index.html/main.js",
        err,
      );
      if (fallbackDataURL) {
        console.warn("↪ Falling back to embedded base64 texture for", key);
        loadTextureFromDataURL(fallbackDataURL, key);
      } else if (vizMode === "satellite") {
        showSatelliteFallbackNotice(currentLoc);
      }
    },
  );
}

function loadTextureFromDataURL(dataURL, key) {
  if (!dataURL) {
    console.warn("No texture data for", key, "— using elevation colormap");
    if (vizMode === "satellite") showSatelliteFallbackNotice(currentLoc);
    return;
  }
  try {
    const blob = dataURLtoBlob(dataURL);
    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.needsUpdate = true;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      terrainTexture = tex;
      console.log(
        "✓ Texture loaded for",
        key,
        img.width + "x" + img.height,
        "(blob size:",
        blob.size,
        "bytes)",
      );
      URL.revokeObjectURL(objUrl);
      hideTextureNotice();
      buildMesh();
    };
    img.onerror = (e) => {
      console.error("✗ Image decode FAILED for", key, e);
      URL.revokeObjectURL(objUrl);
    };
    img.src = objUrl;
  } catch (e) {
    console.error("✗ Texture conversion FAILED for", key, e.message, e.stack);
  }
}

function loadLocation(key) {
  const loc = LOCATIONS[key];
  if (!loc) return;
  currentLoc = loc;
  elevData = new Float32Array(loc.data);

  vertExag = loc.default_exag;
  document.getElementById("vex").value = vertExag;
  document.getElementById("vex-val").textContent = vertExag.toFixed(1) + "×";
  document.getElementById("min-elev").textContent = loc.min_elev + "m";
  document.getElementById("max-elev").textContent = loc.max_elev + "m";
  document.getElementById("resolution").textContent =
    loc.grid + " × " + loc.grid;

  // Load texture: nếu location có texture_file (ảnh ngoài, ví dụ hallasan_texture.png
  // nằm cùng thư mục với index.html/main.js) thì load file đó trực tiếp qua
  // THREE.TextureLoader. Nếu không, dùng base64 nhúng sẵn trong data.js (cách cũ).
  terrainTexture = null;
  noticeDismissed = false;
  buildMesh();
  if (loc.texture_file) {
    loadTextureFromFile(loc.texture_file, key, loc.texture);
  } else {
    loadTextureFromDataURL(loc.texture, key);
  }
  resetCamera(loc);
}

// ─── CAMERA ─────────────────────────────────────────────────────
let isDragging = false,
  dragButton = -1,
  prevMouse = { x: 0, y: 0 };
let spherical = { phi: Math.PI / 5, theta: -Math.PI / 6, r: 30000 };
let pan = { x: 0, y: 0 };

function resetCamera(loc) {
  spherical.r = loc.area_km * 1000 * 1;
  spherical.phi = Math.PI / 5;
  spherical.theta = -Math.PI / 6;
  pan = { x: 0, y: 0 };
  applyCamera();
}
function applyCamera() {
  camera.position.set(
    pan.x + spherical.r * Math.sin(spherical.phi) * Math.sin(spherical.theta),
    pan.y + spherical.r * Math.cos(spherical.phi),
    spherical.r * Math.sin(spherical.phi) * Math.cos(spherical.theta),
  );
  camera.lookAt(pan.x, pan.y * 0.2, 0);
  updateGizmo();
  updateCompassNeedle();
}
function updateFog() {
  if (!currentLoc) return;
  if (fogEnabled)
    scene.fog = new THREE.FogExp2(
      bgHex,
      0.000002 / Math.max(1, currentLoc.area_km * 0.1),
    );
  else scene.fog = null;
}

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("mousedown", (e) => {
  isDragging = true;
  dragButton = e.button;
  prevMouse = { x: e.clientX, y: e.clientY };
});
window.addEventListener("mouseup", () => {
  isDragging = false;
  dragButton = -1;
});
window.addEventListener("mousemove", (e) => {
  if (!isDragging) return;
  const dx = e.clientX - prevMouse.x,
    dy = e.clientY - prevMouse.y;
  if (dragButton === 2) {
    const sp = spherical.r * 0.0008;
    pan.x -= dx * sp;
    pan.y += dy * sp;
  } else {
    spherical.theta -= dx * 0.008;
    spherical.phi = Math.max(
      0.04,
      Math.min(Math.PI / 2 - 0.01, spherical.phi - dy * 0.006),
    );
  }
  prevMouse = { x: e.clientX, y: e.clientY };
  applyCamera();
});
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    spherical.r = Math.max(
      200,
      Math.min(120000, spherical.r * (e.deltaY > 0 ? 1.08 : 0.93)),
    );
    applyCamera();
  },
  { passive: false },
);
let touches = {};
canvas.addEventListener("touchstart", (e) => {
  [...e.touches].forEach(
    (t) => (touches[t.identifier] = { x: t.clientX, y: t.clientY }),
  );
  isDragging = true;
});
canvas.addEventListener("touchend", (e) => {
  [...e.changedTouches].forEach((t) => delete touches[t.identifier]);
  if (!Object.keys(touches).length) isDragging = false;
});
canvas.addEventListener(
  "touchmove",
  (e) => {
    e.preventDefault();
    if (e.touches.length === 1) {
      const t = e.touches[0],
        p = touches[t.identifier];
      if (!p) return;
      spherical.theta -= (t.clientX - p.x) * 0.01;
      spherical.phi = Math.max(
        0.04,
        Math.min(Math.PI / 2 - 0.01, spherical.phi - (t.clientY - p.y) * 0.008),
      );
      touches[t.identifier] = { x: t.clientX, y: t.clientY };
    } else if (e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]];
      const pa = touches[a.identifier],
        pb = touches[b.identifier];
      if (pa && pb) {
        const d0 = Math.hypot(pa.x - pb.x, pa.y - pb.y),
          d1 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        spherical.r = Math.max(200, Math.min(120000, spherical.r * (d0 / d1)));
      }
      touches[a.identifier] = { x: a.clientX, y: a.clientY };
      touches[b.identifier] = { x: b.clientX, y: b.clientY };
    }
    applyCamera();
  },
  { passive: false },
);

// ─── RESIZE & RENDER ────────────────────────────────────────────
function resize() {
  const vp = document.getElementById("viewport");
  renderer.setSize(vp.clientWidth, vp.clientHeight);
  camera.aspect = vp.clientWidth / vp.clientHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

function animate() {
  requestAnimationFrame(animate);
  if (cinematicOn) {
    cinematicAngle += cinematicSpeed * 0.0008;
    spherical.theta = cinematicAngle;
    applyCamera();
  }
  renderer.render(scene, camera);
}
animate();

// ─── UI CALLBACKS ───────────────────────────────────────────────
function loadSampleLocation(key) {
  if (key) loadLocation(key);
}

function updateTerrain() {
  vertExag = parseFloat(document.getElementById("vex").value);
  document.getElementById("vex-val").textContent = vertExag.toFixed(1) + "×";
  document.getElementById("res-val").textContent =
    document.getElementById("mesh-res").value + "px";
  buildMesh();
}

function setVizMode(mode) {
  vizMode = mode;
  document
    .getElementById("sat-btn")
    .classList.toggle("active", mode === "satellite");
  document
    .getElementById("wf-btn")
    .classList.toggle("active", mode === "wireframe");
  document
    .getElementById("elev-btn")
    .classList.toggle("active", mode === "elevation");
  buildMesh();
}

// Environment
function setBgColor(val) {
  bgHex = parseInt(val.replace("#", ""), 16);
  renderer.setClearColor(bgHex, 1);
  updateFog();
}

function setCinematic(on) {
  cinematicOn = on;
  if (!on) cinematicAngle = spherical.theta;
}
function setCinematicSpeed(val) {
  cinematicSpeed = parseFloat(val);
  document.getElementById("cin-speed-val").textContent =
    parseFloat(val).toFixed(1);
}
function setSunAngle(val) {
  const a = (parseFloat(val) * Math.PI) / 180;
  sunLight.position
    .set(Math.cos(a) * 2, -1, Math.sin(a) * 2)
    .normalize()
    .multiplyScalar(60000);
}
function setExposure(val) {
  renderer.toneMappingExposure = parseFloat(val);
  document.getElementById("exp-val").textContent = parseFloat(val).toFixed(1);
}

// Palette
function buildPalettes() {
  const g = document.getElementById("palette-grid");
  g.innerHTML = "";
  PALETTES.forEach((p, i) => {
    const s = document.createElement("div");
    s.className = "swatch" + (i === activePalIdx ? " active" : "");
    const lo = p.stops[0][1],
      mi = p.stops[Math.floor(p.stops.length / 2)][1],
      hi = p.stops.at(-1)[1];
    s.style.background = `linear-gradient(135deg,${lo},${mi},${hi})`;
    s.title = p.name;
    s.onclick = () => {
      activePalIdx = i;
      buildPalettes();
      buildElevBar();
      if (vizMode === "elevation") buildMesh();
    };
    g.appendChild(s);
  });
}
function buildElevBar() {
  const bar = document.getElementById("elev-bar");
  bar.innerHTML = "";
  for (let i = 0; i < 21; i++) {
    const c = lerpColor(i / 20, PALETTES[activePalIdx].stops);
    const d = document.createElement("div");
    d.className = "elev-dot";
    d.style.flex = "1";
    d.style.background = "#" + c.getHexString();
    bar.appendChild(d);
  }
}
buildElevBar();
buildPalettes();

// Upload
document.getElementById("dem-upload").addEventListener("change", function (e) {
  const file = e.target.files[0];
  if (!file) return;
  new FileReader().onload = (ev) => {
    try {
      const j = JSON.parse(ev.target.result);
      if (!j.data) return;
      currentLoc = {
        name: file.name,
        subtitle: "Custom",
        min_elev: j.min_elev || 0,
        max_elev: j.max_elev || 500,
        area_km: 10,
        default_exag: 2,
        grid: j.width,
        data: j.data,
        texture: null,
      };
      elevData = new Float32Array(j.data);
      vertExag = 2;
      terrainTexture = null;
      noticeDismissed = false;
      buildMesh();
      resetCamera(currentLoc);
      if (vizMode === "satellite") showSatelliteFallbackNotice(currentLoc);
    } catch (e) {
      alert(e);
    }
  };
  new FileReader().readAsText(file);
});
document.getElementById("tex-upload").addEventListener("change", function (e) {
  const file = e.target.files[0];
  if (!file) return;
  new THREE.TextureLoader().load(URL.createObjectURL(file), (tex) => {
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    terrainTexture = tex;
    setVizMode("satellite");
  });
});

function exportIMG() {
  renderer.render(scene, camera);
  const a = document.createElement("a");
  a.download = (currentLoc?.name || "dem") + ".png";
  a.href = canvas.toDataURL("image/png");
  a.click();
}
function exportSTL() {
  alert("STL export requires server-side processing.");
}

// ─── INIT ───────────────────────────────────────────────────────
(function init() {
  const sel = document.getElementById("sample-location");
  while (sel.options.length > 1) sel.remove(1);
  Object.entries(LOCATIONS).forEach(([k, loc]) => {
    const o = document.createElement("option");
    o.value = k;
    o.textContent = loc.name + (loc.subtitle ? " — " + loc.subtitle : "");
    sel.appendChild(o);
  });
  sel.value = DEFAULT_LOCATION;
  document.getElementById("sat-btn").classList.add("active");
  loadLocation(DEFAULT_LOCATION);
})();
