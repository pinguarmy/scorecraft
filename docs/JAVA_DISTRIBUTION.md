# Java runtime and corresponding source

ScoreCraft 0.7.0 includes OpenJDK 25.0.3+9 to run Audiveris locally. macOS (Apple silicon and Intel) and Linux x64 use Eclipse Temurin. Windows x64 uses the Microsoft Build of OpenJDK. The app does not download Java at startup. The packaged runtime retains its copyright, warranty and third-party notices in `omr/java/legal/`, including `java.base/LICENSE` and `java.base/ASSEMBLY_EXCEPTION`.[5][13][14]

## Source downloads

Download the archive that matches your platform from the [ScoreCraft v0.7.0 release](https://github.com/pinguarmy/scorecraft/releases/tag/v0.7.0), next to the installers. No vendor request or account is needed. Check the archive against the release's `SHA256SUMS` before extracting.

| Platform | Corresponding source archive |
| --- | --- |
| macOS or Linux | `ScoreCraft-Temurin-25.0.3+9-corresponding-source.tar.gz` |
| Windows | `ScoreCraft-Microsoft-OpenJDK-25.0.3+9-corresponding-source.tar.gz` |

### Eclipse Temurin on macOS and Linux

- Adoptium's full release source archive matches OpenJDK revision `cda0a1776184913ea2359ccb7c074004cc72190e` (`jdk-25.0.3+9_adopt`). It includes HotSpot, Java modules, interfaces, bundled library sources such as FreeType and zlib, build scripts and `doc/building.md`. It is not the class-library-only `src.zip`.[5][6]
- The exact Temurin build and packaging scripts are from `a612825ee82a20ac872d60958c349854c1f29a8e`, including the trust-store source and generation scripts. The Adoptium Jenkins pipeline snapshot is from release branch `v2026.04.01` at `564ca22ec41f71df2cb6dd6774383fec6212abca`.[7][8]
- The three original JRE metadata files and software bills of materials record the binary hash, source and build commits, and exact configure and make invocations. `PROVENANCE.json` records the packaged JREs and the URLs and SHA-256 hashes of all source inputs.[5][7]
- The archive also includes GNU GCC 14.2.0 sources for the `libgcc` and `libstdc++` runtime code identified in Linux's JRE legal notices and build metadata. Linux's JRE preserves the GCC license and Runtime Library Exception in `legal/java.base/gcc.md`. The toolchain recipes are in OpenJDK's `make/devkit` and Adoptium's `pipelines/build/devkit` directories.[5][8][9] The GCC Runtime Library Exception applies to eligible combinations of its runtime library with independently licensed code.[10]

Start with the nested OpenJDK archive's `doc/building.md` and the Temurin build archive's `README.md`. Pick the metadata for your platform to identify the boot JDK, toolchain and build arguments. Replace the paths from Adoptium's build machines with your local paths. Adoptium also documents Linux x64 toolchain setup and binary comparison.[7][11]

### Microsoft Build of OpenJDK on Windows

The JDK is the complete official Microsoft Windows x64 ZIP, with all vendor files unchanged. ScoreCraft adds its own source notice alongside them. Microsoft's official FAQ answers “How are these binaries licensed?” with “General Public License 2.0 with Classpath Exception (GPLv2+CE).” The Microsoft C/C++ runtime DLLs remain with that original JDK distribution. ScoreCraft does not extract them for use in another JVM.[13][14] Microsoft's separate Visual Studio redistributable terms apply to separately acquired or redistributed Visual C++ runtime files.[12]

The archive contains the full Microsoft release source at `7a05ec815bae26c959a47577a4490630822712a1`. The shipped JDK's `release` file identifies that revision as `SOURCE=".:git:7a05ec815bae"` and identifies Microsoft build `13877124`. `PROVENANCE.json` records the official binary and source URLs, hashes and the FAQ license statement. The exact source tree includes the Microsoft patch index, OpenJDK compilation and installation recipes (`configure`, `Makefile`, `make/`), and the Windows build instructions in `doc/building.md`.[13][14][15]

The shipped JVM identifies Visual Studio 2022 version 17.14. Start with a JDK 24 boot compiler, the compatible Windows SDK, and the Windows instructions in `doc/building.md`. Configure a release build, then run `make images`; the `jdk` image is the runtime folder ScoreCraft stages. Microsoft describes its builds as following the Adoptium build scripts, but the Windows ZIP does not identify a separate build-wrapper revision or the exact CI flags. These instructions are not a claim that a local build reproduces Microsoft's signed files byte for byte.[15][16]

## Release checklist

1. Assemble both source archives at packaging time with `node scripts/desktop/java-distribution-source.mjs <release-asset-dir>`. The command verifies inputs against pinned SHA-256 hashes. It matches each Temurin JRE's upstream metadata to the packaged artifact and source revision, and checks that the exact Microsoft source archive contains the license and build recipes. `SCORECRAFT_OMR_CACHE` optionally supplies previously downloaded inputs. Use a fresh output directory so the script does not overwrite existing assets.
2. Publish both archives and their checksums on the same public release page as the corresponding binaries. Verify the public downloads and keep the exact source available for as long as the binaries are offered. If you offer the binaries elsewhere, provide equivalent source access from that download location as well. This follows GPLv2 §3(a) and its final paragraph on equivalent access. Do not substitute a vendor email or a generic OpenJDK source ZIP.[1]
3. Preserve the vendor licenses, copyright and warranty notices. Java is a separate executable that ScoreCraft launches for OCR.[1]

The Audiveris installers used as packaging inputs include Azul Zulu 25.34+17 CRaC. Azul's matching license page offers source on request.[2] The Azul metadata API, package listings and public CRaC tags did not identify a verified complete source archive for this build.[3][4] ScoreCraft stages the Audiveris application payload separately and does not ship that Azul runtime.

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
[13] https://learn.microsoft.com/en-us/java/openjdk/faq — Microsoft OpenJDK FAQ: binary license
[14] https://learn.microsoft.com/en-us/java/openjdk/older-releases — Microsoft OpenJDK 25.0.3 binary and source links
[15] https://github.com/microsoft/openjdk-jdk25u/tree/release/jdk-25.0.3_9 — Microsoft OpenJDK release source and build recipes
[16] https://learn.microsoft.com/en-us/java/openjdk/overview — Microsoft OpenJDK build and distribution overview
