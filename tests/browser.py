"""Browser acceptance checks on synthetic files. See guide/TESTING.md."""
import contextlib
import gzip
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


def string(value):
    body = value.encode("utf8")
    return struct.pack(">H", len(body)) + body


def field(code, name, data):
    return bytes([code]) + string(name) + data


def mapping(fields):
    return b"".join(fields) + b"\0"


def xyz(x, y, z):
    return mapping(field(3, key, struct.pack(">i", n)) for key, n in zip("xyz", (x, y, z)))


def synthetic_schematic():
    # A slab in front of a stone face. A ray above the slab must pass through.
    states = ["air", "stone", "oak_slab[type=bottom,waterlogged=false]",
              "oak_stairs[facing=east,half=bottom,shape=straight,waterlogged=false]"]
    palette = mapping(field(3, "minecraft:" + key, struct.pack(">i", i))
                      for i, key in enumerate(states))
    grid = bytearray(3 * 3 * 3)
    grid[10], grid[13], grid[17] = 1, 2, 3
    blocks = mapping([field(10, "Palette", palette), field(7, "Data", struct.pack(">i", len(grid)) + grid)])
    volume = mapping([field(2, n, struct.pack(">h", 3)) for n in ("Width", "Height", "Length")] +
                     [field(10, "Blocks", blocks), field(3, "Version", struct.pack(">i", 3))])
    return gzip.compress(field(10, "Schematic", volume), mtime=0)


def synthetic_litematic():
    palette = b"\x0a" + struct.pack(">i", 2)
    for name in ["minecraft:air", "minecraft:stone"]:
        palette += mapping([field(8, "Name", string(name))])
    region = mapping([
        field(10, "Position", xyz(0, 0, 0)),
        field(10, "Size", xyz(-2, 1, 1)),
        field(9, "BlockStatePalette", palette),
        field(12, "BlockStates", struct.pack(">iQ", 1, 4)),
    ])
    regions = mapping([field(10, "Sample", region)])
    return gzip.compress(field(10, "", mapping([field(10, "Regions", regions)])), mtime=0)


def synthetic_exact():
    cells = [(x, 0, z, 0, 0) for x in range(5) for z in range(5)]
    data = struct.pack("<I", len(cells)) + b"".join(struct.pack("<5H", *c) for c in cells)
    blob = gzip.compress(data, mtime=0)
    manifest = {
        "name": "Exact test", "shapeXYZ": [5, 2, 5],
        "palette": [{"Name": "minecraft:stone", "Properties": {}}], "used": [0],
        "tiles": [{"file": "tile.gz", "bounds": [0, 0, 0, 5, 2, 5],
                   "compressedBytes": len(blob), "count": len(cells)}],
    }
    raw = json.dumps(manifest).encode()
    return b"BVT3" + struct.pack("<I", len(raw)) + raw + blob


@contextlib.contextmanager
def site():
    if len(sys.argv) > 1:
        url = sys.argv[1]
        assert url.startswith(("https://", "http://127.0.0.1:"))
        yield url.rstrip("/") + "/"
        return
    root = Path(__file__).resolve().parents[1]
    with subprocess.Popen(["node", "tools/serve.mjs"], cwd=root, env={**os.environ, "PORT": "0"},
                          stdout=subprocess.PIPE, text=True) as server:
        try:
            url = server.stdout.readline().strip().split(" ")[-1]
            assert url.startswith("http://127.0.0.1:")
            yield url
        finally:
            server.terminate()


def accessible_sections(browser, url):
    """Zoom controls and the WebGL warning must leave the entire section reachable."""
    page = browser.new_page(is_mobile=True, has_touch=True, device_scale_factor=2,
                            viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("requestfailed", lambda r: errors.append(r.failure))
    try:
        for query in ["", "?assets=local"]:
            page.goto(url + query)
            page.wait_for_function("()=>window.Workbench?.model()?.dim[0]===38")
            assert page.is_visible("#drawing")
            for width, height in [(390, 844), (320, 700), (768, 960), (1366, 900)]:
                page.set_viewport_size({"width": width, "height": height})
                # A solid 16 × 16 square from the procedural demo foundation.
                page.evaluate("()=>Workbench.frame({bounds:[[1,16],[1,2],[1,16]],drawing:{axis:1,layer:1}})")
                page.locator("#drawing").scroll_into_view_if_needed()
                page.evaluate("()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))")
                point = page.evaluate("""() => {
                    const canvas = document.getElementById('drawing');
                    const r = canvas.getBoundingClientRect();
                    const cell = (Math.min(canvas.width, canvas.height) - 46) / 16;
                    let x, y;
                    for (let i=0; i<16; i++) for (let j=0; j<16; j++) {
                        x = r.left + r.width * (.5 + (i-7.5) * cell / canvas.width);
                        y = r.top + r.height * (.5 + (j-7.5) * cell / canvas.height);
                        if (document.elementFromPoint(x,y) !== canvas)
                            throw Error('Section cell obstructed at ' + i + ',' + j);
                    }
                    return [x, y];
                }""")
                page.touchscreen.tap(*point)
                page.wait_for_function("()=>document.querySelector('#block-outline[data-cell]')")
                assert page.evaluate("Workbench.selection()") == [16, 1, 16]
                assert page.evaluate("""() => {
                    const a = document.querySelector('#drawing').getBoundingClientRect();
                    const b = document.querySelector('#block-outline').getBoundingClientRect();
                    return ['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1);
                }""")
                page.locator("#zoomin").tap()
                page.wait_for_function("()=>document.querySelector('#stamp').textContent.includes('%')")
                page.locator("#zoomout").tap()
                page.wait_for_function("()=>!document.querySelector('#stamp').textContent.includes('%')")
        assert not errors, errors
        print("PASS  unobstructed sections, touch selection, outline and zoom without WebGL")
    finally:
        page.close()


def exercise(page, url):
    page.set_default_timeout(35000)
    client = os.getenv("BLOCKVIEW_CLIENT")
    if client and urlparse(url).hostname != "127.0.0.1":
        raise ValueError("Local clients can only be tested on loopback.")
    errors, net = [], []
    page.on("pageerror", lambda e: errors.append(e.stack[:390] if e.stack else str(e)))
    page.on("request", lambda r: net.append((r.method, r.url)))
    page.on("console", lambda m: print(m.type, m.text[:180]) if m.type == "error" else None)
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])

    def ready():
        page.wait_for_function("""() => document.querySelector('#status').textContent.includes('faces') ||
                              !document.querySelector('#viewport-alert').hidden""")
        assert page.locator("#viewport-alert").is_hidden(), page.text_content("#viewport-alert")
        page.evaluate("() => new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))")

    def upload(name, data):
        page.set_input_files("#file", {"name": name, "mimeType": "application/octet-stream", "buffer": data})

    def pick(height):
        page.evaluate("(h) => Workbench.frame({eye:[1.5,h,4], angles:[0,0]})", height)
        ready()
        page.click("#model")
        page.wait_for_function("()=>Workbench.selection() && document.querySelector('#block-outline path').getAttribute('d')")
        return page.evaluate("() => Workbench.selection()")

    def drawn():
        page.wait_for_function("""()=>document.querySelector('#seed-bar').hidden &&
            document.querySelector('#seed-progress').textContent.includes('cells')""")
        assert page.locator("#seed-error").is_hidden()

    # File lookup also has a shareable URL with no seed or build information.
    page.goto(url+"#seed-file-lookup")
    page.wait_for_selector("#region-name")
    assert page.inner_text("#region-name") == "r.-1.1.mca"
    assert not any("piston-data" in u for m,u in net)
    # Verify that a local-only cold start and seed scan never request game assets.
    page.goto(url+"?assets=local")
    page.wait_for_function("()=>window.Workbench?.model()?.dim[0]===38")
    assert page.title() == "Blockview Workbench"
    assert page.is_visible("#drawing")
    page.click("#seedMapTab")
    drawn()
    assert "Pale Garden" in page.inner_text("#seed-hover")
    page.click("#seedLocateTab")
    page.click("#seed-run")
    drawn()
    assert page.is_visible("#seed-results")
    assert "Pale Garden" in page.inner_text("#seed-details")
    page.click("#seed-advanced summary")
    page.check("#seed-linked")
    page.click("#seed-add-region")
    page.click("#seed-add-edge")
    page.select_option("#seed-join", "or")
    page.click("#seed-run")
    drawn()
    assert "%" in page.inner_text("#seed-details")
    page.click("#seedFileTab")
    page.fill("#region-x", "-1")
    page.fill("#region-z", "0")
    assert page.inner_text("#region-name") == "r.-1.0.mca"
    page.click("#region-copy-chunk")
    assert page.evaluate("navigator.clipboard.readText()") == "-1 0"
    page.locator("#region-modes label").filter(has_text="File").click()
    page.fill("#region-file", "DIM-1/poi/r.-1.0.mca")
    assert "DIM-1/region/r.-1.0.mca" in page.inner_text("#region-paths")
    assert "-512" in page.inner_text("#region-table")
    for width in [1366, 768, 390, 320]:
        page.set_viewport_size({"width": width, "height": 844})
        for tab in ["#planTab", "#seedFileTab"]:
            page.click(tab)
            assert page.evaluate("() => innerWidth >= document.documentElement.scrollWidth")
            assert "Workbench" in page.inner_text(".brand")
            if tab == "#planTab":
                assert page.evaluate("""() => parseFloat(getComputedStyle(
                    document.querySelector('.roadmap > .help')).paddingTop) >= 14""")
    print("PASS  local-only mode, seed scan, three-region query, file lookup, mobile brand and spacing")
    assert all(urlparse(u).netloc == urlparse(url).netloc for m, u in net), "Unexpected online asset request"

    page.set_viewport_size({"width": 1366, "height": 900})
    page.click("#viewTab")
    if client:
        page.set_input_files("#client-file", client)
    else:
        page.goto(url)
    ready()
    print("PASS  demo", page.inner_text("#status"))
    upload("Shape test.schem", synthetic_schematic())
    page.wait_for_function("()=>Workbench.model().dim[0]===3")
    ready()
    assert pick(1.75) == [1, 1, 0]
    assert pick(1.25) == [1, 1, 1]
    page.evaluate("() => Workbench.frame({bounds:[[1,1],[1,1],[0,1]],angles:[0,.45]})")
    page.wait_for_function("()=>Workbench.counts().cut.reduce((n,x)=>n+x,0)===2")
    assert page.locator("#axes input[type=number]").evaluate_all("els => els.map(e=>e.value)") == ["1","1","1","1","0","1"]
    faces = set()
    for tier in ["1","2","4","8","16"]:
        page.select_option("#tex-detail", tier)
        page.wait_for_function("t=>document.querySelector('#status').textContent.includes('· '+t+' × '+t+' textures')", arg=tier)
        ready()
        faces.add(page.inner_text("#status").split("·")[-1])
    assert len(faces) == 1
    page.click("#mode2")
    for axis in ["0","1","2"]:
        page.select_option("#layerAxis", axis)
        assert page.is_visible("#drawing")
    page.click("#toolsTab")
    for shape in ["Circle","Ellipse","Cylinder","Sphere","Dome","Rectangle"]:
        page.select_option("#shape", label=shape)
        assert page.inner_text("#patternReport").strip()
    page.click("#viewTab")
    page.wait_for_function("()=>document.querySelector('#saved-builds select').options.length>=2")
    page.reload()
    page.wait_for_function("()=>document.querySelector('#saved-builds select').options.length>=2")
    page.select_option("#saved-builds select", index=1)
    page.wait_for_function("()=>Workbench.model().dim[0]===3")
    upload("Pair.litematic", synthetic_litematic())
    page.wait_for_function("()=>Workbench.model().origin[0]===-1")
    assert page.evaluate("()=>[...Workbench.model().grid]") == [0,1]
    print("PASS  slab picks, all clipping axes, texture tiers, patterns, storage and both NBT readers")
    upload("Exact test.blockview", synthetic_exact())
    page.wait_for_url("**/exact-review/index.html?*")
    if client:
        page.set_input_files("#vanilla-file", client)
    page.wait_for_function("()=>document.querySelector('#scene').dataset.exactComplete==='true'")
    assert page.inner_text("#exact-title") == "Exact test"
    assert page.locator("#scene").get_attribute("data-ready") == "true"
    for key in ["low", "above", "detail", "orbit"]:
        page.click("#"+key)
        page.wait_for_function("k=>document.querySelector('#scene').dataset.mode===k", arg=key)
    page.click("#workbench-return")
    page.wait_for_selector("#viewTab")
    print("PASS  exact scene, orbit presets and return path")
    assert not errors, errors
    assert all(method == "GET" and "3515201313347228787" not in u for method,u in net)
    assert all(urlparse(u).netloc in {urlparse(url).netloc, "piston-data.mojang.com"} for m,u in net)
    if client:
        assert all(urlparse(u).netloc == urlparse(url).netloc for m,u in net)
    print("PASS  no script errors, unexpected hosts or uploads")


if __name__ == "__main__":
    with site() as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=[
            "--enable-unsafe-swiftshader", "--disable-background-networking",
            "--use-gl=angle", "--use-angle=swiftshader",
        ])
        try:
            exercise(browser.new_page(viewport={"width":1366,"height":900}), base)
        finally:
            browser.close()
        fallback = playwright.chromium.launch(headless=True, args=[
            "--disable-webgl", "--disable-background-networking",
        ])
        try:
            accessible_sections(fallback, base)
        finally:
            fallback.close()
