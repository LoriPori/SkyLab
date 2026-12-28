# Orbital Earth textures

Used by `js/globe.js` (`lnxGL`) for the landing-page finale (lazy-loaded when approaching space; procedural shader fallback if unavailable).

- `blue-marble.webp` — 2048×1024 equirectangular day map (Greenwich at `u=0.5`, north up; uploaded with `UNPACK_FLIP_Y_WEBGL=true`). Derived from NASA Blue Marble / Visible Earth imagery (public domain), distributed with `three-globe` (MIT, © Vasco Asturiano).
- `surface-data.webp` — 2048×1024 packed RGB companion map:
  - **R** = real cloud alpha (drifts slowly relative to the surface in the shader)
  - **G** = ocean mask (white = water; drives specular sun glint)
  - **B** = city night lights (peak ≈ 0.64 linear; thresholded with `smoothstep(.06,.46,B)` on the night side)

Keep both at the same resolution and orientation if regenerating.
