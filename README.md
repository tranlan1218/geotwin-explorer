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
- **Orientation aids** — a fixed 2D N/E/S/W heading compass and a synced 3D axis gizmo (Three.js mini-scene), both tracking the main camera in real time.
- **Custom data upload** — drop in your own DEM (JSON) or satellite texture (PNG/JPG) to visualize other terrain.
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

## License

MIT — feel free to fork and adapt for your own terrain datasets.
