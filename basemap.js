/* ================================================================
   basemap.js — Satellite basemap around the DEM, on real relief

   Imagery:   Esri World Imagery, requested in the DEM's own coordinate
              system (the server reprojects). No API key.
   Elevation: Terrain Tiles on AWS ("terrarium" PNG, Mapzen/Tilezen), so
              the land around the DEM continues instead of being a flat
              sheet far below its edge. No API key.
   Both need the credit line shown in the viewport.

   loc.bounds = { epsg, xmin, ymin, xmax, ymax }  (DEM outer edges)
   World axes: +X = east, -Z = north, origin = centre of the DEM.
   ================================================================ */
(function () {
  "use strict";
  const SERVICE =
    "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export";
  const TILES = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium";
  const PROJ4_JS = "https://cdn.jsdelivr.net/npm/proj4@2.11.0/dist/proj4.js";

  /** URL of one image that covers `b` exactly; `px` is its longer side. */
  window.imageryUrl = function (b, px) {
    const w = b.xmax - b.xmin, h = b.ymax - b.ymin, k = px / Math.max(w, h);
    const size = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
    return (
      SERVICE + "?f=image&format=jpg" +
      "&bbox=" + [b.xmin, b.ymin, b.xmax, b.ymax].join(",") +
      "&bboxSR=" + b.epsg + "&imageSR=" + b.epsg + "&size=" + size.join(",")
    );
  };

  // ─── ELEVATION ─────────────────────────────────────────────────
  let proj4Promise = null;
  function loadProj4() {
    if (!proj4Promise) {
      proj4Promise = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = PROJ4_JS;
        s.onload = () => resolve(window.proj4);
        s.onerror = () => {
          proj4Promise = null;
          reject(new Error("proj4js could not be loaded"));
        };
        document.head.appendChild(s);
      });
    }
    return proj4Promise;
  }

  /** proj4 definition for the CRSs this app meets: Korea 2000 grids, UTM, WGS84, Web Mercator. */
  function projection(epsg) {
    const tm = (lon, k, e, n) =>
      "+proj=tmerc +lat_0=38 +lon_0=" + lon + " +k=" + k + " +x_0=" + e + " +y_0=" + n + " +ellps=GRS80 +units=m +no_defs";
    if (epsg === 5179) return tm(127.5, 0.9996, 1000000, 2000000);
    const north = { 5180: 500000, 5181: 500000, 5182: 550000, 5183: 500000, 5184: 500000, 5185: 600000, 5186: 600000, 5187: 600000, 5188: 600000 }[epsg];
    const lon = { 5180: 125, 5181: 127, 5182: 127, 5183: 129, 5184: 131, 5185: 125, 5186: 127, 5187: 129, 5188: 131 }[epsg];
    if (north) return tm(lon, 1, 200000, north);
    if (epsg === 4326 || epsg === 4737) return "+proj=longlat +datum=WGS84 +no_defs";
    if (epsg === 3857) return "EPSG:3857";
    if (epsg > 32600 && epsg <= 32660) return "+proj=utm +zone=" + (epsg - 32600) + " +datum=WGS84 +units=m +no_defs";
    if (epsg > 32700 && epsg <= 32760) return "+proj=utm +zone=" + (epsg - 32700) + " +south +datum=WGS84 +units=m +no_defs";
    return null;
  }

  async function tilePixels(z, x, y) {
    const r = await fetch(TILES + "/" + z + "/" + x + "/" + y + ".png");
    if (!r.ok) throw new Error("elevation tile " + r.status);
    // The colours are numbers: no colour management and no alpha scaling
    const image = await createImageBitmap(await r.blob(), {
      colorSpaceConversion: "none", premultiplyAlpha: "none",
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, 256, 256).data;
  }

  /** Heights in metres on an n × n grid over box b; row 0 is the north edge. */
  async function loadHeights(b, n, spacing) {
    const def = projection(b.epsg);
    if (!def) throw new Error("no projection for EPSG:" + b.epsg);
    const toLonLat = (await loadProj4())(def, "EPSG:4326");

    const merc = new Float64Array(n * n * 2); // 0..1 Web Mercator
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (let r = 0, i = 0; r < n; r++)
      for (let c = 0; c < n; c++, i += 2) {
        const [lon, lat] = toLonLat.forward([
          b.xmin + (c / (n - 1)) * (b.xmax - b.xmin),
          b.ymax - (r / (n - 1)) * (b.ymax - b.ymin),
        ]);
        const x = (lon + 180) / 360;
        const y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
        merc[i] = x; merc[i + 1] = y;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }

    const cosLat = 1 / Math.cosh(Math.PI * (1 - (y0 + y1)));
    let z = Math.min(14, Math.max(0, Math.ceil(Math.log2((156543 * cosLat) / spacing))));
    let box;
    for (; ; z--) { // at most 36 tiles
      const s = 2 ** z;
      box = [x0, y0, x1, y1].map((v) => Math.min(s - 1, Math.max(0, Math.floor(v * s))));
      if (z === 0 || (box[2] - box[0] + 1) * (box[3] - box[1] + 1) <= 36) break;
    }
    const cols = box[2] - box[0] + 1, rows = box[3] - box[1] + 1, W = cols * 256, H = rows * 256;
    const mosaic = new Float32Array(W * H);
    const jobs = [];
    for (let ty = 0; ty < rows; ty++)
      for (let tx = 0; tx < cols; tx++)
        jobs.push(
          tilePixels(z, box[0] + tx, box[1] + ty).then((d) => {
            for (let p = 0; p < 65536; p++) {
              const h = d[p * 4] * 256 + d[p * 4 + 1] + d[p * 4 + 2] / 256 - 32768;
              mosaic[(ty * 256 + (p >> 8)) * W + tx * 256 + (p & 255)] = h;
            }
          }),
        );
    await Promise.all(jobs);

    const out = new Float32Array(n * n), s = 2 ** z * 256;
    for (let i = 0; i < out.length; i++)
      out[i] = bilinear(mosaic, W, H, merc[i * 2] * s - box[0] * 256 - 0.5, merc[i * 2 + 1] * s - box[1] * 256 - 0.5);
    return out;
  }

  function bilinear(a, w, h, x, y) {
    x = Math.min(w - 1.001, Math.max(0, x));
    y = Math.min(h - 1.001, Math.max(0, y));
    const c = Math.floor(x), r = Math.floor(y), u = x - c, v = y - r, i = r * w + c;
    return (a[i] * (1 - u) + a[i + 1] * u) * (1 - v) + (a[i + w] * (1 - u) + a[i + w + 1] * u) * v;
  }
  /**
   * The public tiles have false spikes on some coasts (hundreds of metres beside the water).
   * Only cells within 3 steps of sea level are checked, so real inland peaks are never cut.
   */
  function removeCoastSpikes(h, n, spacing) {
    const src = h.slice(), win = [];
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const v = src[r * n + c];
        if (v < spacing * 0.6) continue;
        win.length = 0;
        for (let y = Math.max(0, r - 3); y <= Math.min(n - 1, r + 3); y++)
          for (let x = Math.max(0, c - 3); x <= Math.min(n - 1, c + 3); x++) win.push(src[y * n + x]);
        win.sort((a, b) => a - b);
        const median = win[win.length >> 1];
        if (win[0] <= 1 && v - median > spacing * 0.6) h[r * n + c] = median;
      }
    return h;
  }
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  // ─── SURFACES ──────────────────────────────────────────────────
  /**
   * Heights (m) and triangles of one ring, joined to the DEM:
   *  - outside the DEM the land is shifted to meet its edge, fading out with distance;
   *  - under the DEM it dips below the surface, and hidden triangles are dropped.
   * dem = { border: [x, z, metres, …], inside(x, z), height(x, z), size, fade }
   */
  function fitRing(ring, dem, inner) {
    const { n, half } = ring, dx = (2 * half.x) / (n - 1), dz = (2 * half.z) / (n - 1);
    const floor = Math.min(0, dem.min); // imagery shows the sea surface, not its bed
    const raw = new Float32Array(n * n);
    for (let i = 0; i < raw.length; i++) raw[i] = ring.heights ? Math.max(floor, ring.heights[i]) : dem.min;
    const h = raw.slice(), covered = new Uint8Array(n * n);
    const X = (c) => -half.x + c * dx, Z = (r) => -half.z + r * dz;

    if (inner) {
      // Wide ring: lies just under the sharper one where they overlap
      for (let r = 0, i = 0; r < n; r++)
        for (let c = 0; c < n; c++, i++)
          if (Math.abs(X(c)) < inner.half.x && Math.abs(Z(r)) < inner.half.z) {
            covered[i] = 1;
            h[i] -= dx * 0.05;
          }
    } else {
      const step = Math.max(1, Math.ceil(dem.border.length / 3 / 600));
      const bx = [], bz = [], off = [];
      for (let k = 0; k < dem.border.length; k += 3 * step) {
        const x = dem.border[k], z = dem.border[k + 1];
        bx.push(x); bz.push(z);
        off.push(dem.border[k + 2] - bilinear(raw, n, n, (x + half.x) / dx, (z + half.z) / dz));
      }
      const reach = dem.size * (ring.heights ? 0.12 : 0.28); // longer slope when there is no relief data
      for (let r = 0, i = 0; r < n; r++)
        for (let c = 0; c < n; c++, i++) {
          const x = X(c), z = Z(r);
          const under = dem.inside(x, z);
          let near = Infinity, sum = 0, weight = 0;
          for (let k = 0; k < bx.length; k++) {
            const d2 = (bx[k] - x) ** 2 + (bz[k] - z) ** 2 + 1;
            if (d2 < near) near = d2;
            const w = 1 / (d2 * d2);
            sum += off[k] * w;
            weight += w;
          }
          if (under) {
            // Kept for a strip along the edge, where the DEM image fades into this one
            covered[i] = Math.sqrt(near) > dem.fade + 2 * dx ? 1 : 0;
            h[i] = dem.height(x, z) - dx * 0.12;
            continue;
          }
          const fade = 1 - smooth(0, reach, Math.sqrt(near));
          if (fade > 0) h[i] += (sum / weight) * fade;
        }
    }

    const deep = (i, r, c) => {
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          if (r + a >= 0 && c + b >= 0 && r + a < n && c + b < n && !covered[i + a * n + b]) return false;
      return true;
    };
    const hidden = new Uint8Array(n * n);
    for (let r = 0, i = 0; r < n; r++) for (let c = 0; c < n; c++, i++) hidden[i] = covered[i] && deep(i, r, c) ? 1 : 0;
    const index = [];
    for (let r = 0; r < n - 1; r++)
      for (let c = 0; c < n - 1; c++) {
        const a = r * n + c, b = a + n, d = a + 1, e = b + 1;
        if (!(hidden[a] && hidden[b] && hidden[d])) index.push(a, b, d);
        if (!(hidden[b] && hidden[e] && hidden[d])) index.push(b, e, d);
      }
    let min = Infinity;
    for (let i = 0; i < h.length; i++) if (h[i] < min) min = h[i];
    return { h, index, min };
  }

  function ringGeometry(ring, exaggeration) {
    const { n, half, fitted } = ring;
    const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
    for (let r = 0, i = 0; r < n; r++)
      for (let c = 0; c < n; c++, i++) {
        const u = c / (n - 1), v = r / (n - 1);
        pos[i * 3] = (u - 0.5) * 2 * half.x;
        pos[i * 3 + 1] = fitted.h[i] * exaggeration;
        pos[i * 3 + 2] = (v - 0.5) * 2 * half.z;
        uv[i * 2] = u;
        uv[i * 2 + 1] = 1 - v;
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(fitted.index);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * onChange(): imagery or relief for the current location has arrived.
   * Two rings: a sharper one near the DEM and a wide one out to the horizon.
   */
  window.createBasemap = function (scene, { anisotropy, onChange, onError }) {
    let rings = [], meshes = [], token = 0;

    function clearMeshes() {
      meshes.forEach((m) => {
        scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      });
      meshes = [];
    }

    return {
      /** Starts loading imagery and relief for a DEM of w × h metres. */
      load(bounds, w, h) {
        const mine = ++token;
        clearMeshes();
        rings.forEach((r) => r.tex && r.tex.dispose());
        rings = [];
        if (!bounds) return;
        const perX = (bounds.xmax - bounds.xmin) / w; // CRS units per metre
        const perY = (bounds.ymax - bounds.ymin) / h;
        const longest = Math.max(w, h);
        // The wide image is slow to render on the server above ~1400 px
        rings = [
          { factor: 0.3, n: 257, px: 2048 },
          { factor: 2, n: 193, px: 1400 },
        ].map(({ factor, n, px }) => {
          const m = longest * factor;
          const box = {
            epsg: bounds.epsg,
            xmin: bounds.xmin - m * perX, xmax: bounds.xmax + m * perX,
            ymin: bounds.ymin - m * perY, ymax: bounds.ymax + m * perY,
          };
          return { n, box, half: { x: w / 2 + m, z: h / 2 + m }, tex: null, heights: null, settled: false, url: window.imageryUrl(box, px) };
        });
        rings.forEach((ring, i) => {
          const spacing = (2 * Math.max(ring.half.x, ring.half.z)) / (ring.n - 1);
          loadHeights(ring.box, ring.n, spacing)
            .then((heights) => {
              if (mine === token) ring.heights = removeCoastSpikes(heights, ring.n, spacing);
            })
            .catch((err) => console.warn("Basemap relief not available:", err.message))
            .then(() => {
              if (mine !== token) return;
              ring.settled = true;
              ring.fitted = null;
              if (ring.tex) onChange();
            });
          new THREE.TextureLoader().load(
            ring.url,
            (tex) => {
              if (mine !== token) return tex.dispose(); // location changed meanwhile
              tex.anisotropy = anisotropy;
              ring.tex = tex;
              if (ring.settled) onChange();
            },
            undefined,
            () => mine === token && i === 0 && onError(),
          );
        });
      },
      isReady() {
        return rings.length > 0 && !!rings[0].tex && rings[0].settled;
      },
      /** Half size of the visible area, for the haze at its outer edge. */
      extent() {
        const shown = rings.filter((r) => r.tex && r.settled);
        return shown.length ? shown[shown.length - 1].half : null;
      },
      hide: clearMeshes,
      /**
       * makeMaterial(map) returns a material lit like the terrain. demKey changes
       * when the DEM mesh changes shape (not for vertical exaggeration).
       * Returns the lowest height shown, in metres.
       */
      show(dem, demKey, exaggeration, encoding, makeMaterial) {
        clearMeshes();
        let lowest = dem.min;
        rings.forEach((ring, i) => {
          if (!ring.tex || !ring.settled) return;
          if (!ring.fitted || ring.demKey !== demKey) {
            ring.fitted = fitRing(ring, dem, i ? rings[i - 1] : null);
            ring.demKey = demKey;
          }
          lowest = Math.min(lowest, ring.fitted.min);
          ring.tex.encoding = encoding;
          const mesh = new THREE.Mesh(ringGeometry(ring, exaggeration), makeMaterial(ring.tex));
          mesh.receiveShadow = true;
          scene.add(mesh);
          meshes.push(mesh);
        });
        return lowest;
      },
    };
  };
})();
