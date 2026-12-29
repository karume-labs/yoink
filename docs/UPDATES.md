# Android builds and the update life cycle

Yoink ships as APK files, not from a store. This page says which files exist,
how they are published, and how the app finds and installs a new one.

## The four files

A release build writes four APKs (the Gradle ABI split in
`apps/mobile/plugins/withAbiSplits.ts`):

| File | Runs on | Note |
|------|---------|------|
| `app-arm64-v8a-release.apk` | almost every phone from the last eight years | smallest file, the default |
| `app-armeabi-v7a-release.apk` | older and low-cost 32-bit phones | |
| `app-x86_64-release.apk` | phone emulators and Intel or AMD tablets | |
| `app-universal-release.apk` | all of the above | fallback, biggest file |

All four carry the same `versionCode`, so an update from any file installs over
any other file.

Android version is not a build split: one APK covers Android 7.0 and newer
(`minSdkVersion 24`).

## Where the files go

1. `bun run build:apk` in the repo root (prebuild + `assembleRelease`).
2. `bun run publish:android`. This copies the four APKs to
   `apps/www/public/updates/` and writes `apps/www/public/updates/android.json`
   with the version, the version code, the size and the SHA-256 of each file.
   The download URLs in it point at the GitHub Release for that version, not at
   the site.
3. Upload the four APKs to that release. The script prints the ready
   `gh release create` command for the version in `apps/mobile/app.json`. Use
   `UPDATE_VERSION` and `UPDATE_VERSION_CODE` when the APKs were built before a
   version bump, so the files match the build.
4. Commit and push `android.json`. The deploy of `apps/www` carries it, because
   it is in its `public/` folder.

The APK files are not kept in git (`.gitignore`), so the site never serves them.
A deploy holds only the files in git: the release is the only home for the
builds; `android.json` is served by the site.

## Releases from GitHub Actions

`.github/workflows/release.yml` runs the same steps in the cloud:

1. Bump `expo.version` and `expo.android.versionCode` in `apps/mobile/app.json`,
   write the release notes in `apps/www/src/data/releases.ts`, and push to
   `main`.
2. Push a tag that matches the app version, for example `v1.0.0`:

   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```

   The workflow refuses to publish a tag that does not match `app.json`, then
   builds the four APKs, runs `publish:android`, creates or updates the GitHub
   Release with all four files, commits the new `android.json` to `main`, and
   deploys `apps/www` to Vercel when the Vercel secrets are set. The release notes are
   read from `apps/www/src/data/releases.ts`, so the app manifest, site release
   page and GitHub release stay in step.

The workflow can also be started by hand from the Actions tab
(`workflow_dispatch`) with `notes` separated by `|` and an optional
`minimum_version_code`; in that case bump the version in `app.json` first so
the manifest and the release agree.

The deploy step uses the repository secrets `VERCEL_TOKEN`,
`VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`, and skips the deploy when they are not
set. Release notes can also live in the repository variable `UPDATE_NOTES` when
a manual run does not provide them. Local and CI release builds both use the
standard Expo debug signing key, so an update installs over an earlier Yoink
build; if a real distribution key is added later, every release must be signed
with it.

`.github/workflows/ci.yml` runs lint, typecheck, site tests and the site build
on every push to `main` and every pull request.

## How the app updates itself

`apps/mobile/src/features/updates/` holds the whole run:

- **Check.** `service.checkForUpdates()` reads
  `https://yoink.karume.one/updates/android.json` (or
  `EXPO_PUBLIC_UPDATE_MANIFEST_URL`). The app checks at launch, and at most once
  every 6 hours in the foreground or background. About > Check for updates runs
  it on demand and always shows an answer.
- **Compare.** The published `versionCode` is compared with the code in the
  running app. `minimumVersionCode` in the file marks a build that must be
  installed before the app is used again: the dialog then has no "Later". A
  build that is more than 3 version codes behind gets a full-screen block that
  stays until the new APK is installed. The block is saved, so an offline
  restart does not unlock the app.
- **Offer.** The dialog shows the version, the notes and the download size
  before any data is spent. "Later" hides it for 24 hours. "Skip this version"
  hides it until the next version code.
- **Pick the file.** `apkForDevice()` reads the phone's CPU types
  (`expo-device`) and takes the matching APK from the manifest; the universal
  file is the fallback.
- **Download.** Into the app cache, with a progress bar, speed and Cancel. A
  partial download keeps its resume data for the next try.
- **Install.** The app opens the Android installer on the file
  (`expo-intent-launcher` with a `content://` address). The first time, Android
  needs "install unknown apps" for Yoink; the dialog explains how to allow it.
- **Finish.** The installer replaces the app and Android starts the new build.

The permission `REQUEST_INSTALL_PACKAGES` is in `apps/mobile/app.json`, so a
prebuild keeps it.

## Checking an update without publishing

Serve a folder on the computer and point the dev build at it:

```sh
cd apps/www/public/updates && python3 -m http.server 8000
adb reverse tcp:8000 tcp:8000
EXPO_PUBLIC_UPDATE_MANIFEST_URL=http://127.0.0.1:8000/android.json bun run dev
```

Raise `versionCode` in `apps/mobile/app.json`, run `bun run build:apk` and
`bun run publish:android`, then open the app. The dialog must appear, the
download must finish, and the Android installer must open.
