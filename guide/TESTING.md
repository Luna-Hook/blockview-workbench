# Verification

## Automated suite

```sh
npm test
```

The Node suite runs after a checked build. It covers model picking, alpha cutouts, texture averages, section controls, saved imports, preflight validation, comparisons and build checks.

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

The test starts a temporary loopback server unless you pass a URL. It creates the Sponge, Litematica and BVT3 fixtures entirely in memory. A clean browser checks local-only mode, all three former bookmarks, seed recovery, JSON export and removal, keyboard navigation, phone and desktop layouts, picking above and below a slab, X/Y/Z cuts, the five texture tiers, six pattern shapes, saved imports after reload and an exact scene.

A second browser starts with WebGL disabled. It checks all 256 cell centers in a 16 × 16 section, taps the last cell on a high-density touch display, compares the canvas and outline bounds and uses both zoom controls. The test covers fallback and local-only modes at widths from 320 to 1,366 pixels.

Online mode requires network access to Mojang’s client asset host. To test without those requests, point `BLOCKVIEW_CLIENT` to an original Java Edition 1.21.11 client JAR you already have. This option is restricted to loopback and the client is read by the test browser only. Keep it outside the repository.

```sh
BLOCKVIEW_CLIENT="/path/to/1.21.11.jar" python tests/browser.py
python tests/browser.py https://luna-hook.github.io/blockview-workbench/
```

The public URL check uses a clean browser and synthetic inputs. Phone viewport and touch emulation cover layout and interactions. Physical devices and individual mobile GPUs can still differ.

## Manual checks before a release

- Load a saved build in an empty browser profile and verify the item reopens after reload. Select a face through a stair or slab opening, then isolate a smaller cut and switch texture tiers.
- On a narrow viewport, confirm the entire product name remains visible, the tab menu works, settings are reachable and no page-level horizontal scroll is needed.
- Open `#seed-map`, `#seed-locator` and `#seed-file-lookup` in a new browser profile. Confirm the correct migration notice, the matching public destination and the absence of a seed or schematic in the outgoing URL.
- Confirm dismissal returns to Inspect and that the seed recovery option only reads the previous Workbench setting when requested.
- Inspect the release tree and deployed assets. Do not use a real world or personal schematic in a public test.
