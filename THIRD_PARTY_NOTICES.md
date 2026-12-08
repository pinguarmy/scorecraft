# Third-party notices

ScoreCraft is licensed under AGPL-3.0-or-later. The desktop application also distributes separate programs, libraries, OCR data, fonts and recordings under their own licenses. Inclusion in ScoreCraft does not relicense those works. This file is the readable index; the desktop app's `resources/licenses` directory and the original files inside each bundled runtime contain the license texts and attribution notices.

## Corresponding source

The release page that offers a ScoreCraft desktop binary must also offer these source downloads, at no additional charge:

- `scorecraft-source.zip`: the source and build scripts for the ScoreCraft binary.
- `ScoreCraft-<version>-omr-nonjvm-sources.zip`, where `<version>` is the ScoreCraft release version: Audiveris and the copyleft Java dependencies, plus the repackaging recipe.
- `ScoreCraft-Temurin-25.0.3+9-corresponding-source.tar.gz`: the macOS and Linux JVM source and build material.
- `ScoreCraft-Microsoft-OpenJDK-25.0.3+9-corresponding-source.tar.gz`: the Windows JVM source and build material.

The installed app also carries ScoreCraft's source at `resources/scorecraft/.data/source.zip` and machine-readable source directions at `resources/licenses/source-manifest.json`. Upstream project links below identify provenance. They do not replace the release source assets. AGPL section 6(d) permits a third-party source server when the binary download has clear source directions and equivalent access, but the distributor remains responsible for continued availability.[3]

## Audiveris and Java libraries

Audiveris 5.11.0 is distributed under AGPL-3.0-or-later. The official 5.11.0 tag resolves to commit `9e1e55cd2746037d059345881c53e6a6754bffbd`.[2][7] ScoreCraft starts from the official release payload, preserves `audiveris.jar` and the other used JARs byte-for-byte, and removes the unused nonfree Sun JAI dependency described below. Every desktop build also ships `scorecraft-audiveris-compat.jar`, an AGPL-3.0-or-later build of Audiveris classes patched by ScoreCraft. The patches keep Audiveris going when one part, barline, staff or chord is missing on a scanned page, instead of dropping the page, and when pages read side by side are not all ready; they also keep every movement when only some pages are read. They also render PDF pages at a multiple of the working resolution and average them down, and add a `ScoreCraftService` class that keeps Audiveris loaded between recognitions and lets each recognition set its own PDF resolution. On Windows they also make the `WellKnowns` class use ScoreCraft's own data directories. Its upstream source, patches and build instructions are in the corresponding-source downloads.

The OMR source archive includes the exact Audiveris source and source material for these copyleft or source-available components:

| Component | License or selected license option |
| --- | --- |
| iText 5.5.13.2 | AGPL-3.0[10] |
| Better Swing Application Framework 1.9.2 | LGPL-2.1[20] |
| Logback classic/core 1.4.14 | EPL-1.0 or LGPL-2.1[16] |
| JFreeChart 1.5.6 | LGPL-2.1[17] |
| JGraphT core 1.5.2 | EPL-2.0 or LGPL-2.1[18] |
| ProxyMusic 4.0.3 | LGPL-3.0[19] |
| Legacy JAXB API/runtime and JavaBeans Activation | CDDL-1.1 or GPL-2.0 with Classpath Exception[21] |

The generated `java-inventory.json` records every staged JAR, its SHA-256, its embedded notices and any supplemental notice. The `jar-notices` and `external` directories contain the actual texts. Apache-2.0 components require their license and applicable NOTICE files; MIT, BSD, ISC and Blue Oak components require their copyright and permission notices. Those permissive licenses do not require a corresponding-source offer.

### Sun JAI is omitted

The upstream Audiveris payload contains `jai-core-1.1.3.jar`, but Audiveris 5.11.0 does not use its legacy API. Sun's redistribution document requires `jai_core.jar` and `jai_codec.jar` together and imposes additional binary-only conditions.[12] ScoreCraft therefore omits `jai-core-1.1.3.jar` and does not distribute either legacy JAI implementation JAR or JAI source. The separately licensed `jai-imageio-core` and `jai-imageio-jpeg2000` JARs remain. Public notice validation fails if a legacy Sun JAI binary reappears.

## Bundled Java runtimes

The macOS and Linux payloads use Eclipse Temurin 25.0.3+9. Windows uses the complete, unmodified Microsoft Build of OpenJDK 25.0.3 distribution. Both are offered as OpenJDK under GPL-2.0 with the Classpath Exception.[13][14][15]

Each runtime retains its `legal` directory, including `LICENSE`, `ASSEMBLY_EXCEPTION`, third-party notices and relative links. `SCORECRAFT-SOURCE.txt` in the Java home names the matching ScoreCraft source release asset. Do not replace the Microsoft runtime with Temurin while retaining Microsoft's CRT files, or strip runtime files to reduce size.

## Electron and bundled npm code

Electron 45.6.1 is MIT-licensed.[6] Electron's own license and the Chromium third-party notices remain at these electron-builder locations:

- macOS: `Contents/Resources/LICENSE.electron.txt` and `Contents/Resources/LICENSES.chromium.html`.
- Windows and Linux: `LICENSE.electron.txt` and `LICENSES.chromium.html` beside the executable.

The ASAR contains bundled application code rather than a copy of `node_modules`. `npm-inventory.json` identifies npm packages seen in the esbuild input for the main process, and `npm/` contains their license and NOTICE files. Browser-rendering dependencies, including OpenSheetMusicDisplay, VexFlow and the embedded Gonville outlines, are documented in `score-rendering.txt`. Electron and the permissively licensed npm packages do not require a corresponding-source archive, but their notices must remain with the binary.

## OCR data, scores and recordings

- The English Tesseract model is `eng.traineddata` from tessdata commit `ced78752cc61322fb554c280d13360b35b8684e4`, SHA-256 `daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047`. It is Apache-2.0; its license and immutable source URL are shipped beside the model and in the consolidated notices.[4]
- The Salamander Grand Piano MP3 subset is by Alexander Holm under CC BY 3.0. The app retains the author, source and license attribution in `media/Salamander-*` and in the original public audio directory.[22]
- The Tone.js instrument samples are CC BY 3.0, with the upstream sample-source information and license retained in `media/Tonejs-*`.[22]
- ScoreCraft's original example compositions and their generated PNG/PDF pages are dedicated to CC0 1.0. Their source MusicXML files carry the same dedication.[23]

## Scope of this document

This notice index and the local validators do not certify legal compliance. They make the shipped bytes, selected license options, notices and source assets inspectable. Publication remains blocked until the actual release page contains the source assets named above and the strict public validator passes for every target.

## Sources

[2] https://raw.githubusercontent.com/Audiveris/audiveris/5.11.0/LICENSE
[3] https://www.gnu.org/licenses/agpl-3.0.txt
[4] https://raw.githubusercontent.com/tesseract-ocr/tessdata/ced78752cc61322fb554c280d13360b35b8684e4/LICENSE
[6] https://raw.githubusercontent.com/electron/electron/v45.6.1/LICENSE
[7] https://api.github.com/repos/Audiveris/audiveris/git/ref/tags/5.11.0
[10] https://repo1.maven.org/maven2/com/itextpdf/itextpdf/5.5.13.2/itextpdf-5.5.13.2.pom
[12] https://download.java.net/media/jai/builds/release/1_1_3/DISTRIBUTIONREADME-jai.txt
[13] https://learn.microsoft.com/en-us/java/openjdk/faq
[14] https://raw.githubusercontent.com/adoptium/jdk25u/cda0a1776184913ea2359ccb7c074004cc72190e/LICENSE
[15] https://raw.githubusercontent.com/microsoft/openjdk-jdk25u/7a05ec815bae26c959a47577a4490630822712a1/LICENSE
[16] https://repo1.maven.org/maven2/ch/qos/logback/logback-parent/1.4.14/logback-parent-1.4.14.pom
[17] https://repo1.maven.org/maven2/org/jfree/jfreechart/1.5.6/jfreechart-1.5.6.pom
[18] https://repo1.maven.org/maven2/org/jgrapht/jgrapht-core/1.5.2/jgrapht-core-1.5.2.pom
[19] https://repo1.maven.org/maven2/org/audiveris/proxymusic/4.0.3/proxymusic-4.0.3.pom
[20] https://repo1.maven.org/maven2/org/jdesktop/bsaf/bsaf/1.9.2/bsaf-1.9.2.pom
[21] https://oss.oracle.com/licenses/CDDL+GPL-1.1
[22] https://creativecommons.org/licenses/by/3.0/legalcode.txt
[23] https://creativecommons.org/publicdomain/zero/1.0/legalcode.txt
