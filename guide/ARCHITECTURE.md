# Architecture and accuracy

## Static application

The `docs/` directory is the GitHub Pages root. All scripts and styles use paths relative to that root. No framework or package loader is required. The same files are copied into the local `dist/` during a build. The browser owns navigation, import parsing, graphics, storage and exports.

| Files | Responsibility |
| --- | --- |
| `core.js` | Bounded Java NBT, Sponge and Litematica readers, full-volume Blockview files, procedural example and pattern generation |
| `app.js`, `selection-outline.js`, `mesh-pick.js` | Cameras, orthographic sections, clipping, material focus, face picking and selection outlines |
| `vanilla.js`, `vanilla-workbench.js` | Client archive reader, block state dispatch, model inheritance, transformed faces and texture atlas |
| `saved-builds*.js`, `workflow.js`, `audit.js`, `diff.js` | Browser library, measurements, supply plans, checks and revision comparison |
| `exact-review/` | Separate BVT3 tile renderer and compatibility readers |

## Schematic handling

Ordinary imports are limited to 30,000,000 bytes per file, 125,000,000 bytes after decompression, 2,048 cells per axis, 65 million grid cells and 550,000 occupied blocks. A high-detail 3D cut also has its own limits of 4,096 used states, 900,000 visible quads and a texture atlas up to 4,096 pixels per side. Actual limits depend on available memory and GPU support. Reduce the selection or use sections on a constrained device.

The grid uses X as its fastest axis, then Z, then Y. Index zero is air. Sponge palette references are variable-length integers. Litematica selections can extend in a negative direction, so the reader first normalizes the region bounds. A separate overlay handles up to 256 supported wall-mounted Sponge v3 item frames. Frame icons are flat. Other entity behavior, inventories, sign text, custom resource packs and command execution are outside this viewer.

For 3D, the renderer resolves model parents and block variants, then transforms the saved-state faces. Model geometry and source alpha determine which neighbors can fully occlude a face. Selection intersects those same faces and tests the active texture’s alpha. It can reach a visible face through empty space inside a stair. A perspective interior view and orthographic orbit use different rays. Section drawings use one cell per block with simple material colors.

The 16-pixel tier uses the original 16 × 16 pixels when untinted. Smaller tiers average spatial groups in linear light, weighted by alpha. Geometry is independent of the tier. Client rendering can differ for weighted variants, partial transparency, biome tints, animated textures, block entities, fluids, lighting and moving parts. Some special models use simplified shapes. An unsupported state can prevent a 3D cut from rendering. A 2D section remains available.

## Previous seed bookmarks

The exact fragments `#seed-map`, `#seed-locator` and `#seed-file-lookup` open a route-specific notice above the roadmap. Each destination is a fixed HTTPS link with no referrer or opener. The browser waits for a click, and Workbench appends no state from the current URL or local storage. The Workbench website has no generation worker, biome tables or WebAssembly module.

The optional recovery panel reads the old `blockview.seed.v1` entry on demand. Signed 64-bit numbers remain decimal strings, including values outside the safe range for JavaScript numbers. Closing the panel hides the value. Deleting the old entry requires confirmation and leaves the schematic library untouched.

After an explicit export, the browser downloads a local JSON file with the old world and query objects and the advanced and economy options. Seed Master accepts this format. Workbench never sends these fields to another site.
