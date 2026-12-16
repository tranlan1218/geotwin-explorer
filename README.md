# GeoTwin EXPLORER

Interactive 3D DEM (Digital Elevation Model) terrain visualization engine built with **Three.js** — real elevation data from Korean mountains rendered as explorable 3D terrain, directly in the browser, no backend required.

**🔗 Live demo:** _add your GitHub Pages link here after deploying_
**👤 Author:** Lan Tran-Thi Ngoc

![screenshot](screenshot.png)
<!-- Replace with an actual screenshot of the app once textures are added -->

---

## Features

- **Real DEM terrain** — Hallasan (Jeju Island, incl. the Baengnokdam crater) and Namsan (Seoul) rendered as a 512×512 elevation grid, derived from real GeoTIFF data.
- **3 visualization modes** — Satellite texture, Wireframe, and 8 elevation colormaps (Viridis, Plasma, Thermal, Terrain, Snow, Desert, Night, Teal).
- **Adjustable terrain geometry** — vertical exaggeration (0.5×–15×) and live mesh resolution (32–512 px).
- **Environment controls** — background color, sun angle, exposure (ACES Filmic tone mapping), and cinematic auto-rotate.
- **Satellite basemap** — Esri World Imagery around the DEM, requested in the DEM's own CRS so both line up, draped on public elevation tiles that join the DEM edge.
- **Golden Sky** (Satellite mode) — procedural sky, sun, valley haze and mountain shadows, from golden hour to night.
- **Orientation aids** — a fixed 2D N/E/S/W heading compass and a synced 3D axis gizmo (Three.js mini-scene), both tracking the main camera in real time.
- **Custom data upload** — drop in your own DEM (GeoTIFF or JSON) or satellite texture (PNG/JPG) to visualize other terrain.
- **PNG export** of the current view.

## Tech stack

- [Three.js r128](https://threejs.org/) (loaded via CDN, `WebGLRenderer` + `PlaneGeometry`)
- Vanilla JavaScript / HTML / CSS — no build step, no framework, no bundler
- Elevation + texture data pre-processed with **Python (GDAL/rasterio) + QGIS** from source GeoTIFFs (EPSG:5179)

## Project structure

```
.
├── index.html        # markup + UI panel
├── style.css          # dark "control room" UI theme
├── main.js            # Three.js scene, camera, terrain mesh, gizmo, compass, UI logic
├── basemap.js        # satellite basemap (Esri World Imagery)
├── dem-upload.js     # reads uploaded GeoTIFF / JSON DEMs
├── golden-sky.js     # sky, haze and golden-hour light (GLSL)
├── data.js            # embedded elevation grids for Hallasan & Namsan (~5 MB)
├── hallasan_texture.png   # satellite texture for Hallasan
└── namsan_texture.png     # satellite texture for Namsan
```

## Run locally

No build tools needed — it's a static site. Any local server works, e.g.:

```bash
# Python
python3 -m http.server 8080

# or VS Code "Live Server" extension
```

Then open `http://localhost:8080`.

> Opening `index.html` directly via `file://` will work for the terrain itself, but some browsers block local image/script loading under `file://` — a local server is recommended.

## Data pipeline

DEM source rasters were processed with GDAL/rasterio (Python) and QGIS:
1. Reproject to EPSG:5179 (Korea Central Belt 2010)
2. Resample to a 512×512 grid, normalize elevation to `[0, 1]`
3. Export as a flat row-major array (`data.js`) + matching satellite texture (PNG)

## Credits

Basemap: Powered by Esri. Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community. Relief around the DEM: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen; SRTM and other sources). Projections: [proj4js](https://github.com/proj4js/proj4js) (MIT), loaded from jsDelivr.

GeoTIFF reading: [geotiff.js](https://github.com/geotiffjs/geotiff.js) (MIT), loaded from jsDelivr.

Sky, haze and time-of-day colours adapted from [golden-line](https://github.com/StarKnightt/golden-line) by Prasenjit (StarKnightt), MIT License. See `THIRD_PARTY_LICENSES.txt`.

## License

MIT — feel free to fork and adapt for your own terrain datasets.
