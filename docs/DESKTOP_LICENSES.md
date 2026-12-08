# Desktop redistribution and source release guide

This guide applies to the ScoreCraft 0.7.0 desktop candidate. It separates checks that can run on a local build from the source downloads that must exist when the release becomes public.

## Release rule

Do not publish a desktop binary by itself. Publish the binary and all applicable corresponding-source assets on the same release page, with clear labels and no additional charge. Keep those assets available for as long as the corresponding binary is offered.

A local `--mode public` result checks notices and source directions in the staged payload. It does not verify code signing, notarization, publication of the source assets or legal compliance. Both v0.7.0 Mac apps fail strict signature verification and lack Apple notarization. Do not install those DMGs. The [desktop guide](DESKTOP.md#verify-the-package) lists the checks for a future stable release.

## What the binary contains

### ScoreCraft and Audiveris

ScoreCraft is AGPL-3.0-or-later. Its exact source ZIP is also installed at `resources/scorecraft/.data/source.zip`.

Audiveris 5.11.0 is AGPL-3.0-or-later.[2] The official release metadata pins these binaries:[1]

| Target | Upstream asset | SHA-256 |
| --- | --- | --- |
| macOS arm64 | `Audiveris-5.11.0-macosx-arm64.dmg` | `17491af8b6d40153b031dd1f0815e37213f0999ef23f10586af46706e59b2eb6` |
| macOS x64 | `Audiveris-5.11.0-macosx-x86_64.dmg` | `11794424c6f1698617836a77d2c5818c46405a3fe7388281c623c4e383fa33cb` |
| Windows x64 | `Audiveris-5.11.0-windows-x86_64.msi` | `ac221b0d39a90e32b7f43dbf9f5d5a45ff8b5424076af21b65278955688dac71` |
| Linux x64 | `Audiveris-5.11.0-ubuntu22.04-x86_64.deb` | `ae714594f40e54b1a4951fc3f914f08ae38fe5d07b7f2283b1a904fdb6e0a318` |

The 5.11.0 tag is commit `9e1e55cd2746037d059345881c53e6a6754bffbd`.[7] ScoreCraft preserves the original application JARs it uses and omits the unused `jai-core-1.1.3.jar`. One small additional AGPL JAR, `scorecraft-audiveris-compat.jar`, is loaded first on every platform. It holds Audiveris classes with ScoreCraft's patches from `desktop/patches/`: guards that keep a page going when one part, barline, staff or chord is missing, or when pages read side by side are not all ready, and that keep every movement when only some pages are read; PDF rendering at a multiple of the working resolution, averaged down; a `ScoreCraftService` class that keeps Audiveris loaded between recognitions and lets each one set its own PDF resolution; and on Windows a `WellKnowns` class that uses the app's data, configuration and cache directories without relying on Windows Explorer to return a Documents folder. The matching source archives include the original source, the patches and the build script; no original Audiveris JAR is rewritten.

Sun's JAI terms are not AGPL. They require the legacy core and codec JARs together and add binary-only redistribution conditions.[11][12] ScoreCraft omits the unused legacy JAI implementation rather than accepting those conditions or trying to redistribute JAI source. The BSD-licensed `jai-imageio-core` and `jai-imageio-jpeg2000` components are different works and remain.

### Java dependencies with source obligations

The OMR non-JVM source ZIP covers the following shipped components and the build/repackaging material:

| Component | License or selected option | Practical binary requirement |
| --- | --- | --- |
| Audiveris 5.11.0 and iText 5.5.13.2 | AGPL-3.0[2][10] | Preserve notices and provide matching Corresponding Source and build scripts. |
| BSAF 1.9.2 and JFreeChart 1.5.6 | LGPL-2.1[17][20] | Give prominent library/license notice and source or equivalent source access; permit replacement/relinking. |
| ProxyMusic 4.0.3 | LGPL-3.0[19] | Ship GPL-3.0 and LGPL-3.0 texts, source and the application material needed to recombine with a modified library. |
| Logback classic/core 1.4.14 | EPL-1.0 or LGPL-2.1[16] | The source asset includes the exact source; retain both license options in notices. |
| JGraphT core 1.5.2 | EPL-2.0 or LGPL-2.1[18] | Provide the source availability statement and exact source; retain both options. |
| Legacy JAXB and Activation modules | CDDL-1.1 or GPL-2.0 with Classpath Exception[21] | Provide the source and license/exception texts, and do not remove source notices. |

The libraries stay as separate, replaceable JARs. ScoreCraft's source archive contains the OMR launcher and ordered classpath, so recipients can rebuild or replace a library without reverse engineering a merged executable.

Other Java dependencies use Apache-2.0, MIT, BSD, ISC, CC Attribution or public-domain terms. Their binary obligations are notice preservation and, for Apache-2.0, applicable NOTICE files. The notice collector extracts the actual embedded texts and adds a curated text only when the JAR has no embedded notice. `java-inventory.json` ties each decision to the staged JAR's SHA-256.

### Java runtime

All targets ship OpenJDK 25.0.3+9 under GPL-2.0 with Classpath Exception. macOS and Linux use Eclipse Temurin at source commit `cda0a1776184913ea2359ccb7c074004cc72190e`.[14] Windows uses the complete Microsoft Build of OpenJDK at source commit `7a05ec815bae26c959a47577a4490630822712a1`; Microsoft's FAQ states that its binaries are licensed under GPLv2+CE.[13][15]

The full runtime remains intact except for the added `SCORECRAFT-SOURCE.txt` directions. In particular, keep the runtime's `legal` tree, third-party texts and relative symlinks. Keep Microsoft's runtime and CRT files together; do not assemble a new runtime from Temurin plus Microsoft DLLs. The two JVM source assets are separate because their source and build provenance differ.

### Electron and npm packages

Electron 45.6.1 is MIT-licensed.[6] electron-builder retains `LICENSE.electron.txt` and `LICENSES.chromium.html` in the packaged app. The notices validator checks those actual files after packaging and before signing.

The main process is bundled by esbuild. Its npm notice inventory comes from the metafile's real `node_modules` inputs, not from the development dependency tree. Browser code is built separately by Vite; `public/licenses/score-rendering.txt` is its authoritative inventory for OpenSheetMusicDisplay, VexFlow, Gonville outlines and browser-side transitive packages. The MIT, BSD, ISC, Apache-2.0, zlib and Blue Oak licenses used by these packages require notices, not a general npm source mirror.

### OCR model, samples and audio

The English model comes from tessdata commit `ced78752cc61322fb554c280d13360b35b8684e4`; its SHA-256 is `daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047`. Tessdata is Apache-2.0, so the binary needs the license and attribution, not a trained-model source offer.[4]

The Salamander piano and Tone.js instrument recordings use CC BY 3.0. Retain the author/project attribution, license and source information and identify any modifications.[22] ScoreCraft's original MusicXML examples and generated sample pages are CC0 1.0.[23] The generated `media` notice directory includes these texts and provenance files.

## Build the source assets

Run these commands from a clean release checkout with dependencies installed:

```sh
npm ci
npm run package:source
mkdir -p desktop-release
cp .data/source.zip desktop-release/scorecraft-source.zip

node scripts/desktop/notices-sources.mjs \
  --output desktop-release/ScoreCraft-0.7.0-omr-nonjvm-sources.zip \
  --scorecraft-source .data/source.zip

node scripts/desktop/java-distribution-source.mjs desktop-release
```

The first source ZIP contains ScoreCraft. The second contains the exact Audiveris archive, selected copyleft Java sources, POMs, licenses and the JAI-omission recipe. The JVM command creates:

```text
ScoreCraft-Temurin-25.0.3+9-corresponding-source.tar.gz
ScoreCraft-Microsoft-OpenJDK-25.0.3+9-corresponding-source.tar.gz
```

These commands download explicit upstream archives. They do not collect whole Maven, npm, Electron or JDK caches. Every generated source archive includes a manifest with URLs, byte counts and SHA-256 hashes. Treat a failed download or hash check as a stopped release, not as permission to substitute a newer version.

## Build and validate desktop candidates

The normal packaging path generates strict public-candidate notices automatically. The underlying commands are:

```sh
node scripts/desktop/notices.mjs \
  --output <scratch>/licenses \
  --omr .desktop-stage/<target>/omr \
  --platform <darwin|win32|linux> \
  --arch <arm64|x64> \
  --mode public \
  --npm-metafile <scratch>/npm-metafile.json

node scripts/desktop/notices.mjs \
  --verify-electron <unpacked-app-root-or-.app> \
  --platform <darwin|win32|linux>
```

Public mode requires, among other things:

- the Audiveris 5.11.0 stage identity and recorded JAI omission;
- no `jai-core`, `jai_core`, `jai_codec` or `mlibwrapper_jai` payload;
- the JVM `legal/java.base/LICENSE` file;
- the tessdata license and source record;
- an embedded or curated notice decision for every staged JAR;
- the exact esbuild npm inventory and a license file for every listed package;
- the browser-rendering, recording and sample notices;
- ScoreCraft's source-directions manifest.

`--mode internal` writes `RELEASE-COMPLIANCE-PENDING.txt` and reports unresolved items without turning an incomplete staging experiment into a public candidate. It is not a publication mode.

## Release page text

Put this text directly beside the binary download links, changing the version only when all file names and source provenance change together:

> **Source code and build materials**
>
> The corresponding source for every desktop binary in this release is available here at no additional charge. These downloads are part of the binary release, not optional developer extras.
>
> - `scorecraft-source.zip`: ScoreCraft application source and build scripts.
> - `ScoreCraft-0.7.0-omr-nonjvm-sources.zip`: Audiveris 5.11.0, copyleft Java dependency sources and the OMR repackaging recipe.
> - `ScoreCraft-Temurin-25.0.3+9-corresponding-source.tar.gz`: macOS/Linux JVM source and build material.
> - `ScoreCraft-Microsoft-OpenJDK-25.0.3+9-corresponding-source.tar.gz`: Windows JVM source and build material.
>
> Installed license texts and machine-readable provenance are in the app's `resources/licenses` directory. Third-party works retain their own licenses; see `THIRD_PARTY_NOTICES.md`.

## Publication checklist

The release owner must complete these steps after uploading and before announcing the release:

1. Download every binary and all four source assets from the public release URL, without using local files or credentials.
2. Compare their SHA-256 hashes with the local release artifacts.
3. Open each source archive and verify its manifest and build instructions are readable.
4. Confirm the release page names the source assets next to every target binary.
5. Confirm all target package logs show strict public notice generation and Electron license verification.
6. Keep the assets available for as long as the corresponding binaries are distributed.

If any step fails, the public release is blocked on the missing or mismatched artifact. A successful application build alone is not a redistribution check.

## Sources

[1] https://api.github.com/repos/Audiveris/audiveris/releases/tags/5.11.0
[2] https://raw.githubusercontent.com/Audiveris/audiveris/5.11.0/LICENSE
[3] https://www.gnu.org/licenses/agpl-3.0.txt
[4] https://raw.githubusercontent.com/tesseract-ocr/tessdata/ced78752cc61322fb554c280d13360b35b8684e4/LICENSE
[6] https://raw.githubusercontent.com/electron/electron/v45.6.1/LICENSE
[7] https://api.github.com/repos/Audiveris/audiveris/git/ref/tags/5.11.0
[10] https://repo1.maven.org/maven2/com/itextpdf/itextpdf/5.5.13.2/itextpdf-5.5.13.2.pom
[11] https://download.java.net/media/jai/builds/release/1_1_3/LICENSE-jai.txt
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
