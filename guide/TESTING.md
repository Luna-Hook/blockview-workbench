# Verification

## Automated suite

```sh
npm test
```

The Node suite runs after a checked build. It covers component stitching, clipped cells, shared edges and directed percentages, graph logic, proximity, seed precision, generator limits, negative Anvil boundaries, model picking, alpha cutouts, texture averages, section controls, saved imports, preflight validation, comparisons and build checks.

The synthetic boundary matrix combines each of **−513, −512, −17, −16, −1, 0, 15, 16, 511 and 512** with every other value on the second axis. It checks integer containment, inclusive chunk and region ranges, local offsets, region filenames and reciprocal conversion. File path tests use both Windows and POSIX separators.

## Optional browser acceptance tests

Install Playwright in an isolated Python environment. The package and browser are test tools only.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install playwright==1.60.0
python -m playwright install chromium
npm run build
python tests/browser.py
```

The test starts a temporary loopback server unless you pass a URL. It creates the Sponge, Litematica and BVT3 fixtures entirely in memory. A clean browser checks a direct lookup link, local-only mode, an example map, a three-biome OR query, region math, phone and desktop layouts, picking above and below a slab, X/Y/Z cuts, the five texture tiers, six pattern shapes, saved imports after reload and an exact scene.

A second browser starts with WebGL disabled. It checks all 256 cell centers in a 16 × 16 section, taps the last cell on a high-density touch display, compares the canvas and outline bounds and uses both zoom controls. The test covers fallback and local-only modes at widths from 320 to 1,366 pixels.

Online mode requires network access to Mojang’s client asset host. To test without those requests, point `BLOCKVIEW_CLIENT` to an original Java Edition 1.21.11 client JAR you already have. This option is restricted to loopback and the client is read by the test browser only. Keep it outside the repository.

```sh
BLOCKVIEW_CLIENT="/path/to/1.21.11.jar" python tests/browser.py
python tests/browser.py https://luna-hook.github.io/blockview-workbench/
```

The public URL check uses a clean browser and synthetic inputs. A 390-pixel viewport or touch emulation tests layout and interactions, not a physical phone or every mobile GPU.

## Generator evidence

`tests/seed-wasm.cjs` exercises upstream reference sequences for Java 1.18.2, 1.19.2, 1.19.4 and 1.20.6, each across 4,096 seeds. For 1.21.1, 1.21.3 and 1.21.4 the suite uses published cherry grove and pale garden examples and checks the transition between biome tables. These checks are narrower than the client comparisons below.

Four installed, unmodified Java clients were also queried at fixed block coordinates through their biome APIs. The probes use six synthetic seeds, all three dimensions and a spread of Y values. A second series for 26.2 and 26.3 covers coordinates up to the world edge. Each digest is computed from one line per observation, with dimension, signed decimal seed, X, Y, Z and lowercase biome name separated by spaces, followed by LF. The generation schedule, seed list, checksums and known tie cases are in the test source.

| Java release | Standard comparisons | Extended comparisons | Differences |
| --- | ---: | ---: | ---: |
| 1.21.11 | 9,216 | — | 0 |
| 26.1.2 | 9,216 | — | 0 |
| 26.2 | 9,216 | 18,432 | 0 |
| 26.3 | 9,216 | 18,432 | 4 |

Four of 73,728 observations differed, at three distinct coordinates. The same point appeared in both series. These were 26.3 Overworld climate ties. At the same climate point, querying the Java client after opposite neighbors gave different answers. The Workbench uses a deterministic choice independent of tile traversal. The tests assert the known divergence and the original client digest separately. There are no special coordinates in the production generator.

The extended checks caught an overflow in the upstream End island calculation, which the build corrects. No mismatches remained for the sampled End and Nether points. This is evidence for these inputs only. It does not establish exact agreement across every world, version and coordinate.

## Manual checks before a release

- Load a saved build in an empty browser profile and verify the item reopens after reload. Select a face through a stair or slab opening, then isolate a smaller cut and switch texture tiers.
- On a narrow viewport, confirm the entire product name remains visible, the tab menu works, settings are reachable and no page-level horizontal scroll is needed.
- Scan from a negative X/Z origin. Compare a coarse result with the one-block check. Confirm a patch ending at a scan edge is labeled incomplete and that an explicitly chosen border is distinguished.
- Pause an Economy scan, resume it and cancel. Verify the previous result is not presented as a new completed scan.
- Inspect the release tree and deployed assets. Do not use a real world or personal schematic in a public test.
