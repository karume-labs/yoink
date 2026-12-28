import type { ExtractResult, MediaItem } from "@/features/extractor/types";
import {
  extensionFromUrl,
  mimeFromExtension,
  unescapeUrl,
} from "@/features/extractor/utils";
import { MOBILE_UA } from "@/lib/constants";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function redditJsonUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    if (!parsed.pathname.endsWith(".json")) {
      parsed.pathname = `${parsed.pathname.replace(/\/$/, "")}.json`;
    }
    parsed.search = "raw_json=1";
    return parsed.toString();
  } catch {
    return `${url.replace(/\/$/, "")}.json?raw_json=1`;
  }
}

export async function extractReddit(url: string): Promise<ExtractResult> {
  const response = await fetch(redditJsonUrl(url), {
    headers: {
      "User-Agent": `${MOBILE_UA} Yoink/1.0`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`Reddit fetch failed with status: ${response.status}`);
  }
  const payload = (await response.json()) as unknown;
  const root = Array.isArray(payload)
    ? asRecord(payload[0])
    : asRecord(payload);
  const children = asArray(asRecord(root?.data)?.children);
  const post = asRecord(asRecord(children[0])?.data);
  if (!post) {
    throw new Error("Couldn't read that Reddit post.");
  }

  const author = asString(post.author);
  const title = asString(post.title);
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const previewImages = asArray(asRecord(post.preview)?.images);
  const previewSource = asString(
    asRecord(asRecord(previewImages[0])?.source)?.url,
  );
  const coverUrl = previewSource ? unescapeUrl(previewSource) : undefined;

  const add = (item: MediaItem) => {
    if (seen.has(item.url)) return;
    seen.add(item.url);
    items.push(item);
  };

  if (post.is_gallery === true) {
    const metadata = asRecord(post.media_metadata);
    const galleryData = asArray(asRecord(post.gallery_data)?.items);
    const order = galleryData
      .map((entry) => asString(asRecord(entry)?.media_id))
      .filter((id): id is string => !!id);

    const ids = order.length > 0 ? order : Object.keys(metadata ?? {});
    ids.forEach((mediaId, index) => {
      const meta = asRecord(metadata?.[mediaId]);
      if (!meta) return;
      const s = asRecord(meta.s);
      const kind = asString(meta.e) === "AnimatedImage" ? "video" : "image";
      if (kind === "video") {
        const videoUrl = asString(s?.mp4) ?? asString(s?.gif);
        if (!videoUrl) return;
        const cleaned = unescapeUrl(videoUrl);
        add({
          id: `video-${index}`,
          kind: "video",
          url: cleaned,
          extension: extensionFromUrl(cleaned) ?? "mp4",
          mimeType: "video/mp4",
          thumbnailUrl: asString(s?.gif)
            ? unescapeUrl(asString(s?.gif) as string)
            : coverUrl,
          hasAudio: false,
        });
        return;
      }
      const imageUrl = asString(s?.u) ?? asString(s?.gif);
      if (!imageUrl) return;
      const cleaned = unescapeUrl(imageUrl);
      add({
        id: `image-${index}`,
        kind: "image",
        url: cleaned,
        extension: extensionFromUrl(cleaned) ?? "jpg",
        mimeType: mimeFromExtension(extensionFromUrl(cleaned) ?? "jpg"),
        thumbnailUrl: cleaned,
      });
    });
  }

  if (items.length === 0) {
    const redditVideo =
      asRecord(asRecord(post.secure_media)?.reddit_video) ??
      asRecord(asRecord(post.media)?.reddit_video);
    if (redditVideo) {
      const videoUrl = asString(redditVideo.fallback_url);
      if (videoUrl) {
        const cleaned = unescapeUrl(videoUrl);
        // Reddit's fallback DASH streams are video-only; the audio track lives
        // next to them as DASH_audio.mp4. Expose it separately so users can
        // keep the sound or download audio-only.
        const hasAudio = redditVideo.has_audio !== false;
        const audioUrl = cleaned.replace(
          /\/DASH_[^/]+\.mp4(?=\?|$)/i,
          "/DASH_audio.mp4",
        );
        const canDeriveAudio = hasAudio && audioUrl !== cleaned;
        add({
          id: "video-0",
          kind: "video",
          url: cleaned,
          extension: extensionFromUrl(cleaned) ?? "mp4",
          mimeType: "video/mp4",
          thumbnailUrl: coverUrl,
          width: asNumber(redditVideo.width),
          height: asNumber(redditVideo.height),
          duration: asNumber(redditVideo.duration),
          hasAudio,
          ...(canDeriveAudio ? { audioUrl, audioExtension: "mp4" } : {}),
        });
        if (canDeriveAudio) {
          add({
            id: "audio-0",
            kind: "audio",
            url: audioUrl,
            extension: "mp4",
            mimeType: "audio/mp4",
            thumbnailUrl: coverUrl,
            title,
            extraAudio: false,
          });
        }
      }
    }
  }

  if (items.length === 0) {
    const dest = asString(post.url_overridden_by_dest) ?? asString(post.url);
    if (dest && /\.(jpg|jpeg|png|webp|gif|mp4)($|\?)/i.test(dest)) {
      const cleaned = unescapeUrl(dest);
      const ext = extensionFromUrl(cleaned) ?? "jpg";
      const kind = ext === "mp4" ? "video" : ext === "gif" ? "video" : "image";
      add({
        id: `${kind}-0`,
        kind,
        url: cleaned,
        extension: ext,
        mimeType: mimeFromExtension(ext),
        thumbnailUrl: kind === "image" ? cleaned : coverUrl,
        hasAudio: kind === "video",
      });
    }
  }

  if (items.length === 0) {
    throw new Error("No downloadable media was found in that Reddit post.");
  }

  return {
    platform: "reddit",
    sourceUrl: url,
    title,
    author,
    caption: title,
    coverUrl: coverUrl ?? items[0]?.thumbnailUrl,
    items,
  };
}
