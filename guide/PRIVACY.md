# Privacy and storage

## Before opening a private file

- For local-only game assets from the first page load, use [local-only mode](https://luna-hook.github.io/blockview-workbench/?assets=local) or append `?assets=local` to the local URL. The viewer starts in a section drawing. Choose the original Java 1.21.11 client JAR under **Assets** for 3D. Use a copy you are allowed to access. The browser checks its size and the release’s SHA-1 identifier, reads graphics data in memory and never runs the JAR.
- Normal online mode reads byte ranges directly from Mojang’s official Java client archive. A server that ignores ranges may return the whole archive. Requests omit credentials and the referrer. The host can see connection metadata and requested byte ranges, which could indicate asset choices. Switching to local mode later cannot undo earlier requests. Start with local-only mode for sensitive files.
- For an isolated origin, run `npm start` and open `http://127.0.0.1:4173/?assets=local`. This also avoids depending on the public web host. GitHub Pages projects under the same hostname share a browser origin. Do not assume paths isolate browser storage.

## What is saved

Valid imported schematics are copied into this browser’s IndexedDB for the **Saved builds** menu when storage is available. That local copy may contain the entire original file, including metadata that the renderer ignores. The library is limited to 12 entries, 120,000,000 total bytes and 30,000,000 bytes per entry. Storage quotas vary by device. Keep the original for backup.

Use **Remove selected** or **Clear library** to remove browser copies. This leaves the files on your disk alone. Saved viewpoints, pins and supply information can also use local storage. Clearing site data removes these settings and the library. A browser may evict site data independently.

The seed tools calculate in a browser worker. They send no seed queries to an application server. **Remember settings and seed here** saves the seed and settings to local storage in plain text. Uncheck it to remove those settings. Seed File Lookup uses form memory only and does not open a pasted path or check your files.

## Sharing

A static section link contains no world data. Copying a coordinate, a summary, a screenshot or a CSV can put sensitive values on your clipboard or in a download. Review the result before sharing it.

The code includes readers for older encrypted review links on compatible deployments. This repository contains no linked builds, keys, upload service or creation endpoint. A complete private link can grant access wherever the corresponding data is hosted. Never put it in a public issue.

If you report a problem, use synthetic coordinates and a small example you own. Keep private worlds, tokens, personal paths, resource packs, client archives and server binaries out of reports and pull requests.
