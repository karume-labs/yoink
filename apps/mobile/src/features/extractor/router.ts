import { extractFacebook } from "@/features/extractor/facebook";
import { extractGeneric } from "@/features/extractor/generic";
import { extractInstagramPublic } from "@/features/extractor/instagram";
import { extractPinterest } from "@/features/extractor/pinterest";
import { extractReddit } from "@/features/extractor/reddit";
import { extractWithResolver } from "@/features/extractor/resolver";
import { extractSoundCloud } from "@/features/extractor/soundcloud";
import { extractThreads } from "@/features/extractor/threads";
import { extractTikTok } from "@/features/extractor/tiktok";
import {
  extractTwitch,
  extractTwitchClipSlug,
  extractTwitchVodId,
} from "@/features/extractor/twitch";
import { extractTwitter } from "@/features/extractor/twitter";
import type {
  ExtractOptions,
  ExtractResult,
  MediaItem,
  Platform,
} from "@/features/extractor/types";
import {
  extensionFromUrl,
  firstUrlInText,
  kindFromUrl,
  mimeFromExtension,
} from "@/features/extractor/utils";
import { extractVimeo } from "@/features/extractor/vimeo";
import { extractYouTube, extractYouTubeId } from "@/features/extractor/youtube";
import {
  type DownloadPreferences,
  extractionPreferenceKey,
} from "@/features/preferences/types";

const SHORT_LINK_HOSTS = [
  "vm.tiktok.com",
  "vt.tiktok.com",
  "t.co",
  "on.soundcloud.com",
  "pin.it",
  "redd.it",
  "fb.watch",
  "fb.me",
  "instagr.am",
];

export function normalizeSourceUrl(input: string): string {
  const trimmed = input.trim();
  const extracted = firstUrlInText(trimmed);
  return extracted ?? trimmed;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function isShortLink(url: string): boolean {
  const host = getHostname(url);
  if (SHORT_LINK_HOSTS.includes(host)) return true;
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (host === "instagram.com" && pathname.startsWith("/share/")) return true;
    if (host.includes("tiktok.com") && pathname.startsWith("/t/")) return true;
    if (host.endsWith("facebook.com") && pathname.startsWith("/share/")) {
      return true;
    }
  } catch {
    // Not a URL; the host check above already handled the common case.
  }
  return false;
}

export async function resolveShortLink(url: string): Promise<string> {
  for (const method of ["HEAD", "GET"] as const) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(url, {
        method,
        redirect: "follow",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
        },
        signal: controller.signal,
      });
      await response.body?.cancel().catch(() => {});
      if (response.url && response.url !== url) return response.url;
    } catch {
      // Try the next method / fall back to the original URL.
    } finally {
      clearTimeout(timeout);
    }
  }
  return url;
}

export function detectPlatform(url: string): Platform | null {
  const lowercaseUrl = url.toLowerCase();
  const host = getHostname(url);

  if (
    host.includes("youtube.com") ||
    host === "youtu.be" ||
    lowercaseUrl.includes("youtube.com/") ||
    lowercaseUrl.includes("youtu.be/")
  ) {
    return "youtube";
  }

  if (
    host.includes("facebook.com") ||
    host === "fb.watch" ||
    host === "fb.me" ||
    lowercaseUrl.includes("facebook.com/") ||
    lowercaseUrl.includes("fb.watch/")
  ) {
    return "facebook";
  }

  if (
    host.includes("instagram.com") ||
    host === "instagr.am" ||
    lowercaseUrl.includes("instagram.com/")
  ) {
    if (
      lowercaseUrl.includes("/stories/") ||
      lowercaseUrl.includes("/story/")
    ) {
      return "instagram-story";
    }
    if (lowercaseUrl.includes("/reel/") || lowercaseUrl.includes("/reels/")) {
      return "instagram-reel";
    }
    if (lowercaseUrl.includes("/p/") || lowercaseUrl.includes("/tv/")) {
      return "instagram-post";
    }
    return "instagram";
  }

  if (host.includes("tiktok.com") || lowercaseUrl.includes("tiktok.com/")) {
    return "tiktok";
  }

  if (host === "x.com" || host.includes("twitter.com") || host === "t.co") {
    return "twitter";
  }

  if (host.includes("reddit.com") || host === "redd.it") {
    return "reddit";
  }

  if (host.includes("pinterest.") || host === "pin.it") {
    return "pinterest";
  }

  if (host.includes("threads.")) {
    return "threads";
  }

  if (host.includes("vimeo.com")) {
    return "vimeo";
  }

  if (host.includes("twitch.tv") || host === "clips.twitch.tv") {
    return "twitch";
  }

  if (host.includes("soundcloud.com")) {
    return "soundcloud";
  }

  if (kindFromUrl(url)) {
    return "direct";
  }

  if (/^https?:\/\//i.test(url)) {
    return "generic";
  }

  return null;
}

function extractDirect(url: string): ExtractResult {
  const kind = kindFromUrl(url) ?? "video";
  const extension = extensionFromUrl(url) ?? (kind === "image" ? "jpg" : "mp4");
  const filename = (() => {
    try {
      return decodeURIComponent(
        new URL(url).pathname.split("/").filter(Boolean).pop() ?? "",
      );
    } catch {
      return "";
    }
  })();

  const item: MediaItem = {
    id: `${kind}-0`,
    kind,
    url,
    extension,
    mimeType: mimeFromExtension(extension),
    thumbnailUrl: kind === "image" ? url : undefined,
    title: filename || undefined,
    hasAudio: kind === "video",
  };

  return {
    platform: "direct",
    sourceUrl: url,
    title: filename || "Media file",
    items: [item],
  };
}

function hasUsableAudio(result: ExtractResult): boolean {
  return result.items.some((item) => item.kind === "audio");
}

function isAudioConversionRequest(options: ExtractOptions): boolean {
  return (
    options.mediaType === "audio" &&
    !!options.audioFormat &&
    ["mp3", "opus"].includes(options.audioFormat)
  );
}

function hasRequestedAudioFormat(
  result: ExtractResult,
  options: ExtractOptions,
): boolean {
  if (!isAudioConversionRequest(options)) return true;
  const audioItems = result.items.filter((item) => item.kind === "audio");
  if (audioItems.length === 0) return false;
  return audioItems.every((item) => item.extension === options.audioFormat);
}

function isHigherQualityRequest(options: ExtractOptions): boolean {
  // Local YouTube extraction now pairs adaptive video up to 1080p with an
  // m4a track, so only the largest qualities benefit from a resolver.
  if (
    options.mediaType !== "audio" &&
    options.videoQuality &&
    ["1440p", "2160p"].includes(options.videoQuality)
  ) {
    return true;
  }
  if (isAudioConversionRequest(options)) return true;
  return false;
}

async function tryResolver(
  url: string,
  platform: Platform,
  options: ExtractOptions,
): Promise<{ result?: ExtractResult; error?: Error }> {
  try {
    const result = await extractWithResolver(url, platform, options);
    return { result };
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

async function tryLocal(
  fn: () => Promise<ExtractResult>,
): Promise<{ result?: ExtractResult; error?: Error }> {
  try {
    const result = await fn();
    if (!result.items.length) {
      return { error: new Error("No downloadable media was found.") };
    }
    return { result };
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

function pickError(primary?: Error, secondary?: Error): Error {
  for (const candidate of [primary, secondary]) {
    if (!candidate) continue;
    const message = candidate.message.toLowerCase();
    if (
      message.includes("resolver") ||
      message.includes("api key") ||
      message.includes("rate-limited") ||
      message.includes("settings")
    ) {
      return candidate;
    }
  }
  return (
    primary ?? secondary ?? new Error("Couldn't extract media from that link.")
  );
}

async function extractWithFallbacks(
  url: string,
  platform: Platform,
  options: ExtractOptions,
): Promise<ExtractResult> {
  if (platform === "tiktok") {
    const local = await tryLocal(() => extractTikTok(url));
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (!wantsAudio || hasAudio) return local.result;
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw pickError(resolver.error, local.error);
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    throw pickError(resolver.error, local.error);
  }

  if (
    platform === "instagram" ||
    platform === "instagram-post" ||
    platform === "instagram-reel" ||
    platform === "instagram-story"
  ) {
    const local = await tryLocal(() => extractInstagramPublic(url, platform));
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (!wantsAudio || hasAudio) return local.result;
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw new Error(
        "Audio-only extraction for this Instagram post needs the media resolver. Check the resolver URL in Settings.",
      );
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    throw pickError(resolver.error, local.error);
  }

  if (platform === "youtube") {
    const runLocal = () => tryLocal(() => extractYouTube(url, options));
    const audioConversion = isAudioConversionRequest(options);

    if (audioConversion) {
      // Local progressive/adaptive streams are m4a/webm only; MP3/Opus
      // conversion is a resolver feature.
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw (
        resolver.error ??
        new Error(
          "MP3/Opus audio conversion needs the media resolver. Check the resolver URL in Settings, or choose M4A/Best.",
        )
      );
    }

    if (isHigherQualityRequest(options)) {
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result) {
        if (options.mediaType === "audio" && !hasUsableAudio(resolver.result)) {
          // Keep looking.
        } else {
          return resolver.result;
        }
      }
      const local = await runLocal();
      if (local.result) return local.result;
      throw pickError(resolver.error, local.error);
    }
    const local = await runLocal();
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (!wantsAudio || hasAudio) return local.result;
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw pickError(resolver.error, local.error);
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    throw pickError(resolver.error, local.error);
  }

  if (platform === "twitter" || platform === "x") {
    const local = await tryLocal(() => extractTwitter(url));
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (!wantsAudio || hasAudio) return local.result;
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw new Error(
        "Audio-only extraction for this X post needs the media resolver. Check the resolver URL in Settings.",
      );
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    const generic = await tryLocal(() => extractGeneric(url, platform));
    if (generic.result) return generic.result;
    throw pickError(resolver.error, local.error ?? generic.error);
  }

  if (platform === "reddit") {
    const local = await tryLocal(() => extractReddit(url));
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (!wantsAudio || hasAudio) return local.result;
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw new Error(
        "Audio-only extraction for this Reddit post needs the media resolver. Check the resolver URL in Settings.",
      );
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    const generic = await tryLocal(() => extractGeneric(url, platform));
    if (generic.result) return generic.result;
    throw pickError(resolver.error, local.error ?? generic.error);
  }

  if (platform === "facebook" || platform === "pinterest") {
    const local = await tryLocal(() =>
      platform === "facebook" ? extractFacebook(url) : extractPinterest(url),
    );
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (!wantsAudio || hasAudio) return local.result;
      const resolver = await tryResolver(url, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw new Error(
        `Audio-only extraction for this ${platform === "facebook" ? "Facebook post" : "Pinterest pin"} needs the media resolver. Check the resolver URL in Settings.`,
      );
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    const generic = await tryLocal(() => extractGeneric(url, platform));
    if (generic.result) return generic.result;
    throw pickError(resolver.error, local.error ?? generic.error);
  }

  if (
    platform === "vimeo" ||
    platform === "soundcloud" ||
    platform === "threads"
  ) {
    const local = await tryLocal(() =>
      platform === "vimeo"
        ? extractVimeo(url, options)
        : platform === "soundcloud"
          ? extractSoundCloud(url, options)
          : extractThreads(url, options),
    );
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (wantsAudio && !hasAudio) {
        const resolver = await tryResolver(url, platform, options);
        if (resolver.result && hasUsableAudio(resolver.result)) {
          return resolver.result;
        }
        throw new Error(
          `Audio-only extraction for this ${platform === "threads" ? "Threads post" : platform === "vimeo" ? "Vimeo video" : "SoundCloud track"} needs the media resolver. Check the resolver URL in Settings.`,
        );
      }
      if (!hasRequestedAudioFormat(local.result, options)) {
        const resolver = await tryResolver(url, platform, options);
        if (resolver.result && hasUsableAudio(resolver.result)) {
          return resolver.result;
        }
        throw new Error(
          "MP3/Opus audio conversion needs the media resolver. Check the resolver URL in Settings, or choose M4A/Best.",
        );
      }
      return local.result;
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    const generic = await tryLocal(() => extractGeneric(url, platform));
    if (generic.result) {
      const onlyImages = generic.result.items.every(
        (item) => item.kind === "image",
      );
      const wantsImages = options.mediaType === "images";
      if (!onlyImages || wantsImages) return generic.result;
    }
    throw pickError(resolver.error, local.error ?? generic.error);
  }

  if (
    platform === "twitch" &&
    (extractTwitchClipSlug(url) || extractTwitchVodId(url))
  ) {
    const local = await tryLocal(() => extractTwitch(url, options));
    if (local.result) {
      const wantsAudio = options.mediaType === "audio";
      const hasAudio = hasUsableAudio(local.result);
      if (wantsAudio && !hasAudio) {
        const resolver = await tryResolver(url, platform, options);
        if (resolver.result && hasUsableAudio(resolver.result)) {
          return resolver.result;
        }
        throw new Error(
          "Audio-only extraction for this Twitch link needs the media resolver. Check the resolver URL in Settings.",
        );
      }
      if (!hasRequestedAudioFormat(local.result, options)) {
        const resolver = await tryResolver(url, platform, options);
        if (resolver.result && hasUsableAudio(resolver.result)) {
          return resolver.result;
        }
        throw new Error(
          "MP3/Opus audio conversion needs the media resolver. Check the resolver URL in Settings, or choose M4A/Best.",
        );
      }
      return local.result;
    }
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    const generic = await tryLocal(() => extractGeneric(url, platform));
    if (generic.result) {
      const onlyImages = generic.result.items.every(
        (item) => item.kind === "image",
      );
      const wantsImages = options.mediaType === "images";
      if (!onlyImages || wantsImages) return generic.result;
    }
    throw pickError(resolver.error, local.error ?? generic.error);
  }

  if (platform === "twitch") {
    // Live streams still need server-side extraction.
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result) return resolver.result;
    const generic = await tryLocal(() => extractGeneric(url, platform));
    if (generic.result) {
      const onlyImages = generic.result.items.every(
        (item) => item.kind === "image",
      );
      const wantsImages = options.mediaType === "images";
      if (!onlyImages || wantsImages) return generic.result;
    }
    throw pickError(resolver.error, generic.error);
  }

  // Unknown web pages and generic links: try a lightweight local scrape
  // first, then the resolver for sites that hide their media behind scripts.
  const generic = await tryLocal(() => extractGeneric(url, platform));
  if (generic.result) {
    const wantsAudio = options.mediaType === "audio";
    const hasAudio = hasUsableAudio(generic.result);
    if (!wantsAudio || hasAudio) return generic.result;
    const resolver = await tryResolver(url, platform, options);
    if (resolver.result && hasUsableAudio(resolver.result)) {
      return resolver.result;
    }
    throw new Error(
      "Audio-only extraction for this page needs the media resolver. Check the resolver URL in Settings.",
    );
  }
  const resolver = await tryResolver(url, platform, options);
  if (resolver.result) return resolver.result;
  throw pickError(resolver.error, generic.error);
}

export async function extractMedia(
  inputUrl: string,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const cleaned = normalizeSourceUrl(inputUrl);
  if (!/^https?:\/\//i.test(cleaned)) {
    throw new Error("That doesn't look like a valid link.");
  }

  let finalUrl = cleaned;
  if (isShortLink(cleaned)) {
    finalUrl = await resolveShortLink(cleaned);
  }

  const platform = detectPlatform(finalUrl);
  if (!platform) {
    throw new Error("Unsupported platform or invalid URL.");
  }

  if (platform === "direct") {
    const direct = extractDirect(finalUrl);
    if (options.mediaType === "audio") {
      const hasAudio = hasUsableAudio(direct);
      if (hasAudio) return direct;
      const resolver = await tryResolver(finalUrl, platform, options);
      if (resolver.result && hasUsableAudio(resolver.result)) {
        return resolver.result;
      }
      throw new Error(
        "This is a direct media file with no separate audio track. Audio-only extraction needs the media resolver. Check the resolver URL in Settings.",
      );
    }
    return direct;
  }

  return await extractWithFallbacks(finalUrl, platform, options);
}

// ---------------------------------------------------------------------------
// Preview extraction cache: the home screen extracts once to populate the
// preferences sheet, then the queue reuses that result when preferences match.
// ---------------------------------------------------------------------------

interface CachedExtraction {
  result: ExtractResult;
  expiresAt: number;
}

const extractionCache = new Map<string, CachedExtraction>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function cacheKey(url: string, prefs?: Partial<DownloadPreferences>): string {
  return `${normalizeSourceUrl(url)}::${extractionPreferenceKey(prefs)}`;
}

export function cacheExtraction(
  url: string,
  prefs: Partial<DownloadPreferences> | undefined,
  result: ExtractResult,
): void {
  extractionCache.set(cacheKey(url, prefs), {
    result,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  // Bound the cache size so long-running sessions don't accumulate results.
  if (extractionCache.size > 25) {
    const oldest = extractionCache.keys().next().value;
    if (oldest) extractionCache.delete(oldest);
  }
}

export function peekCachedExtraction(
  url: string,
  prefs?: Partial<DownloadPreferences>,
): ExtractResult | null {
  const key = cacheKey(url, prefs);
  const entry = extractionCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    extractionCache.delete(key);
    return null;
  }
  return entry.result;
}

export function takeCachedExtraction(
  url: string,
  prefs?: Partial<DownloadPreferences>,
): ExtractResult | null {
  const result = peekCachedExtraction(url, prefs);
  if (result) extractionCache.delete(cacheKey(url, prefs));
  return result;
}

export { extractYouTubeId };
