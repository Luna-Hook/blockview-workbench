# Blockview Workbench

A browser workbench for reading Minecraft Java schematics, planning block patterns, mapping biomes and locating Anvil files. It runs on a static website. No account, world upload, paid API or application server is needed.

**[Open Blockview Workbench](https://luna-hook.github.io/blockview-workbench/)** · [Use only local game assets](https://luna-hook.github.io/blockview-workbench/?assets=local)

This is an independent tool. Mojang and Microsoft have no affiliation with it and do not endorse it.

## Start with a task

| Open | What you can do |
| --- | --- |
| [Inspect](https://luna-hook.github.io/blockview-workbench/#inspect) | Load a Java build, orbit, select a visible face, clip X, Y and Z together, inspect an individual section, save a view and export material counts. |
| [Build patterns](https://luna-hook.github.io/blockview-workbench/#patterns) | Draw circles, ellipses, rectangles, cylinders, spheres and domes. Step through the placement rows or export a layer and a coordinate list. |
| [Seed Map](https://luna-hook.github.io/blockview-workbench/#seed-map) | Enter a numeric Java seed, version, dimension, X/Z center and Y slice. Pan, zoom, pin a point and copy its coordinates. |
| [Seed Locator](https://luna-hook.github.io/blockview-workbench/#seed-locator) | Find continuous patches by biome, area and span. Under Advanced relationships, connect two to five different biomes with touching or nearby rules. |
| [Seed File Lookup](https://luna-hook.github.io/blockview-workbench/#seed-file-lookup) | Convert block positions, chunks, regions and `r.X.Z.mca` paths. Inspect local chunk indices or copy a terrain, entity or POI path. No seed needed. |

The other tabs compare revisions, measure and pin locations, plan supplies and flag possible construction issues. The included lodge is drawn from code so you can try the tools before choosing a file. On a narrow screen, swipe through the tabs or open the grid menu.

## A quick example

In **Seed File Lookup**, enter block X `-1` and Z `0`. It lies in chunk `-1 0`, region `-1 0`, at local chunk `31 0`. The file is `r.-1.0.mca`. Switch to **File** to see its full X range of −512 through −1 and Z range of 0 through 511. The tool calculates addresses without inspecting your disk.

In **Seed Locator**, try the example or use your own signed 64-bit seed. Set Center X and Z to your starting point. Choose a biome and a minimum area in square blocks. A patch touching a scan edge can extend beyond the search. Zoom in or use the one-block check when it fits. [See the search rules and limits](guide/ARCHITECTURE.md#biome-search).

## What to expect

- Open Sponge v2/v3 `.schem`, Java `.litematic` and supported `.blockview` files. Full-volume models use the Workbench. BVT3 scenes open in a dedicated detailed viewer. Older numeric-ID `.schematic` files and full world folders are unsupported.
- The 3D renderer uses Java 1.21.11 models independently of the version selected for seed generation. It can read your original client JAR locally or request the required ranges directly from Mojang. The repository and Pages site contain no Minecraft textures, models or client archive. [Understand the network and storage choices](guide/PRIVACY.md).
- The five texture tiers use 1, 2, 4, 8 or 16 pixels per side. Geometry stays fixed when lowering texture detail. Expect differences in lighting, fluids, biome tint, entities and randomized variants. No redstone logic, inventories, commands or game code run here.
- The seed tools predict a horizontal biome slice in standard Java worlds. They do not reconstruct terrain elevation, structures or modified chunks. Bedrock, custom generation, large biomes and data packs are outside the supported settings.
- Supported seed releases are Java 1.18.2, 1.19.2, 1.19.4, 1.20.6, 1.21.1, 1.21.3, 1.21.4, 1.21.11, 26.1.2, 26.2 and 26.3. Check [validation evidence](guide/TESTING.md) for the known climate-boundary differences in 26.3.

## Run locally

Use a recent Node.js release, preferably 24. The browser build has no npm dependencies.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Open [the local workbench](http://127.0.0.1:4173/). Serve it over HTTP or HTTPS so browser modules, workers and local storage work correctly. The included server binds to loopback and serves only the checked static files.

- [Build the site, reproduce the WebAssembly module and deploy Pages](guide/BUILDING.md)
- [Understand the renderer, search math and budgets](guide/ARCHITECTURE.md)
- [Run browser and numerical tests](guide/TESTING.md)
- [Review local storage and asset handling](guide/PRIVACY.md)

## License

The Workbench source is available under the [MIT License](LICENSE). The biome module includes [MIT-licensed Cubiomes code](docs/CUBIOMES-LICENSE.txt). See [third-party notices](THIRD_PARTY_NOTICES.md) for provenance, changes and exclusions. Game files and imported builds retain their respective owners’ rights.
