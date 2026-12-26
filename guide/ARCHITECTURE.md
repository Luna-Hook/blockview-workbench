# Architecture and accuracy

## Static application

The `docs/` directory is the GitHub Pages root. All scripts, styles, the worker and WebAssembly use paths relative to that root. No framework or package loader is required. The same files are copied into the local `dist/` during a build. The browser owns navigation, import parsing, graphics, storage, map generation and exports.

| Files | Responsibility |
| --- | --- |
| `core.js` | Bounded Java NBT, Sponge and Litematica readers, full-volume Blockview files, procedural example and pattern generation |
| `app.js`, `selection-outline.js`, `mesh-pick.js` | Cameras, orthographic sections, clipping, material focus, face picking and selection outlines |
| `vanilla.js`, `vanilla-workbench.js` | Client archive reader, block state dispatch, model inheritance, transformed faces and texture atlas |
| `saved-builds*.js`, `workflow.js`, `audit.js`, `diff.js` | Browser library, measurements, supply plans, checks and revision comparison |
| `exact-review/` | Separate BVT3 tile renderer and compatibility readers |
| `seed-ui.js`, `seed-engine.js`, `seed-worker.js`, `biomes.wasm` | Map, planner, connected regions, grouping and fixed-height biome generation |
| `anvil.js`, `file-lookup.js` | Coordinate conversions, path detection and interactive chunk grid |

## Schematic handling

Ordinary imports are limited to 30,000,000 bytes per file, 125,000,000 bytes after decompression, 2,048 cells per axis, 65 million grid cells and 550,000 occupied blocks. A high-detail 3D cut also has its own limits of 4,096 used states, 900,000 visible quads and a texture atlas up to 4,096 pixels per side. Actual limits depend on available memory and GPU support. Reduce the selection or use sections on a constrained device.

The grid uses X as its fastest axis, then Z, then Y. Index zero is air. Sponge palette references are variable-length integers. Litematica selections can extend in a negative direction, so the reader first normalizes the region bounds. A separate overlay handles up to 256 supported wall-mounted Sponge v3 item frames. Frame icons are flat. Other entity behavior, inventories, sign text, custom resource packs and command execution are outside this viewer.

For 3D, the renderer resolves model parents and block variants, then transforms the saved-state faces. Model geometry and source alpha determine which neighbors can fully occlude a face. Selection intersects those same faces and tests the active texture’s alpha. It can reach a visible face through empty space inside a stair. A perspective interior view and orthographic orbit use different rays. Section drawings use one cell per block with simple material colors.

The 16-pixel tier uses the original 16 × 16 pixels when untinted. Smaller tiers average spatial groups in linear light, weighted by alpha. Geometry is independent of the tier. Client rendering can differ for weighted variants, partial transparency, biome tints, animated textures, block entities, fluids, lighting and moving parts. Some special models use simplified shapes. An unsupported state can prevent a 3D cut from rendering. A 2D section remains available.

## Biome search

A worker receives a decimal seed string and converts it to a signed 64-bit `BigInt` without a floating-point seed conversion. It uses a pinned Cubiomes WebAssembly build with no host imports and 4 MiB of fixed linear memory. The JavaScript raster, queues, result data and canvases require additional memory. Inputs are ordinary vanilla Java world settings. Y is a fixed horizontal slice, so mountains and underground regions may produce surprising results.

- The search area is a square centered at X and Z. Radius ranges from 8 through 65,536 blocks. The optional square border uses inclusive center ± radius limits, expressed in the selected dimension. The coordinate ceiling is ±29,999,984.
- Each pass contains at most 1,050,625 cells. Economy lowers the sampling budget and yields more frequently. The End uses a smaller wide-area budget because its island calculation is expensive.
- A cell samples its lower middle block on each horizontal axis. Final rows and columns can have a smaller area. Their lengths and areas are computed from their actual bounds. One-block resolution measures every predicted block within the scanned window.
- Locator uses a coarse overview when useful, then resamples the entire requested area at the finest permitted resolution. It never removes an area because the preview missed a patch. A bounded candidate may be checked again at one block per cell, with a margin and the original anchors.
- Pause and resume apply to the active scan. Cancel terminates its worker. Leaving the seed workspace also stops an active scan. Scan progress is not saved across page reloads.

### Shape and contact rules

Tiles are assembled into a common raster before flood fill. Shared orthogonal edges connect cells. A diagonal corner does not. Area is the sum of the cells’ covered square blocks. Width and depth measure the bounding box and do not guarantee an empty rectangle inside the patch.

All outward edges count toward a patch’s perimeter, including boundaries around holes. A shared edge of length L contributes 100 × L / perimeter to each side using that side’s own denominator. A patch hitting an unbounded scan edge is incomplete. If the user explicitly clipped that edge to a border it is a measured boundary of the chosen search, even when a biome continues beyond the border.

```text
A A B
A A B
C C C
```

At one block per cell, A has perimeter 8 and B has perimeter 6. Their shared edge is 2 blocks long, covering 25% of A and 33.3% of B. In a strip A–B–C, A touches B and B touches C. A does not touch C.

A nearby rule counts the minimum number of intervening blocks along a four-direction path. Edge contact has zero gap. Nearby checks use actual boundary cells and bounding boxes for pruning. All selected patches must meet their own area and span constraints. AND requires every configured link. OR requires at least one link, so an OR match need not form a fully connected set.

Distance to a region uses its nearest sampled block to the search center. A group uses the greatest of those nearest distances. Each result also gives a sampled block near the region’s area centroid. Rank by nearest, total area or summed shared edge lengths. At most twelve ranked results are shown. The engine stops at 24,000 labeled patches or a bounded combination and proximity budget. An interrupted ranking is marked partial. A coarse scan can miss a thin strip, merge two patches or change a contact ratio. Treat an empty result as applying only to this area and resolution.

## Anvil addressing

For each of X and Z, use mathematical floor division. A block position first rounds down to its containing block. Chunk coordinates are floor(block / 16), regions are floor(chunk / 32), and a local chunk is chunk − 32 × region. In a file, the chunk header index is local X + 32 × local Z. Y changes the vertical section, never the filename.

An input region R covers chunks 32R through 32R + 31 and blocks 512R through 512R + 511. The filename is `r.<regionX>.<regionZ>.mca`. All displayed endpoints are inclusive. The lookup accepts signed 32-bit block coordinates or equivalent whole chunk and region coordinates. Numbers outside the ordinary world are useful only for address math.

| Dimension | Java 26.1 and later | Prior Java layout |
| --- | --- | --- |
| Overworld | `dimensions/minecraft/overworld/` | World root |
| Nether | `dimensions/minecraft/the_nether/` | `DIM-1/` |
| End | `dimensions/minecraft/the_end/` | `DIM1/` |

Append `region/`, `entities/` or `poi/` and then the filename. The lookup recognizes standard dimension markers in Windows and POSIX paths. A bare filename carries no dimension. Use the selectors when a path has no marker. Custom servers and old worlds can store these files differently. No disk check is performed. See the [official layout change](https://feedback.minecraft.net/hc/en-us/articles/44551668333837-Minecraft-Java-Edition-26-1) and [region format reference](https://minecraft.wiki/w/Region_file_format).
