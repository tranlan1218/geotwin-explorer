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
  meshElev = null,
  meshSkirt = null;
let basemapOn = true;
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

// Golden Sky (golden-sky.js) — chỉ bật ở mode Satellite để không làm lệch
// màu của Elevation colormap và Wireframe.
let goldenSky = null;
let skyOn = true;
let lookY = 0; // độ cao điểm nhìn; 0 = như cũ
let baseExposure = 0.6; // giá trị slider Exposure
let sunAzimuth = (225 * Math.PI) / 180; // giá trị slider Sun Angle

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

// Mặt trời khi tắt Golden Sky: luôn ở trên cao (~53°), slider chỉ đổi hướng.
function placeBaseSun(target, degrees) {
  const a = (degrees * Math.PI) / 180;
  return target
    .set(Math.cos(a) * Math.sqrt(5), 3, Math.sin(a) * Math.sqrt(5))
    .normalize()
    .multiplyScalar(60000);
}

// ─── LIGHTS ─────────────────────────────────────────────────────
const ambLight = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambLight);
const sunLight = new THREE.DirectionalLight(0xfff8f0, 1.0);
placeBaseSun(sunLight.position, 225); // khớp giá trị ban đầu của slider Sun Angle
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(4096, 4096);
scene.add(sunLight);
const hemiLight = new THREE.HemisphereLight(0xffffff, 0x665544, 0.3);
scene.add(hemiLight);

// Kích thước thật của DEM (mét). Ô vuông cũ chỉ có area_km vẫn dùng được.
function demSize(loc) {
  const w = (loc.width_km || loc.area_km) * 1000;
  const h = (loc.height_km || loc.area_km) * 1000;
  return { w, h, max: Math.max(w, h) };
}

// ─── SATELLITE BASEMAP ──────────────────────────────────────────
const basemap = createBasemap(scene, {
  anisotropy: renderer.capabilities.getMaxAnisotropy(),
  onChange: () => buildMesh(),
  onError: () => {
    console.warn("Satellite basemap could not be loaded");
    if (basemapOn)
      showTextureNotice(
        "⚠ Satellite basemap could not be loaded. It needs an internet connection.",
      );
  },
});
function basemapShown() {
  return basemapOn && basemap.isReady();
}

// ─── GOLDEN SKY ─────────────────────────────────────────────────
goldenSky = createGoldenSky(scene);
goldenSky.setAzimuth(sunAzimuth);

// Ánh sáng gốc, dùng lại khi tắt Golden Sky
const baseLight = {
  ambient: ambLight.intensity,
  sunColor: sunLight.color.clone(),
  sunIntensity: sunLight.intensity,
  sunPosition: sunLight.position.clone(),
  hemiSky: hemiLight.color.clone(),
  hemiGround: hemiLight.groundColor.clone(),
  hemiIntensity: hemiLight.intensity,
};

function skyActive() {
  return skyOn && vizMode === "satellite";
}

// Đặt ánh sáng, exposure và không gian màu theo trạng thái Golden Sky.
function applyEnvironment() {
  const on = skyActive();
  goldenSky.setVisible(on);
  renderer.outputEncoding = on ? THREE.sRGBEncoding : THREE.LinearEncoding;
  if (terrainTexture) terrainTexture.encoding = renderer.outputEncoding;

  if (!on) {
    renderer.toneMappingExposure = baseExposure;
    ambLight.intensity = baseLight.ambient;
    sunLight.color.copy(baseLight.sunColor);
    sunLight.intensity = baseLight.sunIntensity;
    sunLight.position.copy(baseLight.sunPosition);
    sunLight.castShadow = false;
    hemiLight.color.copy(baseLight.hemiSky);
    hemiLight.groundColor.copy(baseLight.hemiGround);
    hemiLight.intensity = baseLight.hemiIntensity;
    return;
  }

  const p = goldenSky.params;
  renderer.toneMappingExposure = (p.exposure * baseExposure) / 0.6;
  ambLight.intensity = 0;
  // r128 dùng đơn vị ánh sáng cũ, nên cường độ chia cho PI
  sunLight.color.copy(p.sunColor);
  sunLight.intensity = p.sunIntensity / Math.PI;
  hemiLight.color.copy(p.hemiSky);
  hemiLight.groundColor.copy(p.hemiGround);
  hemiLight.intensity = p.hemiIntensity * 1.4;

  // Bóng núi: khung bóng phủ trọn ô DEM
  const size = currentLoc ? demSize(currentLoc).max : 20000;
  sunLight.position.copy(goldenSky.lightDir).multiplyScalar(size * 1.5);
  sunLight.castShadow = true;
  const cam = sunLight.shadow.camera;
  cam.left = cam.bottom = -size * 0.75;
  cam.right = cam.top = size * 0.75;
  cam.near = size * 0.1;
  cam.far = size * 3;
  cam.updateProjectionMatrix();
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.radius = 2;
  // Bóng chỉ đổi khi nắng hoặc địa hình đổi, không cần vẽ lại mỗi khung hình
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
}

// Góc nhìn thấp, mặt trời lệch trái khung hình
function frameSky() {
  const peak = currentLoc.max_elev * vertExag;
  spherical.r = Math.max(demSize(currentLoc).max * 0.42, peak * 2.7);
  spherical.phi = Math.acos(Math.min(0.5, (peak * 0.8) / spherical.r));
  lookY = peak * 0.55;
  spherical.theta = Math.atan2(-Math.cos(sunAzimuth), -Math.sin(sunAzimuth)) - 0.4;
  cinematicAngle = spherical.theta;
}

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
  const { w: sizeX, h: sizeZ } = demSize(loc);
  const elevRange = loc.max_elev - loc.min_elev;
  const GRID = loc.grid;
  const area = loc.valid_area;

  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, N - 1, N - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uvs = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);

  const heightAt = (u, v) => {
    const xi = Math.min(GRID - 1, Math.floor(u * GRID));
    const yi = Math.min(GRID - 1, Math.floor(v * GRID));
    const raw = elevData[yi * GRID + xi]; // NaN = NoData
    // Clamp extreme values (spike protection)
    return (loc.min_elev + Math.max(0, Math.min(1, raw)) * elevRange) * vertExag;
  };

  const valid = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / sizeX + 0.5;
    const v = pos.getZ(i) / sizeZ + 0.5;
    const h = heightAt(u, v);
    valid[i] = !Number.isNaN(h) && (!area || pointInPolygon(u, v, area)) ? 1 : 0;
    pos.setY(i, Number.isNaN(h) ? loc.min_elev * vertExag : h);
  }

  // Đỉnh nằm ngay ngoài đường bao được kéo về đường bao, để mép không bị răng cưa
  if (area) {
    const inside = valid.slice();
    for (let i = 0; i < pos.count; i++) {
      if (inside[i]) continue;
      const c = i % N,
        r = (i - c) / N;
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr++)
        for (let dc = -1; dc <= 1 && !near; dc++) {
          const rr = r + dr,
            cc = c + dc;
          near = rr >= 0 && cc >= 0 && rr < N && cc < N && !!inside[rr * N + cc];
        }
      if (!near) continue;
      const [u, v] = nearestOnPolygon(
        pos.getX(i) / sizeX + 0.5,
        pos.getZ(i) / sizeZ + 0.5,
        area,
      );
      pos.setXYZ(i, (u - 0.5) * sizeX, heightAt(u, v), (v - 0.5) * sizeZ);
      uvs.setXY(i, u, 1 - v);
      valid[i] = 1;
    }
  }

  // Chỉ giữ tam giác có đủ dữ liệu, đồng thời tìm các cạnh biên
  const index = [];
  const edges = [0, 1, 2].map(() => new Uint8Array(N * N)); // ngang, dọc, chéo
  for (let r = 0; r < N - 1; r++)
    for (let c = 0; c < N - 1; c++) {
      const a = r * N + c,
        b = a + N,
        d = a + 1,
        e = b + 1;
      if (valid[a] && valid[b] && valid[d]) {
        index.push(a, b, d);
        edges[0][a]++;
        edges[1][a]++;
        edges[2][a]++;
      }
      if (valid[b] && valid[e] && valid[d]) {
        index.push(b, e, d);
        edges[0][b]++;
        edges[1][d]++;
        edges[2][a]++;
      }
    }
  geo.setIndex(index);
  const border = [];
  for (let i = 0; i < N * N; i++) {
    if (edges[0][i] === 1) border.push(i, i + 1);
    if (edges[1][i] === 1) border.push(i, i + N);
    if (edges[2][i] === 1) border.push(i + N, i + 1);
  }

  let minH = Infinity,
    maxH = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (!valid[i]) continue;
    const h = pos.getY(i);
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
  return { geo, minH, maxH, border };
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

function nearestOnPolygon(x, y, poly) {
  let best = null,
    bestD = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j],
      dx = poly[i][0] - ax,
      dy = poly[i][1] - ay;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)),
    );
    const px = ax + t * dx,
      py = ay + t * dy,
      d = (px - x) ** 2 + (py - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = [px, py];
    }
  }
  return best;
}

// Dải mỏng dưới mép DEM, che khe hở nhỏ giữa lưới DEM và lưới bản đồ nền.
// Dùng lại màu, ảnh và pháp tuyến của mép nên không lộ thành một bức tường.
function buildSkirt(geo, border, depth) {
  const src = geo.attributes;
  const out = { position: [], normal: [], uv: [], color: [] };
  const put = (i, dy) => {
    out.position.push(src.position.getX(i), src.position.getY(i) - dy, src.position.getZ(i));
    out.normal.push(src.normal.getX(i), src.normal.getY(i), src.normal.getZ(i));
    out.uv.push(src.uv.getX(i), src.uv.getY(i));
    out.color.push(src.color.getX(i), src.color.getY(i), src.color.getZ(i));
  };
  const index = [];
  for (let i = 0; i < border.length; i += 2) {
    const n = i * 2;
    put(border[i], 0);
    put(border[i], depth);
    put(border[i + 1], 0);
    put(border[i + 1], depth);
    index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3); // hai chiều, thấy từ cả hai phía
    index.push(n, n + 2, n + 1, n + 2, n + 3, n + 1);
  }
  const g = new THREE.BufferGeometry();
  for (const name in out)
    g.setAttribute(name, new THREE.Float32BufferAttribute(out[name], name === "uv" ? 2 : 3));
  g.setIndex(index);
  return g;
}

// Vật liệu cho DEM và bản đồ nền, để cả hai cùng ánh sáng và sương
function surfaceMaterial(options, fadeHalf) {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.0,
    ...options,
  });
  if (skyActive()) goldenSky.patchMaterial(mat, fadeHalf);
  return mat;
}

// Ảnh của DEM mờ dần ở sát mép để hòa vào ảnh nền (tông màu hai ảnh khác nhau).
// Màu đỉnh trắng, chỉ dùng kênh alpha: 0 ở mép, 1 từ khoảng EDGE_FADE trở vào.
const EDGE_FADE = 0.05; // theo cạnh dài của DEM
let edgeAlpha = null; // { loc, N, data }: không phụ thuộc độ phóng đại
function edgeAlphaAttribute(geo, border, N) {
  if (!edgeAlpha || edgeAlpha.loc !== currentLoc || edgeAlpha.N !== N) {
    const pos = geo.attributes.position;
    const reach = demSize(currentLoc).max * EDGE_FADE;
    const step = 2 * Math.max(1, Math.ceil(border.length / 2 / 600));
    const bx = [],
      bz = [];
    for (let i = 0; i < border.length; i += step) {
      bx.push(pos.getX(border[i]));
      bz.push(pos.getZ(border[i]));
    }
    const onEdge = new Set(border);
    const data = new Float32Array(pos.count * 4).fill(1);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i);
      let near = reach * reach;
      for (let k = 0; k < bx.length; k++) {
        const d = (bx[k] - x) ** 2 + (bz[k] - z) ** 2;
        if (d < near) near = d;
      }
      const t = onEdge.has(i) ? 0 : Math.sqrt(near) / reach;
      data[i * 4 + 3] = t * t * (3 - 2 * t);
    }
    edgeAlpha = { loc: currentLoc, N, data };
  }
  return new THREE.BufferAttribute(edgeAlpha.data, 4);
}

// Vẽ bản đồ nền nối liền với mép DEM. Trả về độ cao thấp nhất đang hiển thị.
function updateBasemap(geo, border, minH, N) {
  const shown = basemapShown();
  const draped = !!(terrainTexture && terrainTexture.isEsri && vizMode === "satellite");
  document.getElementById("basemap-credit").hidden = !shown && !draped;
  if (!shown) {
    basemap.hide();
    return minH;
  }
  const loc = currentLoc;
  const { w, h, max } = demSize(loc);
  const pos = geo.attributes.position;
  const edge = [];
  for (let i = 0; i < border.length; i += 2)
    edge.push(pos.getX(border[i]), pos.getZ(border[i]), pos.getY(border[i]) / vertExag);

  const raw = (x, z) => {
    const G = loc.grid;
    const c = Math.min(G - 1, Math.floor((x / w + 0.5) * G));
    const r = Math.min(G - 1, Math.floor((z / h + 0.5) * G));
    return elevData[r * G + c];
  };
  const dem = {
    border: edge,
    fade: max * EDGE_FADE,
    size: max,
    min: minH / vertExag,
    inside: (x, z) =>
      Math.abs(x) <= w / 2 &&
      Math.abs(z) <= h / 2 &&
      !Number.isNaN(raw(x, z)) &&
      (!loc.valid_area || pointInPolygon(x / w + 0.5, z / h + 0.5, loc.valid_area)),
    height: (x, z) =>
      loc.min_elev + Math.max(0, Math.min(1, raw(x, z))) * (loc.max_elev - loc.min_elev),
  };
  const lowest = basemap.show(dem, N, vertExag, renderer.outputEncoding, (map) =>
    surfaceMaterial({ map, roughness: 1 }, basemap.extent()),
  );
  return lowest * vertExag;
}

// ─── BUILD MESH ─────────────────────────────────────────────────
function buildMesh() {
  if (!currentLoc || !elevData) return;

  // Cleanup all mesh layers
  [meshSolid, meshWire, meshElev, meshSkirt].forEach((o) => {
    if (o) {
      scene.remove(o);
      o.geometry.dispose();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material.dispose();
    }
  });
  meshSolid = meshWire = meshElev = meshSkirt = null;

  applyEnvironment();

  const loc = currentLoc;
  const res = parseInt(document.getElementById("mesh-res").value) || 256;
  const N = Math.min(loc.grid, res);

  // Trong mode Satellite mà chưa có texture thật, dùng palette "Terrain"
  // (chỉ số 0 — xanh lá/nâu/đỉnh trắng) làm màu tạm thay vì palette đang
  // chọn ở mục Elevation, để nhìn gần với ảnh vệ tinh hơn là cầu vồng.
  const hasTexture =
    vizMode === "satellite" && !!(terrainTexture && terrainTexture.image);
  const palOverride = vizMode === "satellite" && !hasTexture ? 0 : activePalIdx;
  const { geo, minH, maxH, border } = buildGeometry(loc, N, palOverride);
  const size = demSize(loc);
  const lowest = updateBasemap(geo, border, minH, N);
  if (skyActive()) goldenSky.fit(size.max, lowest, maxH, basemapShown());

  if (vizMode === "satellite") {
    // ── Solid satellite ──
    const blendEdge = hasTexture && basemapShown();
    if (blendEdge) geo.setAttribute("color", edgeAlphaAttribute(geo, border, N));
    const mat = surfaceMaterial(
      {
        map: hasTexture ? terrainTexture : null,
        vertexColors: !hasTexture || blendEdge,
        transparent: blendEdge,
      },
      // Có bản đồ nền thì DEM nối liền với nó, không cần tan vào sương
      basemapShown() ? null : { x: size.w / 2, z: size.h / 2 },
    );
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

  // Ở Satellite có ảnh thì nền đã chạy tiếp dưới mép DEM, không cần dải che
  if (basemapShown() && vizMode !== "wireframe" && !hasTexture) {
    meshSkirt = new THREE.Mesh(
      buildSkirt(geo, border, size.max * 0.004 * vertExag),
      (meshSolid || meshElev).material,
    );
    scene.add(meshSkirt);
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

function loadTextureFromFile(filePath, key, fallbackDataURL, label) {
  const requested = currentLoc;
  if (!filePath) {
    console.warn("No texture file path for", key, "— using elevation colormap");
    return;
  }
  if (vizMode === "satellite") {
    showTextureNotice("⏳ Loading satellite of <b>" + (label || filePath) + "</b>…");
  }
  const loader = new THREE.TextureLoader();
  loader.load(
    filePath,
    (tex) => {
      if (currentLoc !== requested) return tex.dispose(); // đã chuyển địa điểm khác
      tex.isEsri = !!label;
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
      if (currentLoc !== requested) return;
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
  if (LOCATIONS[key]) activateLocation(LOCATIONS[key], key);
}

function activateLocation(loc, key) {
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
  const { w, h } = demSize(loc);
  basemap.load(loc.bounds, w, h);
  buildMesh();
  if (loc.texture_file) {
    loadTextureFromFile(loc.texture_file, key, loc.texture);
  } else if (!loc.texture && loc.bounds) {
    // DEM tải lên có tọa độ: phủ luôn ảnh vệ tinh Esri đúng phạm vi
    loadTextureFromFile(imageryUrl(loc.bounds, 2048), key, null, escapeHTML(loc.name));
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
  spherical.r = demSize(loc).max;
  spherical.phi = Math.PI / 5;
  spherical.theta = -Math.PI / 6;
  pan = { x: 0, y: 0 };
  lookY = 0;
  if (skyActive()) frameSky();
  applyCamera();
}
function applyCamera() {
  camera.position.set(
    pan.x + spherical.r * Math.sin(spherical.phi) * Math.sin(spherical.theta),
    pan.y + spherical.r * Math.cos(spherical.phi),
    spherical.r * Math.sin(spherical.phi) * Math.cos(spherical.theta),
  );
  // Mặt cắt gần tăng theo khoảng cách, tránh nhấp nháy giữa DEM và bản đồ nền
  camera.near = Math.max(1, spherical.r * 0.003);
  camera.updateProjectionMatrix();
  camera.lookAt(pan.x, pan.y * 0.2 + lookY, 0);
  updateGizmo();
  updateCompassNeedle();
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

let lastFrame = performance.now();
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  goldenSky.update(Math.min((now - lastFrame) / 1000, 0.1)); // mây trôi
  lastFrame = now;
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
  placeBaseSun(baseLight.sunPosition, parseFloat(val));
  sunAzimuth = a;
  goldenSky.setAzimuth(a);
  applyEnvironment();
}
function setExposure(val) {
  baseExposure = parseFloat(val);
  applyEnvironment();
  document.getElementById("exp-val").textContent = parseFloat(val).toFixed(1);
}

// Satellite basemap
function setBasemap(on) {
  basemapOn = on;
  buildMesh();
}

// Golden Sky
function setGoldenSky(on) {
  skyOn = on;
  buildMesh();
  if (!on && lookY) resetCamera(currentLoc); // về góc nhìn gốc
  if (skyActive() && spherical.phi < 1.2) {
    frameSky(); // nhìn từ trên xuống thì không thấy trời
    applyCamera();
  }
}
function setSkyTime(val) {
  goldenSky.setTime(parseFloat(val));
  document.getElementById("sky-time-val").textContent = goldenSky.params.name;
  applyEnvironment();
}
function setSkyHaze(val) {
  goldenSky.setHaze(parseFloat(val));
  document.getElementById("sky-haze-val").textContent =
    parseFloat(val).toFixed(1) + "×";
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
function escapeHTML(text) {
  const d = document.createElement("div");
  d.textContent = text;
  return d.innerHTML;
}
let demUploadId = 0;
document
  .getElementById("dem-upload")
  .addEventListener("change", async function (e) {
    const file = e.target.files[0];
    e.target.value = ""; // cho phép chọn lại cùng một file
    if (!file) return;
    const mine = ++demUploadId; // chỉ nhận kết quả của lần upload mới nhất
    const name = escapeHTML(file.name);
    showTextureNotice("⏳ Reading <b>" + name + "</b>…");
    try {
      const loc = await readDemFile(file, (p) => {
        if (mine === demUploadId)
          showTextureNotice(
            "⏳ Reading <b>" + name + "</b>… " + Math.round(p * 100) + "%",
          );
      });
      if (mine !== demUploadId) return;
      hideTextureNotice();
      document.getElementById("sample-location").value = "";
      activateLocation(loc, file.name);
      console.log("✓ DEM loaded", file.name, loc.source_size, loc.bounds);
    } catch (err) {
      if (mine !== demUploadId) return;
      console.error("✗ DEM upload failed", err);
      showTextureNotice(
        "⚠ Could not read <b>" + name + "</b>: " + escapeHTML(err.message),
      );
    }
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
