# Blockview Workbench

A browser workbench for reading Minecraft Java schematics, planning block patterns and comparing revisions. It runs on a static website. No account, world upload, paid API or application server is needed.

**[Open Blockview Workbench](https://luna-hook.github.io/blockview-workbench/)** · [Use only local game assets](https://luna-hook.github.io/blockview-workbench/?assets=local)

This is an independent tool. Mojang and Microsoft have no affiliation with it and do not endorse it.

## Start with a task

| Open | What you can do |
| --- | --- |
| [Inspect](https://luna-hook.github.io/blockview-workbench/#inspect) | Load a Java build, orbit, select a visible face, clip X, Y and Z together, inspect an individual section, save a view and export material counts. |
| [Build patterns](https://luna-hook.github.io/blockview-workbench/#patterns) | Draw circles, ellipses, rectangles, cylinders, spheres and domes. Step through the placement rows or export a layer and a coordinate list. |

The other tabs compare revisions, measure and pin locations, plan supplies and flag possible construction issues. The included lodge is drawn from code so you can try the tools before choosing a file. On a narrow screen, swipe through the tabs or open the grid menu.

## Where did the seed tools go?

Minecraft Seed Master now hosts [Seed Map](https://luna-hook.github.io/minecraft-seed-master/#map), [Seed Locator](https://luna-hook.github.io/minecraft-seed-master/#locator) and [Seed File Lookup](https://luna-hook.github.io/minecraft-seed-master/#file). The last tool converts Java block, chunk and region coordinates to Anvil filenames without a seed.

Old bookmarks show a link to the matching tool. Workbench never appends your seed, coordinates or build. To move a previously remembered seed, open [saved seed settings](https://luna-hook.github.io/blockview-workbench/#seed-map) in the same browser. Choose **Recover saved seed settings** and **Export settings JSON**. Keep that file private. In Seed Master, use **Share → Import library or settings**. For the number alone, choose **Copy seed**.

## What to expect

- Open Sponge v2/v3 `.schem`, Java `.litematic` and supported `.blockview` files. Full-volume models use the Workbench. BVT3 scenes open in a dedicated detailed viewer. Older numeric-ID `.schematic` files and full world folders are unsupported.
- The 3D renderer uses Java 1.21.11 models. It can read your original client JAR locally or request the required ranges directly from Mojang. The repository and Pages site contain no Minecraft textures, models or client archive. [Understand the network and storage choices](guide/PRIVACY.md).
- The five texture tiers use 1, 2, 4, 8 or 16 pixels per side. Geometry stays fixed when lowering texture detail. Expect differences in lighting, fluids, biome tint, entities and randomized variants. No redstone logic, inventories, commands or game code run here.

## Run locally

Use a recent Node.js release, preferably 24. The browser build has no npm dependencies.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Open [the local workbench](http://127.0.0.1:4173/). Serve it over HTTP or HTTPS so the browser can load resources and use local storage. The included server binds to loopback and serves only the checked static files.

- [Build the site and deploy Pages](guide/BUILDING.md)
- [Understand the renderer, bookmarks and limits](guide/ARCHITECTURE.md)
- [Run browser and numerical tests](guide/TESTING.md)
- [Review local storage and asset handling](guide/PRIVACY.md)

## License

The Workbench source is available under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for historical credits and exclusions. Game files and imported builds retain their respective owners’ rights.
