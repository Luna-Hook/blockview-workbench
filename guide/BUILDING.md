# Build and deployment

## Browser files

Use Node.js 24 and npm for the tested path. This project has no npm dependencies. The `private` flag in `package.json` prevents accidental npm publication and has no effect on the MIT license.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm start
```

`tools/build.mjs` verifies the static file inventory, parses browser scripts, checks the bundled WebAssembly digest and confirms it has no host imports. It copies the approved files from `docs/` into `dist/` byte for byte. The empty `docs/.nojekyll` marker belongs only to GitHub Pages. The server reads the checked output into memory at startup. Restart it after changes.

Open [localhost](http://127.0.0.1:4173/). To use another port on a POSIX shell, run `PORT=8080 npm start`. The local server accepts GET and HEAD requests on the loopback interface.

The browser needs BigInt, WebAssembly, Web Workers, IndexedDB, canvas, modern decompression streams and WebGL for 3D. Use HTTPS or localhost for browser cryptography and clipboard access. If WebGL or the model source is unavailable, try a section drawing. Serve the website over HTTP instead of opening a file URL directly.

## Reproduce the biome module

A normal build uses the checked-in `docs/biomes.wasm`. To verify that binary independently, install [Zig 0.13.0](https://ziglang.org/download/) and check out the pinned source outside this project. Keep LF line endings. This optional step requires no Minecraft client or saved world.

```sh
git clone https://github.com/xpple/cubiomes.git ../cubiomes
git -C ../cubiomes checkout --detach c99af1afdb4e4a17300e8ee281fdf72f646dda01
zig version
npm run wasm -- ../cubiomes --check
```

The script uses `ZIG` when the compiler is outside PATH. `ZIG_LIB_DIR` can point to the matching Zig `lib` directory. Source inputs are checked against `tools/cubiomes-lock.json` before compilation. All intermediate files stay in a temporary directory.

The expected SHA-256 is `90d586a16a3487f9272719eac2d9ceb08947fe1f709f48b67d48ca344d2fc012`. The `--check` option compares the rebuilt bytes without replacing the bundled module. To intentionally update the generator, review changes in the upstream license, sources and tables, update the lock, build without `--check`, compare the test vectors and update the verified digest only after reviewing the differences.

## GitHub Pages

The publishing source is the `/docs` folder on the `main` branch. The website is all static files, so Pages does not need a package install, repository secret, client bundle download or a custom workflow. Relative URLs keep the site working under a project path.

1. Run the offline tests and the [browser checks](TESTING.md).
2. Review every staged path. The web root must match `tools/files.mjs` plus the empty Pages marker. Keep personal builds, client archives, packs, caches, credentials and server files out of the repository.
3. Use **Settings → Pages → Deploy from a branch**, select **main** and **/docs**, and save. [GitHub’s publishing source guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) describes the settings.
4. Check the published URL in a clean browser. Verify the title, model, a seed query and file lookup. Test the WebAssembly request and the separate exact viewer under the project path.

For another host, serve the contents of `dist/` over HTTPS. Use `application/wasm` for the module. Allow same-origin scripts and workers. If you set a Content Security Policy, allow WebAssembly compilation, blob images and the Mojang asset origin for online 3D. The local server in `tools/serve.mjs` gives one working example.
