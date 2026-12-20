# Ransom Arcade — Amazon Fire tablets

This is a separate games-only offline edition of RansomMcCauley.com using the supplied square RM logo without alteration. It contains Star Putt, 3D Dominoes (Classic and Mexican Train), and Christmas Game, extracted from the current website at build time. No browser, Drip Cat, contact form, accounts, ads, purchases, network permission or online rooms. Saved game progress is local to each device/profile, not synced to the website. Online multiplayer/Secret Santa remain on the website, not in this edition. Three.js is pinned and bundled locally.

## Build

With JDK 17, Gradle 8.9, Android SDK 35 and Node installed: run `npm install` then `gradle assembleDebug assembleRelease` here. The Fire tablet APK GitHub Actions workflow builds both variants and supplies a signed non-debug test APK for Amazon Live App Testing. The CI key is temporary and intended only for Amazon re-signing, not direct-install updates. Set up a persistent owner-controlled signing key before direct distribution or permanent releases.

## Family-only delivery

Do not publish publicly unless the owner requests it. In Amazon Developer Console create the Android/Fire OS app and choose Live App Testing. Upload the signed Amazon test APK, fill out the required listing, select the adult Amazon account registered to the tablet as a tester and submit. After accepting the invitation in that adult account, deliver the test build to the Fire tablet. In Amazon Kids, open the child's settings, Add/Share Content > Games & Apps, select Ransom Arcade and confirm. Repeat for each child. Device menus vary. Check the app appears and works in each child profile; sideloading alone is not proof of shareability.

## Device checks before sharing

On the actual tablet, verify cold launch, touch controls, rotating, Back to game picker, offline play, persistence after relaunch, Dominoes 3D or canvas fallback, and Amazon Kids time limits. If a device uses an older WebView, dialog and graphics support may differ; test that device first.
