# Build and deployment

## Browser files

Use Node.js 24 and npm for the tested path. This project has no npm dependencies. The `private` flag in `package.json` prevents accidental npm publication and has no effect on the MIT license.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm start
```

`tools/build.mjs` checks the static file inventory and parses each browser script. It copies the approved files from `docs/` into `dist/` byte for byte. The empty `docs/.nojekyll` marker belongs only to GitHub Pages. The server reads the checked output into memory at startup. Restart it after changes.

Open [localhost](http://127.0.0.1:4173/). To use another port on a POSIX shell, run `PORT=8080 npm start`. The local server accepts GET and HEAD requests on the loopback interface.

The browser needs BigInt, IndexedDB, canvas, modern decompression streams and WebGL for 3D. Use HTTPS or localhost for browser cryptography and clipboard access. If WebGL or the model source is unavailable, try a section drawing. Serve the website over HTTP instead of opening a file URL directly.

## Upgrading from 0.3

If you built 0.3 locally, move the previously generated `dist/` directory outside the project before building 0.4. The build rejects extra files in either input or output, including the old map engine. A fresh checkout needs no cleanup. The local schematic library uses browser storage, separate from the generated website files.

## GitHub Pages

The publishing source is the `/docs` folder on the `main` branch. The website is all static files, so Pages does not need a package install, repository secret, client bundle download or a custom workflow. Relative URLs keep the site working under a project path.

1. Run the offline tests and the [browser checks](TESTING.md).
2. Review every staged path. The web root must match `tools/files.mjs` plus the empty Pages marker. Keep personal builds, client archives, packs, caches, credentials and server files out of the repository.
3. Use **Settings → Pages → Deploy from a branch**, select **main** and **/docs**, and save. [GitHub’s publishing source guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) describes the settings.
4. Check the published URL in a clean browser. Verify the title, model, pattern editor and separate exact viewer under the project path. Check all three former seed tool bookmarks and their destinations in a signed-out browser.

For another host, serve the contents of `dist/` over HTTPS. If you set a Content Security Policy, allow same-origin scripts, blob images and the Mojang asset origin for online 3D. The local server in `tools/serve.mjs` gives one working example.
