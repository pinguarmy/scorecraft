# ScoreCraft desktop guide

## Choose a package

**Do not install the v0.7.0 Mac DMGs.** The Apple Silicon (`mac-arm64`) and Intel (`mac-x64`) apps in those images both fail strict signature verification and lack Apple notarization. [Run the web app from source](../README.md#run-from-source) instead, or wait for a stable Mac release signed with a trusted Developer ID and notarized by Apple.

Windows and Ubuntu packages are on the [v0.7.0 release page](https://github.com/pinguarmy/scorecraft/releases/tag/v0.7.0). `scorecraft-source.zip` contains source code, not an installer.

- **Windows:** On a 64-bit Intel or AMD PC, run `ScoreCraft-0.7.0-win-x64-setup.exe`. For the portable version, extract all of `ScoreCraft-0.7.0-win-x64.zip` before opening `ScoreCraft.exe`. The bundled recognizer needs Windows 10 version 1903 or later, including Windows 11, for UTF-8 process support. To update a portable copy, quit the app and replace the entire program directory.
- **Ubuntu desktop:** On x86-64, open `ScoreCraft-0.7.0-linux-amd64.deb` with the system software installer and launch ScoreCraft from the applications menu. The package needs the desktop libraries, audio and display services supplied by the distribution. It isn't a headless server package or a build for every Linux distribution.

## Open and save a score

Open the built-in *First Light* example, import MusicXML or MXL, or scan a PDF, PNG or JPEG. Audiveris recognizes the notes; its English text model reads words printed on the page. Neither requires an upload. Compare the result with the original, especially where notes are crowded or print is faint.

Check that your changes are saved before quitting. ScoreCraft keeps the library and scans in your user account's application data directory, outside the program directory. Back up that data and export important corrections as MusicXML. There is no cloud copy.

The browser and desktop versions keep separate libraries. To move a score, export corrected MusicXML from the old library and import it in the new one. This transfers the notes and corrections, not the scan originals or practice history.

## Build a desktop candidate

Maintainers should build from a clean public checkout, never a working copy containing private scores. Run `npm ci`, then stage and package the target on its native platform:

```sh
# macOS arm64; for Intel, pass -- x64 to both commands instead
npm run desktop:stage:mac -- arm64
npm run desktop:package:mac -- arm64

# Windows x64: needs Git, Visual Studio C++ Build Tools and the Windows SDK
npm run desktop:stage:win
npm run desktop:package:win:installer

# Ubuntu x64
npm run desktop:stage:linux
npm run desktop:package:linux
```

Staging downloads pinned upstream files and checks their hashes. It also compiles ScoreCraft's Audiveris patches into one small JAR; on Mac and Linux it downloads a pinned JDK for that step, which is not shipped. Packaging builds the interface, desktop process and application source archive, then bundles them with the target's Java runtime, Audiveris, English text model, recordings and examples. Look in `desktop-release/` for the results. Keep release files, caches, local configuration, user scores and scans out of Git.

The default Mac build is for development; its filename ends in `-dev.dmg`. To build a stable candidate, configure a trusted Developer ID Application certificate (`CSC_NAME` for an installed identity or `CSC_LINK` for a certificate to import) and Apple notarization credentials, such as an `APPLE_KEYCHAIN_PROFILE`. Keep credentials out of the checkout. After staging the matching architecture, run:

```sh
SCORECRAFT_MAC_SIGNING=release npm run desktop:package:mac -- arm64
# For an Intel build, use x64 instead of arm64.
```

Release mode signs both the app and the final DMG, submits each to Apple for notarization and attaches Apple's ticket to each one. The app copied from the final DMG must pass verification before the package can be promoted to a stable release.

## Verify the package

Test the app from the final installer or archive, not the development server. Start with a fresh user data directory.

1. Open *First Light*, play it and change a practice setting. Quit and reopen the app. Confirm the same score and settings are in the library.
2. Import a real PDF and PNG offline. Check that the running recognizer comes from the app's `omr` directory and that both results contain pitched notes. The first scan must work without fetching a model.
3. Export MusicXML, MIDI and WAV. Open the files and check for actual notes or audio.
4. Open the license notices and matching source from inside the app. Test upgrades separately with a copy of a previous library.
5. For a stable Mac release, download each final DMG and verify the trusted Developer ID signatures and notarization tickets on both the disk image and its app. Check that Gatekeeper accepts the app and test a normal first launch on its target architecture with macOS security settings unchanged. A local launch or an unsigned CI smoke test does not meet this requirement.

Windows distributors should sign with their own code-signing identity; a signature does not guarantee that SmartScreen will show no warnings. Before offering any binary, follow the [redistribution and source checklist](DESKTOP_LICENSES.md) and preserve the [third-party notices](../THIRD_PARTY_NOTICES.md).
