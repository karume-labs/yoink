import type {
  ExtractOptions,
  ExtractResult,
  MediaItem,
  MediaKind,
  Platform,
} from "@/features/extractor/types";
import {
  extensionFromUrl,
  kindFromUrl,
  mimeFromExtension,
} from "@/features/extractor/utils";
import type { AudioFormat, VideoQuality } from "@/features/preferences/types";
import { getSettings } from "@/stores/settingsStore";

interface CobaltPickerEntry {
  type?: string;
  url?: string;
  thumb?: string;
}

interface CobaltResponse {
  status?: string;
  url?: string;
  filename?: string;
  picker?: CobaltPickerEntry[];
  audio?: string;
  error?: { code?: string; context?: string } | string;
}

function mapQuality(quality?: VideoQuality): string {
  if (!quality || quality === "best") return "max";
  return quality.replace("p", "");
}

function mapAudioFormat(format?: AudioFormat): string {
  switch (format) {
    case "mp3":
      return "mp3";
    case "opus":
      return "opus";
    default:
      // Cobalt calls the best available container "best". For m4a users the
      // resolver will usually still return an m4a/aac stream.
      return "best";
  }
}

function mapErrorCode(code?: string, context?: string): string {
  const normalized = (code ?? "").toLowerCase();
  if (normalized.includes("unsupported")) {
    return "This link isn't supported yet. Try updating the resolver URL in Settings.";
  }
  if (normalized.includes("auth") || normalized.includes("key")) {
    return "The media resolver needs an API key. Add one (or a self-hosted resolver URL) in Settings.";
  }
  if (normalized.includes("rate")) {
    return "The media resolver is rate-limited right now. Wait a moment and retry.";
  }
  if (normalized.includes("region")) {
    return "This media is region-locked and couldn't be fetched.";
  }
  if (
    normalized.includes("unavailable") ||
    normalized.includes("private") ||
    normalized.includes("not_found") ||
    normalized.includes("not found")
  ) {
    return "This post is private, deleted, or unavailable.";
  }
  if (normalized.includes("too_long") || normalized.includes("length")) {
    return "This media is too large or too long to download.";
  }
  if (normalized.includes("live")) {
    return "Live streams cannot be downloaded.";
  }
  if (context?.trim()) {
    try {
      return decodeURIComponent(context);
    } catch {
      return context;
    }
  }
  return "The media resolver couldn't extract this link.";
}

function detectKind(
  url: string,
  requestedMediaType: ExtractOptions["mediaType"],
  pickerType?: string,
): MediaKind {
  if (pickerType === "photo") return "image";
  if (pickerType === "audio") return "audio";
  if (pickerType === "gif") return "video";
  if (pickerType === "video") return "video";

  const urlKind = kindFromUrl(url);
  if (requestedMediaType === "audio") return "audio";
  if (urlKind) return urlKind;
  if (requestedMediaType === "images") return "image";
  return "video";
}

export async function extractWithResolver(
  url: string,
  platform: Platform,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const settings = getSettings();
  const endpoint = settings.resolverUrl.trim() || "https://api.cobalt.tools/";
  const apiKey = settings.resolverApiKey.trim();

  // The official Cobalt API requires an API key (JWT). Avoid a pointless
  // round-trip and point the user at Settings when it isn't configured.
  if (
    !apiKey &&
    /^https?:\/\/(?:www\.)?(?:api\.)?cobalt\.tools\/?(?:api\/json)?\/?$/i.test(
      endpoint,
    )
  ) {
    throw new Error(
      "The media resolver needs an API key. Add one (or a self-hosted resolver URL) in Settings.",
    );
  }

  const downloadMode =
    options.mediaType === "audio"
      ? "audio"
      : options.includeAudio === false && options.mediaType !== "images"
        ? "mute"
        : "auto";

  const body: Record<string, unknown> = {
    url,
    videoQuality: mapQuality(options.videoQuality),
    filenameStyle: "basic",
    downloadMode,
    youtubeVideoCodec: "h264",
  };
  if (options.mediaType === "audio") {
    body.audioFormat = mapAudioFormat(options.audioFormat);
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    "User-Agent": "Yoink/1.0",
  };
  if (apiKey) {
    headers.Authorization = `Api-Key ${apiKey}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);

  let response: Response;
  let rawText: string;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    rawText = await response.text();
  } catch (error) {
    clearTimeout(timeout);
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        "The media resolver timed out. Check your connection and retry.",
      );
    }
    throw new Error(
      "Couldn't reach the media resolver. Check your connection or the resolver URL in Settings.",
    );
  }
  clearTimeout(timeout);
  let payload: CobaltResponse;
  try {
    payload = JSON.parse(rawText) as CobaltResponse;
  } catch {
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        "The media resolver rejected the request. Add an API key or a different resolver URL in Settings.",
      );
    }
    if (response.status === 429) {
      throw new Error(
        "The media resolver is rate-limited right now. Wait a moment and retry.",
      );
    }
    throw new Error(
      `The media resolver returned an unexpected response (${response.status}).`,
    );
  }

  if (!response.ok && response.status === 401) {
    throw new Error(mapErrorCode("auth"));
  }

  const status = payload.status?.toLowerCase();
  if (status === "error" || (!status && payload.error)) {
    const error =
      typeof payload.error === "string"
        ? { code: payload.error }
        : payload.error;
    throw new Error(mapErrorCode(error?.code, error?.context));
  }

  if (status === "picker" && Array.isArray(payload.picker)) {
    const items: MediaItem[] = payload.picker
      .filter((entry) => typeof entry.url === "string" && entry.url.length > 0)
      .map((entry, index) => {
        const itemUrl = entry.url as string;
        const kind = detectKind(itemUrl, options.mediaType, entry.type);
        const extension = extensionFromUrl(itemUrl);
        return {
          id: `${kind}-${index}`,
          kind,
          url: itemUrl,
          extension,
          mimeType: mimeFromExtension(extension),
          thumbnailUrl: entry.thumb || undefined,
          extraAudio: false,
        };
      });
    if (items.length === 0) {
      throw new Error("The resolver returned an empty media picker.");
    }
    // Prefer the requested type when the picker mixes media.
    const requested = options.mediaType;
    if (
      requested === "video" ||
      requested === "images" ||
      requested === "audio"
    ) {
      const wanted =
        requested === "video"
          ? "video"
          : requested === "images"
            ? "image"
            : "audio";
      const matching = items.filter((item) => item.kind === wanted);
      if (matching.length > 0) {
        return {
          platform,
          sourceUrl: url,
          items: matching,
        };
      }
    }
    return {
      platform,
      sourceUrl: url,
      items,
    };
  }

  const mediaUrl = payload.url;
  if ((status === "tunnel" || status === "redirect" || mediaUrl) && mediaUrl) {
    const kind = detectKind(mediaUrl, options.mediaType);
    const extension =
      extensionFromUrl(mediaUrl) ??
      (kind === "audio"
        ? options.audioFormat === "mp3"
          ? "mp3"
          : "m4a"
        : kind === "image"
          ? "jpg"
          : "mp4");
    const items: MediaItem[] = [
      {
        id: `${kind}-0`,
        kind,
        url: mediaUrl,
        extension,
        mimeType: mimeFromExtension(extension),
        title: payload.filename,
      },
    ];
    if (
      payload.audio &&
      options.mediaType !== "audio" &&
      options.includeAudio !== false
    ) {
      const audioExt = extensionFromUrl(payload.audio) ?? "m4a";
      items.push({
        id: "audio-extra",
        kind: "audio",
        url: payload.audio,
        extension: audioExt,
        mimeType: mimeFromExtension(audioExt),
        extraAudio: true,
      });
    }
    return {
      platform,
      sourceUrl: url,
      title: payload.filename,
      items,
    };
  }

  throw new Error("The media resolver couldn't extract media from this link.");
}
