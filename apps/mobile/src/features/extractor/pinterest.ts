import { parseHtml } from "@/features/extractor/generic";
import type {
  ExtractResult,
  MediaItem,
  Platform,
} from "@/features/extractor/types";
import { DESKTOP_UA, MOBILE_UA } from "@/lib/constants";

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

function imageScore(url: string): number {
  if (url.includes("/originals/")) return 5;
  if (url.includes("/1200x/")) return 4;
  if (url.includes("/736x/")) return 3;
  if (url.includes("/564x/")) return 2;
  if (url.includes("/474x/")) return 1;
  return 2;
}

function imageKey(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    return pathname.split("/").filter(Boolean).pop() ?? url;
  } catch {
    return url;
  }
}

function imageItems(items: MediaItem[]): MediaItem[] {
  const groups = new Map<
    string,
    { base: MediaItem; urls: { url: string; score: number }[] }
  >();
  for (const item of items) {
    if (item.kind !== "image") continue;
    const urls = [item.url, ...(item.fallbackUrls ?? [])].filter(Boolean);
    for (const url of urls) {
      const key = imageKey(url);
      const group = groups.get(key) ?? { base: item, urls: [] };
      if (!group.urls.some((entry) => entry.url === url)) {
        group.urls.push({ url, score: imageScore(url) });
      }
      groups.set(key, group);
    }
  }

  return [...groups.values()].map((group, index) => {
    const sorted = [...group.urls].sort((a, b) => b.score - a.score);
    const urls = sorted.map((entry) => entry.url);
    const fallbackUrls = urls.slice(1);
    return {
      ...group.base,
      id: `image-${index}`,
      kind: "image",
      url: urls[0] ?? group.base.url,
      extension: group.base.extension ?? "jpg",
      mimeType: group.base.mimeType ?? "image/jpeg",
      thumbnailUrl: urls[0] ?? group.base.thumbnailUrl,
      ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
    };
  });
}

function buildResult(
  parsed: ReturnType<typeof parseHtml>,
  url: string,
  platform: Platform,
): ExtractResult | null {
  const videos = parsed.items.filter((item) => item.kind === "video");
  if (videos.length > 0) {
    const urls = uniqueUrls(videos);
    if (urls.length > 0) {
      const primary = videos[0];
      const fallbackUrls = urls.slice(1);
      return {
        platform,
        sourceUrl: url,
        title: parsed.title,
        author: parsed.author,
        caption: parsed.description ?? parsed.title,
        coverUrl: parsed.coverUrl ?? primary.thumbnailUrl,
        items: [
          {
            ...primary,
            url: urls[0],
            hasAudio: primary.hasAudio !== false,
            ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
          },
        ],
      };
    }
  }

  const images = imageItems(parsed.items);
  if (images.length > 0) {
    return {
      platform,
      sourceUrl: url,
      title: parsed.title,
      author: parsed.author,
      caption: parsed.description ?? parsed.title,
      coverUrl: parsed.coverUrl ?? images[0].thumbnailUrl,
      items: images,
    };
  }
  return null;
}

export async function extractPinterest(url: string): Promise<ExtractResult> {
  const mobile = await fetchPage(url, MOBILE_UA);
  const mobileResult = mobile
    ? buildResult(parseHtml(mobile.html, mobile.url), url, "pinterest")
    : null;
  if (mobileResult?.items.some((item) => item.kind === "video")) {
    return mobileResult;
  }

  const desktop = await fetchPage(url, DESKTOP_UA);
  const desktopResult = desktop
    ? buildResult(parseHtml(desktop.html, desktop.url), url, "pinterest")
    : null;
  if (desktopResult?.items.some((item) => item.kind === "video")) {
    return desktopResult;
  }

  const fallback = mobileResult ?? desktopResult;
  if (fallback) return fallback;

  throw new Error(
    "Could not find a downloadable video or image on that Pinterest pin.",
  );
}
