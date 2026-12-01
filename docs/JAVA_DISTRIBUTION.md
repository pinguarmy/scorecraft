# Java runtime and corresponding source

ScoreCraft 0.7.0 packages Eclipse Temurin 25.0.3+9 (OpenJDK) on macOS Apple silicon, macOS Intel, Windows x64 and Linux x64. Java runs Audiveris locally. The installer includes the runtime, so the app does not download Java at startup. The runtime keeps the vendor's copyright, warranty and third-party license notices in `omr/java/legal/`, including `java.base/LICENSE` and `java.base/ASSEMBLY_EXCEPTION`.[5][6]

## Download or rebuild

Download **`ScoreCraft-Temurin-25.0.3+9-corresponding-source.tar.gz`** from the [ScoreCraft v0.7.0 release](https://github.com/pinguarmy/scorecraft/releases/tag/v0.7.0), next to the installers. The source download is separate, free, and does not require a vendor account or request. Check it against the release's `SHA256SUMS` before extracting.

The archive contains:

- Adoptium's full `OpenJDK25U-jdk-sources_25.0.3_9.tar.gz` release asset, tied to OpenJDK revision `cda0a1776184913ea2359ccb7c074004cc72190e` (`jdk-25.0.3+9_adopt`). It includes HotSpot, the Java modules, bundled library sources such as FreeType and zlib, interfaces, build scripts and `doc/building.md`. It is not the class-library-only `src.zip`.[5][6]
- Temurin's build and packaging scripts at `a612825ee82a20ac872d60958c349854c1f29a8e`, including the trust-store source and generation scripts; and the Adoptium Jenkins pipeline snapshot for the recorded `v2026.04.01` release branch at `564ca22ec41f71df2cb6dd6774383fec6212abca`.[7][8]
- The four original JRE metadata files and software bills of materials. The metadata names the source and build-script commits, the JRE hash, and the exact configure and make invocations. `PROVENANCE.json` gives the download URLs and SHA-256 hashes of all input files.[5][7]
- GNU GCC 14.2.0 source for the Linux `libgcc` and `libstdc++` runtime code. Adoptium's Linux build metadata identifies the toolchain and static linking; the runtime keeps the GCC license and exception in `legal/java.base/gcc.md`. The toolchain recipes are in the OpenJDK `make/devkit` and Adoptium `pipelines/build/devkit` directories.[5][8][9] The GCC Runtime Library Exception covers eligible combinations of its runtime library with independently licensed code.[10]

Start with the nested OpenJDK archive's `doc/building.md` and the Temurin build archive's `README.md`. Pick the metadata for your platform to identify the boot JDK, toolchain and build arguments. Paths in the metadata refer to Adoptium's machines; replace them with your local paths. Adoptium also publishes Linux x64 verification instructions covering the toolchain and binary comparison.[7][11]

## Release checklist

1. Assemble the asset at packaging time with `node scripts/desktop/java-distribution-source.mjs <release-asset-dir>`. The command checks each input against a pinned SHA-256 hash and matches each platform's upstream metadata to the packaged runtime and source revisions. `SCORECRAFT_OMR_CACHE` optionally supplies previously downloaded inputs; the same checks apply. Use a fresh output directory or move the prior asset aside before assembling a new one.
2. Publish the source archive and its checksum on the same public release page as all corresponding binary downloads. Verify the public downloads and keep the matching source accessible for as long as the binaries are offered. A distributor using a different download page should provide equivalent source access there as well. This follows GPLv2 §3(a) and its final paragraph on equivalent access. It does not use a written offer or pass through someone else's offer.[1]
3. Keep the original Java licenses, exceptions, copyright and warranty notices. Java is a separate executable and the app launches it for OCR. For the Windows bundle, preserve the original unmodified Microsoft runtime DLLs and verify separate Visual C++ redistribution rights. The OpenJDK license does not grant those rights.[1][12]

The Audiveris installers used as packaging inputs contain a different runtime: Azul Zulu 25.34+17 CRaC. The matching Azul license page offers source on request. Neither Azul's public API and package listings nor the public CRaC tags provide a verified complete source for that build. Stock OpenJDK source is not a substitute. ScoreCraft stages only the Audiveris application payload and replaces the Azul runtime with the separately pinned Temurin runtime.[2][3][4][5]
## Sources

[1] https://www.gnu.org/licenses/old-licenses/gpl-2.0.en.html — GNU GPL v2
[2] https://docs.azul.com/core/tpls/april-2026/zulu25_jdk_tpl.html — Azul Zulu 25.34 licensing information
[3] https://api.azul.com/metadata/v1/docs/openapi.json — Azul Zulu metadata API contract
[4] https://github.com/openjdk/crac/tags — OpenJDK CRaC tags
[5] https://api.github.com/repos/adoptium/temurin25-binaries/releases/tags/jdk-25.0.3%2B9 — Official Eclipse Temurin release assets and digests
[6] https://github.com/adoptium/jdk25u/tree/cda0a1776184913ea2359ccb7c074004cc72190e — Adoptium OpenJDK source at the recorded commit
[7] https://github.com/adoptium/temurin-build/tree/a612825ee82a20ac872d60958c349854c1f29a8e — Temurin build and packaging scripts at the recorded commit
[8] https://github.com/adoptium/ci-jenkins-pipelines/tree/564ca22ec41f71df2cb6dd6774383fec6212abca — Adoptium release and toolchain pipeline scripts
[9] https://gcc.gnu.org/gcc-14 — GNU GCC 14 release information
[10] https://www.gnu.org/licenses/gcc-exception-3.1.en.html — GCC Runtime Library Exception 3.1
[11] https://adoptium.net/en-GB/docs/reproducible-verification-builds/reproduce-linux-x64 — Temurin reproducible builds on Linux x64
[12] https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution — Microsoft Visual Studio 2022 distributable files
