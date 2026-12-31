import { parseHtml } from "@/features/extractor/generic";
import type {
  ExtractResult,
  MediaItem,
  Platform,
} from "@/features/extractor/types";
import { DESKTOP_UA, MOBILE_UA } from "@/lib/constants";

interface ParsedPage {
  title?: string;
  author?: string;
  description?: string;
  coverUrl?: string;
  items: MediaItem[];
}

async function fetchPage(
  url: string,
  userAgent: string,
): Promise<{ html: string; url: string } | null> {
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
    return { html: await response.text(), url: response.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function pluginUrlFor(url: string): string {
  return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&autoplay=false`;
}

function uniqueUrls(items: MediaItem[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const item of items) {
    for (const url of [item.url, ...(item.fallbackUrls ?? [])]) {
      if (!url || seen.has(url)) continue;
      seen.add(url);
      urls.push(url);
    }
  }
  return urls;
}

function videoResult(
  parsed: ParsedPage,
  url: string,
  platform: Platform,
): ExtractResult | null {
  const videos = parsed.items.filter((item) => item.kind === "video");
  if (videos.length === 0) return null;
  const urls = uniqueUrls(videos);
  if (urls.length === 0) return null;
  const primary = videos[0];
  const fallbackUrls = urls.slice(1);
  const item: MediaItem = {
    ...primary,
    url: urls[0],
    hasAudio: primary.hasAudio !== false,
    ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
  };
  const meta = parsed;
  return {
    platform,
    sourceUrl: url,
    title: meta.title,
    author: meta.author,
    caption: meta.description ?? meta.title,
    coverUrl: meta.coverUrl ?? item.thumbnailUrl,
    items: [item],
  };
}

export async function extractFacebook(url: string): Promise<ExtractResult> {
  const pluginUrl = pluginUrlFor(url);

  // The plugin embed is the most reliable public surface for Facebook
  // videos and reels, and exposes both HD and SD URLs as fallbacks.
  const plugin = await fetchPage(pluginUrl, DESKTOP_UA);
  if (plugin) {
    const parsed = parseHtml(plugin.html, pluginUrl);
    const result = videoResult(parsed, url, "facebook");
    if (result) return result;
  }

  const mobile = await fetchPage(url, MOBILE_UA);
  const mobileParsed = mobile ? parseHtml(mobile.html, mobile.url) : null;
  if (mobileParsed) {
    const result = videoResult(mobileParsed, url, "facebook");
    if (result) return result;
  }

  const desktop = await fetchPage(url, DESKTOP_UA);
  const desktopParsed = desktop ? parseHtml(desktop.html, desktop.url) : null;
  if (desktopParsed) {
    const result = videoResult(desktopParsed, url, "facebook");
    if (result) return result;
  }

  const images = [
    ...(mobileParsed?.items ?? []),
    ...(desktopParsed?.items ?? []),
  ].filter((item) => item.kind === "image");
  const urls = uniqueUrls(images);
  if (urls.length > 0) {
    const meta = mobileParsed ?? desktopParsed;
    const items: MediaItem[] = urls.map((imageUrl, index) => {
      const source =
        images.find((item) => item.url === imageUrl) ??
        images[index] ??
        images[0];
      return {
        id: `image-${index}`,
        kind: "image",
        url: imageUrl,
        extension: source?.extension ?? "jpg",
        mimeType: source?.mimeType ?? "image/jpeg",
        thumbnailUrl: source?.thumbnailUrl ?? imageUrl,
      };
    });
    return {
      platform: "facebook",
      sourceUrl: url,
      title: meta?.title,
      author: meta?.author,
      caption: meta?.description ?? meta?.title,
      coverUrl: meta?.coverUrl ?? items[0]?.thumbnailUrl,
      items,
    };
  }

  throw new Error(
    "Could not find a downloadable video or photo on that Facebook page. It may be private or require a login.",
  );
}
