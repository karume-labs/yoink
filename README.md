# Yoink

<sub><img src="apps/www/public/karume-labs.png" width="20" height="17" alt="" align="center" /> Made by <a href="https://karume.one">Karume Labs</a></sub>

Yoink is a personal media downloader built with Expo and React Native. It saves
videos, photos, and audio from YouTube, Instagram, TikTok, Facebook, X (Twitter),
Reddit, Pinterest, Threads, Vimeo, Twitch clips and VODs, SoundCloud, and direct
media links straight to your device's gallery.
There is no account, no server holding your history, and no ads.

This repository is a Bun workspace with two apps.

```
apps/
  mobile/   the Expo / React Native app (Android)
  www/      the Astro site: landing page, guides, releases, legal pages
docs/       legal markdown (rendered by apps/www) and update notes
scripts/    release manifest publisher
```

## Requirements

- Bun 1.4 or newer
- Android SDK and a device or emulator for the app
- Node is not required directly; bun runs every script

## Install once

```bash
bun install
```

`bunfig.toml` pins bun's hoisted linker. Metro resolves modules from a flat
tree, so an isolated install breaks `expo start`.

## The app

```bash
bun run dev        # Metro + dev client, from apps/mobile
bun run android    # prebuild and run on a device
bun run build:apk  # release APKs (one per CPU type plus universal)
```

The app lives in `apps/mobile`. Its `android/` and `ios/` folders are generated
by `expo prebuild` and are not committed.

### Features

- **Supported sources**: YouTube, Instagram, TikTok, Facebook, X (Twitter), Reddit, Pinterest, Threads, Vimeo, Twitch clips and VODs, SoundCloud, and direct media links.
- **Every Media Type**: Videos, Instagram/TikTok carousels, photo posts, images, audio-only, and photo carousels with or without their audio track.
- **Download Preferences Sheet**: Choose format, video quality, audio format, carousel items, and audio inclusion per link.
- **Settings & Defaults**: Skip the preferences sheet and save your favourite defaults, notification preferences, resolver endpoint/API key, and Instagram session cookie.
- **Retries & Failed Downloads**: Automatic retries with backoff, plus a persistent failed queue with manual retry, retry-all, and clear-failed actions.
- **Local Extraction First**: Supported links are extracted on-device. A configurable Cobalt-compatible resolver can be used for sites or formats that need server-side extraction.
- **Queue System**: Downloads are processed sequentially in the background, including after app restarts.
- **Download History**: Local SQLite history for videos, photos, and audio, with search, sharing, and deletion.
- **Gallery Album**: Save downloads to a Yoink album in your gallery.
- **In-app Updates**: About checks for a newer release, downloads the APK with resume support, and opens the Android installer. Launch prompts can be skipped, snoozed for a day, or forced for builds too far behind.
- **Credits**: About includes app credits, Karume Labs attributions, and a quiet "credits at rest" card on empty Queue/History screens that can be turned off in About > Karume Labs.

### Tech Stack

- **Framework**: [Expo](https://expo.dev/) (React Native)
- **Package Manager**: [Bun](https://bun.sh/)
- **UI & Styling**: [TailwindCSS](https://tailwindcss.com/) via Uniwind, and [React Native Reusables](https://rnr-docs.vercel.app/) (RNR) components.
- **Database**: [Drizzle ORM](https://orm.drizzle.team/) with `expo-sqlite`
- **State Management**: [Zustand](https://github.com/pmndrs/zustand) with `react-native-mmkv` for persistent storage

## The site

```bash
bun run www        # astro dev on http://localhost:4321
bun run www:build  # static build into apps/www/dist
```

Pages: the landing page, `/blog` guides from `apps/www/src/content/blog`,
`/releases`, and `/privacy`, `/terms`, `/copyright` rendered from the markdown
in `docs/`.

## Checks

```bash
bun run typecheck  # tsc for the app, astro check for the site
bun run lint       # biome
bun run test       # site unit tests
```

GitHub Actions runs the same checks on every push and pull request
(`.github/workflows/ci.yml`). Tagging a release (`v1.0.0`) or running the
Release Android workflow manually builds the four APKs, publishes the update
manifest, creates the GitHub Release, commits the manifest to `main` and deploys
the site to Vercel when the Vercel secrets are set.

## Usage

1. **Extract**: Copy a link from YouTube, Instagram, TikTok, Facebook, X, Reddit, Pinterest, Threads, Vimeo, a Twitch clip or VOD, SoundCloud, or a direct media link.
2. **Download**: Open Yoink, paste the link into the input field, and hit submit. Choose your format in the preferences sheet, or share links directly to Yoink.
3. **Preferences**: Leave "Ask before downloading" on to pick format/quality/items for each link, or turn it off in Settings to use your defaults immediately.
4. **Instagram Stories**: Add your Instagram `sessionid` cookie in **Settings > Instagram session**. Add a resolver URL/API key under **Settings > Media resolver** for sites that require server-side extraction or higher video qualities.

## Publishing an Android Update

Bump `expo.android.versionCode` (and `version` as needed) in
`apps/mobile/app.json`, then build and package the release:

```bash
bun run build:apk
UPDATE_NOTES="First note|Second note" bun run publish:android
```

This writes `apps/www/public/updates/android.json` and copies the four APKs
(`app-arm64-v8a-release.apk`, `app-armeabi-v7a-release.apk`,
`app-x86_64-release.apk` and `app-universal-release.apk`), then prints the
`gh release create` command. The app reads the manifest from
`EXPO_PUBLIC_UPDATE_MANIFEST_URL` or `https://yoink.karume.one/updates/android.json`.
The update check requires a fresh native build after adding the
`REQUEST_INSTALL_PACKAGES` permission. Credits can be updated remotely via
`EXPO_PUBLIC_CREDITS_URL` or the bundled
`apps/mobile/src/data/attributions.json`. See [docs/UPDATES.md](docs/UPDATES.md)
for the full release flow and what the release workflow needs.

## License

Copyright (c) 2026 karume-labs.

This project is licensed under the Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License (CC BY-NC-SA 4.0). See the [LICENSE](LICENSE) file for the full terms, including the restriction on AI training.

## Legal Disclaimer

**Yoink** is designed solely for saving publicly available content to your own
device. It is not intended to support or promote piracy or copyright
infringement. As the creator of this app, I hereby declare that I am not
responsible for, and in no way associated with, any external links or the
content they direct to.

It is essential to understand that all the content accessed through this app is
found freely accessible on the internet and the app does not host any
copyrighted content. I do not exercise control over the nature, content, or
availability of the websites linked within the app.

If you have any concerns or objections regarding the content provided by this
app, please contact the respective website owners, webmasters, or hosting
providers. Thank you.
