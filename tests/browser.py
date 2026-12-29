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


def former_bookmarks(page, url):
    """Follow old bookmarks without leaking local data or loading a map engine."""
    routes = [
        ("#seed-map", "Seed Map", "https://luna-hook.github.io/minecraft-seed-master/#map"),
        ("#seed-locator", "Seed Locator", "https://luna-hook.github.io/minecraft-seed-master/#locator"),
        ("#seed-file-lookup", "Seed File Lookup", "https://luna-hook.github.io/minecraft-seed-master/#file"),
    ]
    seed = "-9223372036854775808"
    current = page.locator("#tool-destination")
    controls = page.locator("#old-seed summary")
    for (hash_, label, destination), width in zip(routes, (1366, 320, 390)):
        page.set_viewport_size({"width": width, "height": 844})
        page.goto(url + "?assets=local" + hash_)
        page.wait_for_selector("#tool-move")
        assert page.title() == "Blockview Workbench"
        assert page.inner_text("#tool-move-title") == label + " has moved"
        assert page.locator("#tool-move-title:focus").count() == 1
        assert page.locator("#planTab[aria-selected=true]").count() == 1
        assert page.locator("[role=tab]").count() == 7
        assert page.locator("#workspace-select option").count() == 7
        assert not page.locator("#seedMapTab, #seedLocateTab, #seedFileTab, #seedFilePage, #region-form, #seed-panel-template").count()
        assert current.get_attribute("href") == destination
        assert current.get_attribute("target") == "_blank"
        assert set(current.get_attribute("rel").split()) >= {"noopener", "noreferrer"}
        assert current.get_attribute("referrerpolicy") == "no-referrer"
        assert page.inner_text("#old-seed-value") == ""
        if hash_ == "#seed-file-lookup":
            assert "No seed required" in page.inner_text("#move-context")
            continue
        controls.click()
        if width == 1366:
            page.wait_for_function("()=>document.querySelector('#old-seed-status').textContent.includes('No Workbench')")
            page.evaluate("""seed => {
              localStorage.setItem('blockview.seed.v1', JSON.stringify({world: {seed, x:-513, z:511}, query:{nodes:[{id:1}],edges:[]}, economy:true, advanced:false}));
              localStorage.setItem('test.keep', 'still here');
            }""", seed)
        else:
            page.wait_for_selector("#old-seed-copy")
            assert page.inner_text("#old-seed-value") == seed
            assert page.evaluate("() => innerWidth >= document.documentElement.scrollWidth")
            with page.expect_download() as download:
                page.click("#old-seed-export")
            assert download.value.suggested_filename == "workbench-settings.json"
            assert json.loads(download.value.path().read_text()) == json.loads(
                page.evaluate("localStorage.getItem('blockview.seed.v1')"))
            page.click("#old-seed-copy")
            assert page.evaluate("navigator.clipboard.readText()") == seed
            assert current.get_attribute("href") == destination
            assert seed not in page.url
            page.once("dialog", lambda dialog: dialog.dismiss())
            page.click("#old-seed-remove")
            assert page.evaluate("localStorage.getItem('blockview.seed.v1')") is not None
            page.once("dialog", lambda dialog: dialog.accept())
            page.click("#old-seed-remove")
            assert page.evaluate("localStorage.getItem('blockview.seed.v1')") is None
            assert page.evaluate("localStorage.getItem('test.keep')") == "still here"
            assert page.inner_text("#old-seed-value") == ""
    page.click("#tool-dismiss")
    assert page.locator("#tool-move").is_hidden()
    assert page.locator("#viewTab:focus").count() == 1
    assert not urlparse(page.url).fragment
    page.keyboard.press("ArrowRight")
    assert page.locator("#toolsTab:focus").count() == 1
    page.keyboard.press("End")
    assert page.locator("#planTab:focus").count() == 1
    page.click(".roadmap a[href='#seed-map']")
    page.wait_for_selector("#tool-move")
    page.select_option("#workspace-select", label="Compare")
    assert page.locator("#tool-move").is_hidden()
    page.click("#planTab")
    page.click(".roadmap a[href='#seed-locator']")
    page.wait_for_selector("#tool-move")
    assert page.inner_text("#tool-move-title") == "Seed Locator has moved"
    page.goto(url + "#seed-map-extra")
    page.wait_for_selector("#tool-move", state="hidden")
    assert page.locator("#tool-move").is_hidden()
    page.set_viewport_size({"width": 1366, "height": 900})
    print("PASS  three old bookmarks, settings export, private seed recovery, dismissal and keyboard navigation")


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

    former_bookmarks(page, url)
    assert not any("piston-data" in u or "seed-worker" in u or ".wasm" in u or
                   "anvil.js" in u or "file-lookup." in u for m,u in net)
    page.goto(url+"?assets=local")
    page.wait_for_function("()=>window.Workbench?.model()?.dim[0]===38")
    assert page.title() == "Blockview Workbench"
    assert page.is_visible("#drawing")
    page.click("#compareTab")
    page.click("#diff-demo")
    page.wait_for_selector("#diff-rows tr")
    assert page.is_enabled("#diff-export")
    page.click("#marksTab")
    page.fill("#pin-note", "Temporary build marker")
    page.click("#pin-b")
    assert "Temporary build marker" in page.inner_text("#pin-list")
    page.click("#supplyTab")
    page.wait_for_selector("#supply-rows tr")
    assert page.is_enabled("#supply-export")
    page.click("#auditTab")
    page.click("#audit-demo")
    page.wait_for_selector("#audit-rows tr")
    assert page.is_enabled("#audit-export")
    for width in [1366, 768, 390, 320]:
        page.set_viewport_size({"width": width, "height": 844})
        for tab in ["#planTab", "#marksTab", "#supplyTab", "#compareTab", "#auditTab", "#viewTab", "#toolsTab"]:
            page.click(tab)
            assert page.evaluate("() => innerWidth >= document.documentElement.scrollWidth")
            assert "Workbench" in page.inner_text(".brand")
            if tab == "#planTab":
                assert page.evaluate("""() => parseFloat(getComputedStyle(
                    document.querySelector('.roadmap > .help')).paddingTop) >= 14""")
    print("PASS  local-only mode, seven workspaces, mobile brand and spacing")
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
