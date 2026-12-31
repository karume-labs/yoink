import type {
  ExtractResult,
  MediaItem,
  Platform,
} from "@/features/extractor/types";
import {
  decodeEscapes,
  extensionFromUrl,
  extractMetaTag,
  extractMetaTags,
  kindFromUrl,
  mimeFromExtension,
  resolveMaybeRelativeUrl,
  unescapeUrl,
} from "@/features/extractor/utils";
import { DESKTOP_UA, MOBILE_UA } from "@/lib/constants";

function isEmbedPlayerUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "player.vimeo.com" && /^\/video\/\d+/.test(parsed.pathname)) {
      return true;
    }
    if (
      (host === "w.soundcloud.com" || host === "soundcloud.com") &&
      parsed.pathname.startsWith("/player")
    ) {
      return true;
    }
    if (host === "facebook.com" && parsed.pathname.startsWith("/plugins/")) {
      return true;
    }
    if (
      (host === "youtube.com" ||
        host === "youtube-nocookie.com" ||
        host === "twitch.tv") &&
      parsed.pathname.startsWith("/embed")
    ) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function isUsableMediaUrl(url: string): boolean {
  if (!url.startsWith("http")) return false;
  // Reject JSON blobs or HTML attributes accidentally captured as media URLs.
  if (/[\s"'<>[\]{}]/.test(url)) return false;
  if (isEmbedPlayerUrl(url)) return false;
  return true;
}

function isUsableVideoUrl(url: string): boolean {
  if (!isUsableMediaUrl(url)) return false;
  const lower = url.toLowerCase();
  if (lower.includes(".m3u8") || lower.includes(".mpd")) return false;
  if (lower.endsWith(".js") || lower.endsWith(".css")) return false;
  return true;
}

function asPlainRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function collectJsonLdMedia(
  html: string,
  baseUrl: string,
): { videos: string[]; images: string[]; audios: string[] } {
  const videos: string[] = [];
  const images: string[] = [];
  const audios: string[] = [];
  const regex =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match = regex.exec(html);
  const visit = (value: unknown, depth: number) => {
    if (depth > 6 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    const record = value as Record<string, unknown>;
    const typeValue = record["@type"];
    const types = Array.isArray(typeValue) ? typeValue : [typeValue];
    const typeStrings = types.map((t) => String(t ?? "").toLowerCase());
    const contentUrl =
      typeof record.contentUrl === "string"
        ? record.contentUrl
        : typeof record.url === "string" &&
            (typeStrings.includes("videoobject") ||
              typeStrings.includes("imageobject") ||
              typeStrings.includes("audioobject"))
          ? record.url
          : undefined;
    if (contentUrl) {
      const resolved = resolveMaybeRelativeUrl(contentUrl, baseUrl);
      if (resolved) {
        if (typeStrings.includes("videoobject")) videos.push(resolved);
        else if (typeStrings.includes("audioobject")) audios.push(resolved);
        else if (typeStrings.includes("imageobject")) images.push(resolved);
      }
    }
    if (typeof record.thumbnailUrl === "string") {
      const resolved = resolveMaybeRelativeUrl(record.thumbnailUrl, baseUrl);
      if (resolved) images.push(resolved);
    }
    const imageValue = record.image;
    const pushImage = (entry: unknown) => {
      if (typeof entry === "string") {
        const resolved = resolveMaybeRelativeUrl(entry, baseUrl);
        if (resolved) images.push(resolved);
        return;
      }
      const imageRecord = asPlainRecord(entry);
      const objectUrl = imageRecord?.url ?? imageRecord?.contentUrl;
      if (typeof objectUrl === "string") {
        const resolved = resolveMaybeRelativeUrl(objectUrl, baseUrl);
        if (resolved) images.push(resolved);
      }
    };
    if (Array.isArray(imageValue)) {
      for (const entry of imageValue) pushImage(entry);
    } else {
      pushImage(imageValue);
    }
    for (const child of Object.values(record)) visit(child, depth + 1);
  };

  while (match) {
    if (match[1]) {
      try {
        visit(JSON.parse(match[1]) as unknown, 0);
      } catch {
        // Ignore invalid JSON-LD blocks.
      }
    }
    match = regex.exec(html);
  }
  return { videos, images, audios };
}

function collectEmbeddedUrls(html: string): string[] {
  const urls: string[] = [];
  const patterns = [
    /"playable_url_quality_hd"\s*:\s*"([^"]+)"/g,
    /"playable_url"\s*:\s*"([^"]+)"/g,
    /"browser_native_hd_url"\s*:\s*"([^"]+)"/g,
    /"browser_native_sd_url"\s*:\s*"([^"]+)"/g,
    /"hd_src(?:_no_ratelimit)?"\s*:\s*"([^"]+)"/g,
    /"sd_src(?:_no_ratelimit)?"\s*:\s*"([^"]+)"/g,
    /"progressiveUrl"\s*:\s*"([^"]+)"/g,
    /"streamUrl"\s*:\s*"([^"]+)"/g,
    /"contentUrl"\s*:\s*"([^"]+)"/g,
    /"video_url"\s*:\s*"([^"]+)"/g,
    /<video[^>]+src=["']([^"']+)["']/gi,
    /<source[^>]+src=["']([^"']+)["'][^>]*type=["']video\//gi,
    /<source[^>]+type=["']video\/[^"']+["'][^>]*src=["']([^"']+)["']/gi,
    /<audio[^>]+src=["']([^"']+)["']/gi,
    /<source[^>]+type=["']audio\/[^"']+["'][^>]*src=["']([^"']+)["']/gi,
    /<source[^>]+src=["']([^"']+)["'][^>]*type=["']audio\//gi,
  ];
  for (const pattern of patterns) {
    let match = pattern.exec(html);
    while (match) {
      if (match[1]) urls.push(unescapeUrl(match[1]));
      match = pattern.exec(html);
    }
  }

  // Some players store their sources as a JSON array inside data-sources,
  // e.g. LinkedIn: data-sources='[{"src":"https://dms.licdn.com/..."}]'.
  const dataSourcesRegex =
    /<video\b[^>]*\bdata-sources=(?:"([^"]*)"|'([^']*)')/gi;
  let dataSourcesMatch = dataSourcesRegex.exec(html);
  while (dataSourcesMatch) {
    const raw = decodeEscapes(dataSourcesMatch[1] ?? dataSourcesMatch[2] ?? "");
    try {
      const parsed = JSON.parse(raw) as unknown;
      const entries = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of entries) {
        if (typeof entry === "string") {
          urls.push(entry);
        } else if (entry && typeof entry === "object") {
          const record = entry as Record<string, unknown>;
          const source = record.src ?? record.url;
          if (typeof source === "string") urls.push(source);
        }
      }
    } catch {
      // Ignore malformed data-sources attributes.
    }
    dataSourcesMatch = dataSourcesRegex.exec(html);
  }
  return urls;
}

export function parseHtml(
  html: string,
  baseUrl: string,
): {
  title?: string;
  author?: string;
  description?: string;
  coverUrl?: string;
  items: MediaItem[];
} {
  const title =
    extractMetaTag(html, "og:title") ??
    extractMetaTag(html, "twitter:title") ??
    html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
  const author =
    extractMetaTag(html, "author") ??
    extractMetaTag(html, "article:author") ??
    extractMetaTag(html, "og:site_name");
  const description =
    extractMetaTag(html, "og:description") ??
    extractMetaTag(html, "description") ??
    extractMetaTag(html, "twitter:description");

  const videoCandidates: string[] = [];
  const audioCandidates: string[] = [];
  for (const key of [
    "og:video:secure_url",
    "og:video:url",
    "og:video",
    "twitter:player:stream",
  ]) {
    const value = extractMetaTag(html, key);
    if (value) {
      const resolved = resolveMaybeRelativeUrl(value, baseUrl);
      if (!resolved) continue;
      if (kindFromUrl(resolved) === "audio") {
        audioCandidates.push(resolved);
      } else if (isUsableVideoUrl(resolved)) {
        videoCandidates.push(resolved);
      }
    }
  }
  for (const key of ["og:audio", "og:audio:secure_url"]) {
    const value = extractMetaTag(html, key);
    if (!value) continue;
    const resolved = resolveMaybeRelativeUrl(value, baseUrl);
    if (resolved && isUsableMediaUrl(resolved)) audioCandidates.push(resolved);
  }

  for (const candidate of collectEmbeddedUrls(html)) {
    const resolved = resolveMaybeRelativeUrl(candidate, baseUrl);
    if (!resolved || !isUsableMediaUrl(resolved)) continue;
    if (kindFromUrl(resolved) === "audio") audioCandidates.push(resolved);
    else if (isUsableVideoUrl(resolved)) videoCandidates.push(resolved);
  }

  const ld = collectJsonLdMedia(html, baseUrl);
  for (const candidate of ld.videos) {
    if (isUsableVideoUrl(candidate)) videoCandidates.push(candidate);
  }
  for (const candidate of ld.audios) {
    if (isUsableMediaUrl(candidate)) audioCandidates.push(candidate);
  }

  const imageCandidates: string[] = [];
  for (const key of ["og:image", "og:image:secure_url", "twitter:image"]) {
    for (const value of extractMetaTags(html, key)) {
      const resolved = resolveMaybeRelativeUrl(value, baseUrl);
      if (resolved) imageCandidates.push(resolved);
    }
    const single = extractMetaTag(html, key);
    if (single) {
      const resolved = resolveMaybeRelativeUrl(single, baseUrl);
      if (resolved) imageCandidates.push(resolved);
    }
  }
  for (const candidate of ld.images) {
    const resolved = resolveMaybeRelativeUrl(candidate, baseUrl);
    if (resolved) imageCandidates.push(resolved);
  }

  const coverUrl = imageCandidates.find((url) => kindFromUrl(url) === "image");

  const items: MediaItem[] = [];
  const seen = new Set<string>();

  const videoUrls = [...new Set(videoCandidates)].filter((url) => {
    if (kindFromUrl(url) !== "video") return false;
    // Prefer direct media files / CDN video URLs. HTML embed pages and
    // trackers are filtered by extension/known patterns.
    if (isEmbedPlayerUrl(url)) return false;
    return true;
  });

  // If we have a direct media URL plus metadata-like video URLs, keep direct
  // MP4s first and avoid duplicates.
  const sortedVideoUrls = [...videoUrls].sort((a, b) => {
    const aScore =
      (a.includes(".mp4") ? 3 : 0) +
      (a.includes("video") ? 1 : 0) +
      (a.includes("fbcdn") ? 1 : 0);
    const bScore =
      (b.includes(".mp4") ? 3 : 0) +
      (b.includes("video") ? 1 : 0) +
      (b.includes("fbcdn") ? 1 : 0);
    return bScore - aScore;
  });

  sortedVideoUrls.forEach((url, index) => {
    if (seen.has(url)) return;
    seen.add(url);
    const extension = extensionFromUrl(url) ?? "mp4";
    items.push({
      id: `video-${index}`,
      kind: "video",
      url,
      extension,
      mimeType: mimeFromExtension(extension) ?? "video/mp4",
      thumbnailUrl: coverUrl,
      hasAudio: true,
    });
  });

  if (items.length === 0) {
    // Audio-first pages (podcasts, voice posts) often have an og:image cover.
    // Treat that image as artwork rather than as the primary media item.
    const uniqueAudios = [...new Set(audioCandidates)].filter(
      (url) => kindFromUrl(url) === "audio",
    );
    uniqueAudios.forEach((url, index) => {
      if (seen.has(url)) return;
      seen.add(url);
      const extension = extensionFromUrl(url) ?? "mp3";
      items.push({
        id: `audio-${index}`,
        kind: "audio",
        url,
        extension,
        mimeType: mimeFromExtension(extension) ?? "audio/mpeg",
        thumbnailUrl: coverUrl,
        hasAudio: true,
      });
    });
  }

  if (items.length === 0) {
    // Only fall back to images when there's no video or audio on the page, so
    // a video/audio post's poster image doesn't get saved as an image slide.
    const uniqueImages = [...new Set(imageCandidates)].filter(
      (url) => kindFromUrl(url) === "image",
    );
    uniqueImages.forEach((url, index) => {
      if (seen.has(url)) return;
      seen.add(url);
      const extension = extensionFromUrl(url) ?? "jpg";
      items.push({
        id: `image-${index}`,
        kind: "image",
        url,
        extension,
        mimeType: mimeFromExtension(extension) ?? "image/jpeg",
        thumbnailUrl: url,
      });
    });
  }

  return {
    title: title?.trim() || undefined,
    author: author ?? undefined,
    description: description ?? undefined,
    coverUrl: coverUrl ?? undefined,
    items,
  };
}

interface FetchedPage {
  html: string;
  contentType: string;
  url: string;
}

async function fetchPage(
  url: string,
  userAgent: string,
): Promise<FetchedPage | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": userAgent,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const contentType = (response.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    const finalUrl = response.url || url;
    if (
      contentType.startsWith("video/") ||
      contentType.startsWith("audio/") ||
      contentType.startsWith("image/")
    ) {
      await response.body?.cancel().catch(() => {});
      return { html: "", contentType, url: finalUrl };
    }
    return { html: await response.text(), contentType, url: finalUrl };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function directMediaResult(
  page: FetchedPage,
  url: string,
): ExtractResult | null {
  if (!page.contentType.match(/^(video|audio|image)\//)) return null;
  const kind = page.contentType.startsWith("video/")
    ? "video"
    : page.contentType.startsWith("audio/")
      ? "audio"
      : "image";
  const contentTypeExtension: Record<string, string> = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
  };
  const extension =
    extensionFromUrl(page.url) ??
    contentTypeExtension[page.contentType] ??
    (kind === "video" ? "mp4" : kind === "audio" ? "m4a" : "jpg");
  let title: string | undefined;
  try {
    title = decodeURIComponent(
      new URL(page.url).pathname.split("/").filter(Boolean).pop() ?? "",
    );
  } catch {
    title = undefined;
  }
  const item: MediaItem = {
    id: `${kind}-0`,
    kind,
    url: page.url || url,
    extension,
    mimeType: mimeFromExtension(extension) ?? page.contentType,
    thumbnailUrl: kind === "image" ? page.url || url : undefined,
    title: title || undefined,
    hasAudio: kind !== "image",
  };
  return {
    platform: "direct",
    sourceUrl: url,
    title: title || "Media file",
    items: [item],
  };
}

export async function extractGeneric(
  url: string,
  platform: Platform,
): Promise<ExtractResult> {
  const mobilePage = await fetchPage(url, MOBILE_UA);
  if (mobilePage) {
    const direct = directMediaResult(mobilePage, url);
    if (direct) return direct;
  }
  let html = mobilePage?.html ?? "";
  let parsed = html ? parseHtml(html, url) : null;

  // Sites that serve a richer page to desktop browsers (LinkedIn, Facebook
  // web, Vimeo, etc.) get a second attempt with a desktop UA.
  if (!parsed || parsed.items.length === 0) {
    const desktopPage = await fetchPage(url, DESKTOP_UA);
    if (desktopPage) {
      const direct = directMediaResult(desktopPage, url);
      if (direct) return direct;
      if (desktopPage.html) {
        const desktopParsed = parseHtml(desktopPage.html, url);
        if (desktopParsed.items.length > 0) {
          html = desktopPage.html;
          parsed = desktopParsed;
        }
      }
    }
  }

  // Facebook's plugin embed page sometimes exposes playable URLs even when
  // the main page is gated.
  if (platform === "facebook" && (!parsed || parsed.items.length === 0)) {
    const pluginUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&autoplay=false`;
    const pluginPage = await fetchPage(pluginUrl, DESKTOP_UA);
    if (pluginPage?.html) {
      const pluginParsed = parseHtml(pluginPage.html, pluginUrl);
      if (pluginParsed.items.length > 0) parsed = pluginParsed;
    }
  }

  if (!parsed || parsed.items.length === 0) {
    throw new Error(
      "Could not find a downloadable video, image, or audio file on that page.",
    );
  }

  return {
    platform,
    sourceUrl: url,
    title: parsed.title,
    author: parsed.author,
    caption: parsed.description,
    coverUrl: parsed.coverUrl ?? parsed.items[0]?.thumbnailUrl,
    items: parsed.items,
  };
}
