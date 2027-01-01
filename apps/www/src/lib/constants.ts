/**
 * Site-wide constants for the Yoink site.
 *
 * `SITE_URL` is the single in-code source for the deployed origin, and it must
 * stay in sync with the `site` field in `astro.config.mjs` (Astro reads that
 * field into `Astro.site`, which feeds the canonical and OG tags).
 */
export const SITE_URL = "https://yoink.karume.one";

export const SITE_NAME = "Yoink";

/** The Android application ID, used by the web manifest. */
export const ANDROID_PACKAGE_NAME = "com.karumelab.yoink";

export const TAGLINE = "Videos. Photos. Audio. Yours to keep.";

/**
 * Where the Android build is published. GitHub Releases is the one place that
 * always exists for this project. Change this line only, and both the hero
 * button and the Get the app section follow.
 */
export const DOWNLOAD_URL =
  "https://github.com/karume-labs/yoink/releases/latest";

/** The newest Android build. Keep in step with apps/mobile/app.json. */
export const APP_VERSION = "1.0.2";

/**
 * Where `scripts/publish-update.mjs` writes the update file the app reads at
 * startup. Files are named by CPU type, plus one universal fallback.
 */
export const UPDATES_BASE_URL = "https://yoink.karume.one/updates";

export const APK_FILES = {
  arm64: { file: "app-arm64-v8a-release.apk", label: "64-bit ARM" },
  arm32: { file: "app-armeabi-v7a-release.apk", label: "32-bit ARM" },
  x86_64: { file: "app-x86_64-release.apk", label: "x86_64" },
  universal: { file: "app-universal-release.apk", label: "Universal" },
} as const;

export const REPO_URL = "https://github.com/karume-labs/yoink";

/** The studio behind the app. */
export const KARUME_LABS_URL = "https://karume.one";

/**
 * Primary navigation. Guides and the legal pages are top-level so they are
 * reachable from every route and discoverable by crawlers.
 */
export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/releases", label: "Releases" },
  { href: "/blog", label: "Guides" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/copyright", label: "Copyright" },
] as const;
