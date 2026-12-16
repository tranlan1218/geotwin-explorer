/* ================================================================
   golden-sky.js — Sky, haze and golden-hour light for GeoTwin
   Works with three.js r128 (global THREE, WebGLRenderer, no build step).

   The atmosphere model and the time-of-day colours are ported from
   TSL/WebGPU to GLSL from:
     golden-line — https://github.com/StarKnightt/golden-line
     MIT License, Copyright (c) 2026 Prasenjit (StarKnightt)
     Full text: THIRD_PARTY_LICENSES.txt

   The procedural far ridges of the original are left out on purpose:
   they would draw mountains that do not exist around a real DEM.
   ================================================================ */
(function () {
  "use strict";

  // ─── TIME OF DAY (0 = golden hour … 1 = night) ────────────────
  const COLOR_KEYS = [
    "sunColor", "zenith", "mid", "horizonSun", "horizonAway", "glow",
    "fogSun", "fogAway", "hemiSky", "hemiGround", "cloudLit", "cloudShade",
  ];
  const KEYS = [
    {
      t: 0.0, name: "Golden hour", elevation: 11.0, sunIntensity: 5.4, hemiIntensity: 1.0,
      fogDensity: 0.00019, valleyDensity: 0.0017, exposure: 0.98, cloudAmount: 0.46, glowStrength: 1.0, stars: 0,
      sunColor: 0xffc683, zenith: 0x537aa9, mid: 0xa8b2bb, horizonSun: 0xf6cd98, horizonAway: 0xe3cbac, glow: 0xffbd72,
      fogSun: 0xe9bd8c, fogAway: 0xc3b1a6, hemiSky: 0xb3bbd2, hemiGround: 0x97744a, cloudLit: 0xffe0b6, cloudShade: 0x93929f,
    },
    {
      t: 0.24, name: "Late sun", elevation: 6.2, sunIntensity: 5.0, hemiIntensity: 0.92,
      fogDensity: 0.00021, valleyDensity: 0.0021, exposure: 1.02, cloudAmount: 0.48, glowStrength: 1.15, stars: 0,
      sunColor: 0xffac5e, zenith: 0x48699c, mid: 0x949db2, horizonSun: 0xffbd78, horizonAway: 0xc4aca8, glow: 0xffa653,
      fogSun: 0xea9f68, fogAway: 0xa19dac, hemiSky: 0x93a8d2, hemiGround: 0x7f5b3c, cloudLit: 0xffc08a, cloudShade: 0x7f7890,
    },
    {
      t: 0.46, name: "Sunset", elevation: 1.8, sunIntensity: 2.9, hemiIntensity: 1.12,
      fogDensity: 0.00022, valleyDensity: 0.0022, exposure: 1.12, cloudAmount: 0.5, glowStrength: 1.25, stars: 0,
      sunColor: 0xff7a34, zenith: 0x3d5880, mid: 0x8a8b92, horizonSun: 0xff8c44, horizonAway: 0x93809e, glow: 0xff7a30,
      fogSun: 0xd57a52, fogAway: 0x7a7494, hemiSky: 0x978cb4, hemiGround: 0x77492f, cloudLit: 0xff8d58, cloudShade: 0x584f73,
    },
    {
      t: 0.6, name: "Dusk", elevation: -1.2, sunIntensity: 0.62, hemiIntensity: 0.9,
      fogDensity: 0.00022, valleyDensity: 0.002, exposure: 1.24, cloudAmount: 0.5, glowStrength: 0.9, stars: 0.08,
      sunColor: 0xff6a46, zenith: 0x233763, mid: 0x51598a, horizonSun: 0xe8784e, horizonAway: 0x5d628c, glow: 0xf2663a,
      fogSun: 0x9c6366, fogAway: 0x51587c, hemiSky: 0x6674ae, hemiGround: 0x332a33, cloudLit: 0xe97a6a, cloudShade: 0x353a5c,
    },
    {
      t: 0.78, name: "Blue hour", elevation: -4.2, sunIntensity: 0.3, hemiIntensity: 0.84,
      fogDensity: 0.0002, valleyDensity: 0.0017, exposure: 1.38, cloudAmount: 0.46, glowStrength: 0.55, stars: 0.4,
      sunColor: 0x8a8fd0, zenith: 0x142348, mid: 0x2e3d6c, horizonSun: 0x9c6270, horizonAway: 0x34426c, glow: 0xb05a58,
      fogSun: 0x584a66, fogAway: 0x2f3b61, hemiSky: 0x4d609c, hemiGround: 0x1d1c28, cloudLit: 0x84607a, cloudShade: 0x222b4a,
    },
    {
      t: 1.0, name: "Night", elevation: -7.5, sunIntensity: 0.26, hemiIntensity: 0.76,
      fogDensity: 0.00018, valleyDensity: 0.0014, exposure: 1.5, cloudAmount: 0.42, glowStrength: 0.28, stars: 0.85,
      sunColor: 0x7c8cc8, zenith: 0x0b1634, mid: 0x1c2a54, horizonSun: 0x574a6c, horizonAway: 0x212e55, glow: 0x5c4668,
      fogSun: 0x35344f, fogAway: 0x1f2a4a, hemiSky: 0x394c86, hemiGround: 0x141520, cloudLit: 0x453e60, cloudShade: 0x161d38,
    },
  ];
  const NUMBER_KEYS = Object.keys(KEYS[0]).filter(
    (k) => k !== "t" && k !== "name" && !COLOR_KEYS.includes(k),
  );
  // The palette is written in sRGB; all shading below is linear.
  const LINEAR = KEYS.map((k) => {
    const out = Object.assign({}, k);
    COLOR_KEYS.forEach((c) => (out[c] = new THREE.Color(k[c]).convertSRGBToLinear()));
    return out;
  });

  function evaluate(t, out) {
    let i = 0;
    while (i < LINEAR.length - 2 && t > LINEAR[i + 1].t) i++;
    const a = LINEAR[i], b = LINEAR[i + 1];
    const f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
    NUMBER_KEYS.forEach((k) => (out[k] = a[k] + (b[k] - a[k]) * f));
    COLOR_KEYS.forEach((k) => (out[k] = (out[k] || new THREE.Color()).copy(a[k]).lerp(b[k], f)));
    out.name = f < 0.5 ? a.name : b.name;
    return out;
  }

  // ─── TILEABLE CLOUD NOISE (baked once, no image file) ──────────
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fbmField(size, base, octaves, gain, seed) {
    const out = new Float32Array(size * size);
    let amp = 1;
    for (let o = 0; o < octaves; o++, amp *= gain) {
      const n = base << o, rand = mulberry32(seed + o * 101);
      const table = Float32Array.from({ length: n * n }, rand);
      for (let y = 0; y < size; y++) {
        const py = (y / size) * n, y0 = Math.floor(py), fy = py - y0, y1 = (y0 + 1) % n;
        const v = fy * fy * (3 - 2 * fy);
        for (let x = 0; x < size; x++) {
          const px = (x / size) * n, x0 = Math.floor(px), fx = px - x0, x1 = (x0 + 1) % n;
          const u = fx * fx * (3 - 2 * fx);
          const top = table[y0 * n + x0] * (1 - u) + table[y0 * n + x1] * u;
          const bot = table[y1 * n + x0] * (1 - u) + table[y1 * n + x1] * u;
          out[y * size + x] += amp * (top * (1 - v) + bot * v);
        }
      }
    }
    let min = Infinity, max = -Infinity;
    out.forEach((v) => { if (v < min) min = v; if (v > max) max = v; });
    return out.map((v) => (v - min) / (max - min));
  }
  function createNoiseTexture() {
    const size = 512;
    const fields = [
      fbmField(size, 4, 6, 0.55, 11), fbmField(size, 16, 5, 0.55, 23), fbmField(size, 64, 3, 0.62, 37),
    ];
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(fields[c][i] * 255);
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  // ─── SHADERS ───────────────────────────────────────────────────
  // Sky and terrain share hazeColor(), so far land fades into exactly
  // the colour of the sky behind it.
  const HAZE_GLSL = /* glsl */ `
    uniform vec3 gsSunDir;
    uniform vec2 gsSunFlat;
    uniform vec3 gsFogSun, gsFogAway, gsGlow;
    uniform float gsGlowStrength;
    vec3 gsHazeColor(vec3 rd) {
      vec2 flatDir = normalize(rd.xz + vec2(1e-5, 0.0));
      float side = pow(max(dot(flatDir, gsSunFlat), 0.0), 3.0);
      float mu = max(dot(rd, gsSunDir), 0.0);
      return mix(gsFogAway, gsFogSun, side)
        + gsGlow * (pow(mu, 7.0) * 0.2 + pow(mu, 48.0) * 0.45) * gsGlowStrength;
    }
    // Breaks up 8-bit banding in the smooth gradients.
    float gsDither() {
      return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    }
  `;

  const SKY_VERTEX = /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = position;
      vec4 clip = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
      gl_Position = clip.xyww;   // always at the far plane
    }
  `;

  const SKY_FRAGMENT = /* glsl */ `
    ${HAZE_GLSL}
    uniform sampler2D gsNoise;
    uniform vec3 gsSunColor, gsZenith, gsMid, gsHorizonSun, gsHorizonAway, gsCloudLit, gsCloudShade;
    uniform vec2 gsCloudShift;
    uniform float gsCloudAmount, gsStars, gsSunVisible;
    varying vec3 vDir;

    float cloudDensity(vec2 p) {
      return texture2D(gsNoise, p).r * 0.68
        + texture2D(gsNoise, p * 3.17 + vec2(0.31, 0.77)).g * 0.24
        + texture2D(gsNoise, p * 9.3).b * 0.08;
    }

    void main() {
      vec3 rd = normalize(vDir);
      float up = max(rd.y, 0.0);
      vec2 flatDir = normalize(rd.xz + vec2(1e-5, 0.0));
      float side = pow(max(dot(flatDir, gsSunFlat) * 0.5 + 0.5, 0.0), 3.2);
      vec3 col = mix(mix(gsHorizonAway, gsHorizonSun, side), gsMid, smoothstep(0.0, 0.24, up));
      col = mix(col, gsZenith, smoothstep(0.08, 0.78, up));

      float mu = max(dot(rd, gsSunDir), 0.0);
      col += gsGlow * (pow(mu, 5.0) * 0.2 + pow(mu, 28.0) * 0.42 + pow(mu, 240.0) * 1.1) * gsGlowStrength;
      col += gsGlow * exp(-13.0 * up) * side * 0.22 * gsGlowStrength;

      // Fair-weather cumulus, lit by comparing density a step toward the sun
      vec2 proj = rd.xz / (up + 0.11);
      vec2 p = proj * 0.115 + gsCloudShift;
      float d0 = cloudDensity(p);
      float d1 = cloudDensity(p + gsSunFlat * 0.012);
      float body = smoothstep(0.74 - gsCloudAmount * 0.34, 0.9 - gsCloudAmount * 0.26, d0);
      float lit = clamp((d0 - d1) * 7.0 + 0.45, 0.0, 1.0);
      float thin = body * (1.0 - body) * 4.0;
      vec3 cumulus = mix(gsCloudShade, gsCloudLit, lit)
        + gsGlow * (pow(mu, 10.0) * thin * 1.5 + pow(mu, 3.0) * 0.1);
      col = mix(col, cumulus, body * smoothstep(0.012, 0.2, up) * 0.92);

      // High cirrus
      vec2 q = proj * vec2(0.032, 0.115) + gsCloudShift * 0.4 + vec2(0.37, 0.13);
      float streak = texture2D(gsNoise, q).g * 0.7 + texture2D(gsNoise, q * 4.1).b * 0.3;
      float veil = smoothstep(0.56, 0.86, streak) * smoothstep(0.05, 0.3, up) * 0.5 * (1.0 - body);
      col = mix(col, gsCloudLit * 1.08 + gsGlow * pow(mu, 4.0) * 0.35, veil);

      // Long low bars of cloud across the sun's bearing
      float reach = up + 0.085;
      float along = dot(rd.xz, gsSunFlat) / reach;
      float across = (rd.x * gsSunFlat.y - rd.z * gsSunFlat.x) / reach;
      vec2 drift = gsCloudShift * 0.55;
      float field = texture2D(gsNoise, vec2(across * 0.042, along * 0.21) + drift).g * 0.68
        + texture2D(gsNoise, vec2(across * 0.15, along * 0.62) + drift * 1.6 + vec2(0.43, 0.29)).b * 0.32;
      float band = smoothstep(0.03, 0.085, up) * (1.0 - smoothstep(0.17, 0.46, up));
      vec3 burning = gsCloudLit * 1.1 + gsGlow * (pow(mu, 3.0) * 0.42 + pow(mu, 16.0) * 0.75) * gsGlowStrength;
      vec3 bar = mix(mix(col, gsCloudShade, 0.42), burning, smoothstep(0.6, 0.76, field));
      col = mix(col, bar, smoothstep(0.545, 0.72, field) * band * 0.78);

      // Meet the haze at the horizon, so there is no seam
      col = mix(gsHazeColor(rd), col, smoothstep(0.0, 0.075, up));

      // Sun: a white-hot core melting into a halo
      float ang = length(rd - gsSunDir);
      float core = exp(-ang * ang / (0.0082 * 0.0082)) * 24.0;
      float halo = exp(-ang / 0.019) * 2.6 + exp(-ang / 0.075) * 0.42;
      vec3 tint = mix(gsSunColor, vec3(1.0, 0.93, 0.82), exp(-70.0 * ang) * 0.55);
      col += tint * (core + halo) * gsSunVisible * smoothstep(-0.004, 0.006, rd.y);

      // Stars
      vec3 cell = rd * 380.0;
      float h = fract(sin(dot(floor(cell), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      float dotShape = 1.0 - smoothstep(0.0, 0.38, length(fract(cell) - 0.5));
      col += vec3(0.75, 0.82, 1.0) * smoothstep(0.9965, 1.0, h) * dotShape * gsStars
        * smoothstep(0.06, 0.35, up) * (1.0 - body) * 1.6;

      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <encodings_fragment>
      gl_FragColor.rgb += gsDither();
    }
  `;

  const TERRAIN_HAZE_PARS = /* glsl */ `
    ${HAZE_GLSL}
    uniform float gsUnit, gsHazeAmount, gsFogDensity, gsValleyDensity, gsValleyBase, gsValleyFalloff;
    uniform vec2 gsHalfSize;
    varying vec3 vGsWorld;
    vec3 gsAerial(vec3 color) {
      vec3 v = vGsWorld - cameraPosition;
      float dist = length(v);
      vec3 rd = v / max(dist, 1e-3);
      float d = dist * gsUnit;               // distance in the model's own scale
      // Mist that thins with height, integrated exactly along the view ray
      float e0 = exp(min(-gsValleyFalloff * (cameraPosition.y - gsValleyBase), 2.2));
      float e1 = exp(min(-gsValleyFalloff * (vGsWorld.y - gsValleyBase), 2.2));
      float x = gsValleyFalloff * v.y;
      float mist = abs(x) < 1e-3 ? 0.5 * (e0 + e1) : max((e0 - e1) / x, 0.0);
      float depth = gsFogDensity * max(d - 35.0, 0.0) + gsValleyDensity * d * mist * smoothstep(20.0, 220.0, d);
      vec3 T = exp(-vec3(0.9, 1.0, 1.16) * depth * gsHazeAmount);
      // The outermost surface ends in haze instead of a cut edge
      vec2 gsEdge = abs(vGsWorld.xz) / gsHalfSize;
      float edge = max(gsEdge.x, gsEdge.y);
      T *= 1.0 - smoothstep(0.86, 0.995, edge);
      return color * T + gsHazeColor(rd) * (1.0 - T);
    }
  `;

  // ─── PUBLIC API ────────────────────────────────────────────────
  window.createGoldenSky = function (scene) {
    const u = {};
    const color = (n) => (u[n] = { value: new THREE.Color() });
    const number = (n, v) => (u[n] = { value: v });
    ["gsFogSun", "gsFogAway", "gsGlow", "gsSunColor", "gsZenith", "gsMid", "gsHorizonSun",
      "gsHorizonAway", "gsCloudLit", "gsCloudShade"].forEach(color);
    u.gsSunDir = { value: new THREE.Vector3(0, 0.2, 1) };
    u.gsSunFlat = { value: new THREE.Vector2(0, 1) };
    u.gsCloudShift = { value: new THREE.Vector2() };
    u.gsNoise = { value: createNoiseTexture() };
    number("gsGlowStrength", 1); number("gsCloudAmount", 0.45); number("gsStars", 0); number("gsSunVisible", 1);
    number("gsUnit", 1); number("gsHazeAmount", 1); number("gsFogDensity", 0); number("gsValleyDensity", 0);
    number("gsValleyBase", 0); number("gsValleyFalloff", 0.01);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: u, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide, depthWrite: false,
      }),
    );
    dome.frustumCulled = false;
    dome.renderOrder = 1000; // after the terrain: only visible sky pixels are shaded
    dome.visible = false;
    scene.add(dome);

    const params = {};
    const lightDir = new THREE.Vector3(0, 0.2, 1); // toward the key light, never below 1.8°
    let time = 0, azimuth = 0, mist = 1;

    function refresh() {
      evaluate(time, params);
      const set = (el, out) => {
        const r = (el * Math.PI) / 180;
        return out.set(Math.cos(azimuth) * Math.cos(r), Math.sin(r), Math.sin(azimuth) * Math.cos(r));
      };
      set(params.elevation, u.gsSunDir.value);
      set(Math.max(params.elevation, 1.8), lightDir);
      u.gsSunFlat.value.set(Math.cos(azimuth), Math.sin(azimuth));
      u.gsSunVisible.value = Math.max(0, Math.min(1, (params.elevation + 1) / 2));
      u.gsFogSun.value.copy(params.fogSun); u.gsFogAway.value.copy(params.fogAway);
      u.gsGlow.value.copy(params.glow); u.gsSunColor.value.copy(params.sunColor);
      u.gsZenith.value.copy(params.zenith); u.gsMid.value.copy(params.mid);
      u.gsHorizonSun.value.copy(params.horizonSun).multiplyScalar(1.12);
      u.gsHorizonAway.value.copy(params.horizonAway);
      u.gsCloudLit.value.copy(params.cloudLit); u.gsCloudShade.value.copy(params.cloudShade);
      u.gsGlowStrength.value = params.glowStrength; u.gsCloudAmount.value = params.cloudAmount;
      u.gsStars.value = params.stars;
      u.gsFogDensity.value = params.fogDensity; u.gsValleyDensity.value = params.valleyDensity * mist;
    }
    refresh();

    return {
      params, lightDir,
      setVisible(on) { dome.visible = on; },
      setTime(t) { time = Math.max(0, Math.min(1, t)); refresh(); },
      /** radians, same convention as the Sun Angle slider: x = cos, z = sin */
      setAzimuth(a) { azimuth = a; refresh(); },
      setHaze(amount) { u.gsHazeAmount.value = amount; },
      /** Scales haze to the DEM tile, so a 5 km and a 20 km tile look alike. */
      fit(sizeM, minH, maxH, withBasemap) {
        const relief = Math.max(1, maxH - minH);
        u.gsUnit.value = (withBasemap ? 1000 : 1500) / sizeM;
        mist = withBasemap ? 0.15 : 1; // keep the map at the foot of the DEM readable
        refresh();
        u.gsValleyBase.value = minH;
        u.gsValleyFalloff.value = 1 / (relief * 0.09);
      },
      /** Adds aerial haze to a built-in material. Colours only: geometry and elevations are untouched. */
      patchMaterial(mat, fadeHalf) {
        // fadeHalf {x, z}: half size at which this surface dissolves; null = never
        const half = { value: fadeHalf ? new THREE.Vector2(fadeHalf.x, fadeHalf.z) : new THREE.Vector2(1e9, 1e9) };
        mat.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, u, { gsHalfSize: half });
          shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vGsWorld;")
            .replace("#include <project_vertex>",
              "#include <project_vertex>\nvGsWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
          shader.fragmentShader = shader.fragmentShader
            .replace("#include <common>", "#include <common>\n" + TERRAIN_HAZE_PARS)
            .replace("#include <tonemapping_fragment>",
              "gl_FragColor.rgb = gsAerial(gl_FragColor.rgb);\n#include <tonemapping_fragment>")
            .replace("#include <dithering_fragment>",
              "gl_FragColor.rgb += gsDither();\n#include <dithering_fragment>");
        };
        mat.customProgramCacheKey = () => "golden-sky";
      },
      update(dt) {
        u.gsCloudShift.value.x += dt * 0.00042;
        u.gsCloudShift.value.y += dt * 0.00017;
      },
    };
  };
})();
