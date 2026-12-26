# Third-party notices

## Cubiomes

The bundled `docs/biomes.wasm` incorporates code and biome tables from the [xpple fork of Cubiomes at c99af1a](https://github.com/xpple/cubiomes/tree/c99af1afdb4e4a17300e8ee281fdf72f646dda01), based on [Cubitect’s Cubiomes](https://github.com/Cubitect/cubiomes/tree/e61f90580cbdd883214a8054670dacae655e59c0). These sources and the reference checksum method used by the tests are provided under the [MIT notice included with the static application](docs/CUBIOMES-LICENSE.txt).

The small adapter in `tools/seed.c` selects supported versions, converts coordinates, applies a fixed memory budget and quantizes Nether comparisons. The build changes the intermediate integer width of two End island calculations to prevent overflow at large coordinates. `tools/cubiomes-lock.json` records the source revision and the hash of every input from that project. The build script checks them before applying the change in an isolated temporary directory.

The module is compiled with [Zig 0.13.0](https://ziglang.org/download/0.13.0/release-notes.html). Zig, the upstream checkout, the formatter, browser automation dependencies and Java clients are not included in this repository. There are no remote JavaScript packages, fonts, analytics libraries or npm runtime dependencies.

## Minecraft

Minecraft is a trademark of Microsoft. This is an independent community tool with no endorsement or affiliation from Mojang or Microsoft.

The Workbench license covers its own source. It grants no rights in Minecraft, resource packs, client files, worlds or other people’s schematics. Users can provide an original Java Edition client to read their own models locally. In online mode the browser contacts Mojang’s official asset host directly. The static host does not mirror or proxy the game. No Java client classes are executed by the viewer.

See the [Minecraft EULA](https://www.minecraft.net/en-us/eula) and [Minecraft Usage Guidelines](https://www.minecraft.net/en-us/usage-guidelines) before distributing game content. The [Java 26.1 release notes](https://feedback.minecraft.net/hc/en-us/articles/44551668333837-Minecraft-Java-Edition-26-1) describe the dimension folder migration used in Seed File Lookup.

## Test references

The seed checks include a [Pale Garden example from the 1.21.4 release notes](https://www.minecraft.net/ja-jp/article/minecraft-java-edition-1-21-4) and a [published cherry grove seed](https://www.minecraft-guides.com/seeds/1-21/cherry-blossom/). The rest of the version checks use synthetic inputs, public upstream reference checksums or digests of point observations. The repository contains no game data dumps or saved worlds.
