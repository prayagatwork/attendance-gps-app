# Android Pilot Release

- Local APK: `Fieldmark-Employee-1.0.4.apk`
- Package: `com.fieldmark.employee`
- Version: `1.0.4` (`versionCode` 5)
- SHA-256: `204cb4d5646545d73836a4c7239a71e7b29aae43f209ea684b83813717e51d01`
- API: `https://fieldmark-monitoring.vercel.app/api`
- EAS build: https://expo.dev/accounts/lawmanger/projects/fieldmark-employee/builds/889a83df-96c3-4acf-8976-aab8b5f2601d
- Direct artifact: https://expo.dev/artifacts/eas/XWOukvZVrMPeeSqNmdqi-pHIict3Mmkwnk_eA99Glos.apk
- Android 1.0.3 OTA hotfix: https://expo.dev/accounts/lawmanger/projects/fieldmark-employee/updates/97853bc5-5c9d-4da3-9484-d1f96bf4ae31

The EAS install page and direct artifact expire on 4 August 2026. The downloaded
APK in this directory remains usable after that date. Android may ask the user to
allow installation from the browser or file-sharing app used to open the APK.

This release was built from the current mobile source on 21 July 2026. It uses
the same Android package and signing key as version 1.0.3, so it can update the
existing installation in place.

Version 1.0.4 installs over version 1.0.3 without uninstalling it. It adds an
Android foreground location service that keeps trackability heartbeats running
while the screen is off or Fieldmark is in the background. The service does not
upload a location trail and stops on sign-out.

## Previous build

- `Fieldmark-Employee-1.0.3.apk`
- Version: `1.0.3` (`versionCode` 4)
- SHA-256: `ca5d94dfadab6ad041962ee4ab5e91fefb75a1ca9d6d473450ed2fcbd279b365`

## Earlier builds

- `Fieldmark-Employee-1.0.2.apk`
- Version: `1.0.2` (`versionCode` 3)
- SHA-256: `eec96db494b1a201826537f85f92fb807b765d52644f26db73c4e892fa03dbd8`
- `Fieldmark-Employee-1.0.1.apk`
- Version: `1.0.1` (`versionCode` 2)
- SHA-256: `4b4e92513b05970e36c34319515a5443ce53ee37fb9b06f930acc31f19d8f898`
