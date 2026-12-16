/* ================================================================
   dem-upload.js — Reads a DEM chosen by the user (GeoTIFF or JSON)
   and returns a location object with the same fields as data.js.

   GeoTIFF: first band, any CRS with an EPSG code. Only the rows
   that are needed are read, so a very large raster does not have to fit in
   memory.
   geotiff.js (MIT) is loaded from a CDN the first time it is needed.
   ================================================================ */
(function () {
  "use strict";
  const GEOTIFF_JS = "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js";
  const GRID = 512;
  let library = null;

  function loadLibrary() {
    if (!library) {
      library = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = GEOTIFF_JS;
        s.onload = () => resolve(window.GeoTIFF);
        s.onerror = () => {
          library = null; // allow another try
          reject(new Error("Could not load geotiff.js. Check the internet connection."));
        };
        document.head.appendChild(s);
      });
    }
    return library;
  }

  /** Metres → 0..1 in place; NaN marks cells without data. */
  function normalise(values) {
    let min = Infinity, max = -Infinity;
    for (const v of values) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (min === Infinity) throw new Error("The file has no valid elevation values.");
    const range = max - min || 1;
    for (let i = 0; i < values.length; i++) values[i] = (values[i] - min) / range;
    return { min, max: min + range };
  }

  /** EPSG code from the GeoTIFF keys, or null. */
  function epsgOf(k) {
    const code = k.ProjectedCSTypeGeoKey || (k.GTModelTypeGeoKey === 2 && k.GeographicTypeGeoKey);
    if (code && code !== 32767) return code;
    // Korean TM grids are often written without a code: recognise them by their parameters.
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    const lon = k.ProjNatOriginLongGeoKey, n = k.ProjFalseNorthingGeoKey, e = k.ProjFalseEastingGeoKey;
    if (near(k.ProjNatOriginLatGeoKey, 38)) {
      if (near(lon, 127.5) && near(e, 1000000) && near(n, 2000000)) return 5179;
      if (near(e, 200000) && near(n, 600000)) {
        return { 125: 5185, 127: 5186, 129: 5187, 131: 5188 }[lon] || null;
      }
    }
    return null;
  }

  /** Ground size in metres of a bounding box. */
  function groundSize(b, keys, epsg) {
    let sx = 1, sy = 1;
    if (keys.GTModelTypeGeoKey === 2) {
      const lat = (((b.ymin + b.ymax) / 2) * Math.PI) / 180;
      sx = 111320 * Math.cos(lat);
      sy = 110950;
    } else if (epsg === 3857) {
      sx = sy = 1 / Math.cosh((b.ymin + b.ymax) / 2 / 6378137); // Web Mercator stretches with latitude
    } else if (keys.ProjLinearUnitsGeoKey === 9002 || keys.ProjLinearUnitsGeoKey === 9003) {
      sx = sy = 0.3048;
    }
    return [(b.xmax - b.xmin) * sx, (b.ymax - b.ymin) * sy];
  }

  async function readGeoTIFF(file, onProgress) {
    const GeoTIFF = await loadLibrary();
    const tiff = await GeoTIFF.fromBlob(file);
    const first = await tiff.getImage(0);
    const bands = first.getSamplesPerPixel();
    if (bands !== 1) {
      throw new Error("This file has " + bands + " bands. A DEM must have one elevation band.");
    }

    // Smallest overview that still has enough detail (2 = page flag, 4 = mask)
    let image = first;
    const count = await tiff.getImageCount();
    for (let i = 1; i < count; i++) {
      const im = await tiff.getImage(i);
      const isOverview = ((im.fileDirectory.NewSubfileType || 0) & 5) === 1;
      if (isOverview && im.getWidth() >= GRID && im.getHeight() >= GRID && im.getWidth() < image.getWidth()) image = im;
    }

    const W = image.getWidth(), H = image.getHeight(), nodata = first.getGDALNoData();
    const values = new Float32Array(GRID * GRID);
    // Group the sampled rows by the strip or tile that holds them, so each is decoded once.
    const block = image.getTileHeight();
    const perBlock = block > 1 && W * Math.min(block, H) < 1e8; // keep one read under ~400 MB
    const groups = new Map();
    for (let r = 0; r < GRID; r++) {
      const y = Math.min(H - 1, Math.floor(((r + 0.5) / GRID) * H));
      const id = perBlock ? Math.floor(y / block) : y;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push([r, y]);
    }
    const queue = [...groups.values()], total = queue.length;
    const worker = async () => {
      for (let rows = queue.shift(); rows; rows = queue.shift()) {
        const y0 = rows[0][1], y1 = rows[rows.length - 1][1] + 1;
        const px = (await image.readRasters({ window: [0, y0, W, y1], samples: [0] }))[0];
        for (const [r, y] of rows)
          for (let c = 0; c < GRID; c++) {
            const v = px[(y - y0) * W + Math.min(W - 1, Math.floor(((c + 0.5) / GRID) * W))];
            const empty = !Number.isFinite(v) || v === nodata || v === -9999 || v <= -32767 || Math.abs(v) > 1e6;
            values[r * GRID + c] = empty ? NaN : v;
          }
        onProgress(1 - queue.length / total);
      }
    };
    await Promise.all(Array.from({ length: perBlock ? 4 : 32 }, worker));
    const { min, max } = normalise(values);

    const loc = { min_elev: min, max_elev: max, grid: GRID, data: values, area_km: 10, source_size: first.getWidth() + "×" + first.getHeight() };
    let box = null;
    try {
      box = first.getBoundingBox();
    } catch (e) {
      /* no georeferencing: shown as a 10 km tile, without basemap */
    }
    if (box) {
      const keys = first.getGeoKeys() || {}, epsg = epsgOf(keys);
      const b = { xmin: box[0], ymin: box[1], xmax: box[2], ymax: box[3] };
      const [w, h] = groundSize(b, keys, epsg);
      loc.width_km = w / 1000;
      loc.height_km = h / 1000;
      if (epsg) loc.bounds = Object.assign({ epsg }, b);
    }
    return loc;
  }

  /** { width, height?, data: [...], min_elev?, max_elev?, area_km?, width_km?, height_km?, bounds? } */
  async function readJSON(file) {
    const j = JSON.parse(await file.text());
    const W = j.width || j.grid, H = j.height || W;
    if (!Array.isArray(j.data) || !W || j.data.length !== W * H) {
      throw new Error('The JSON needs "width" and "data" with width × height values.');
    }
    const n = Math.max(W, H), values = new Float32Array(n * n);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const v = j.data[Math.floor((r * H) / n) * W + Math.floor((c * W) / n)];
        values[r * n + c] = v === null ? NaN : v;
      }
    let min = j.min_elev ?? 0, max = j.max_elev ?? 500;
    // Values outside 0..1 are metres, not the normalised form used by data.js
    if (values.some((v) => v < 0 || v > 1)) ({ min, max } = normalise(values));
    const area = j.area_km || 10;
    return {
      min_elev: min, max_elev: max, grid: n, data: values, area_km: area,
      width_km: j.width_km || area * Math.min(1, W / H),
      height_km: j.height_km || area * Math.min(1, H / W),
      bounds: j.bounds || null, source_size: W + "×" + H,
    };
  }

  window.readDemFile = async function (file, onProgress) {
    const loc = /\.json$/i.test(file.name) ? await readJSON(file) : await readGeoTIFF(file, onProgress);
    return Object.assign({ name: file.name, subtitle: "Custom", default_exag: 2, texture: null }, loc);
  };
})();
