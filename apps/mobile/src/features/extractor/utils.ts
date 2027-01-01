export function decodeEscapes(value: string): string {
  return value
    .replace(/\\u([\dA-Fa-f]{4})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/\\n/g, "\n")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&#x0*27;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([\dA-Fa-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

export function unescapeUrl(value: string): string {
  return decodeEscapes(value)
    .replace(/\\+$/, "")
    .replace(/\\\\\//g, "/")
    .replace(/\\\\/g, "\\")
    .replace(/\\\//g, "/")
    .replace(/\\u0026/gi, "&")
    .replace(/&amp;/g, "&");
}

/**
 * Starting at an index pointing at `{` or `[`, returns the balanced JSON
 * substring. String literals and escape sequences are respected so braces
 * inside captions/urls don't terminate early.
 */
export function sliceBalancedJson(
  text: string,
  startIndex: number,
): string | null {
  if (startIndex < 0) return null;
  const opener = text[startIndex];
  if (opener !== "{" && opener !== "[") return null;
  const stack: string[] = [opener];
  let inString = false;
  let escaped = false;

  for (let i = startIndex + 1; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === "{" || char === "[") {
      stack.push(char);
    } else if (char === "}" || char === "]") {
      const expected = char === "}" ? "{" : "[";
      if (stack.length === 0 || stack[stack.length - 1] !== expected) {
        return null;
      }
      stack.pop();
      if (stack.length === 0) {
        return text.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

export function findJsonAfterKey(text: string, key: string): unknown | null {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`"${escapedKey}"\\s*:\\s*`, "g"),
    new RegExp(`"${escapedKey}\\\\"\\s*:\\s*`, "g"),
  ];
  for (const pattern of patterns) {
    let match = pattern.exec(text);
    while (match) {
      let index = match.index + match[0].length;
      // Skip an escaped quote wrapper if the JSON was embedded as a string.
      if (text[index] === '"') {
        const inner = text.indexOf("{", index);
        if (inner !== -1 && inner - index < 8) index = inner;
      }
      const start = findNextJsonStart(text, index);
      if (start !== -1) {
        const slice = sliceBalancedJson(text, start);
        if (slice) {
          try {
            return JSON.parse(slice);
          } catch {
            // Try the next occurrence.
          }
        }
      }
      match = pattern.exec(text);
    }
  }
  return null;
}

function findNextJsonStart(text: string, from: number): number {
  for (let i = from; i < Math.min(text.length, from + 80); i++) {
    const char = text[i];
    if (char === "{" || char === "[") return i;
    if (!/\s|\\|"/.test(char)) return -1;
  }
  return -1;
}

export function extractMetaTag(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]*content=["']([^"']+)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["']${escaped}["']`,
      "i",
    ),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) return decodeEscapes(match[1]);
  }
  return null;
}

export function extractMetaTags(html: string, property: string): string[] {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(
    `<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]*content=["']([^"']+)["']`,
    "gi",
  );
  const results: string[] = [];
  let match = regex.exec(html);
  while (match) {
    if (match[1]) results.push(decodeEscapes(match[1]));
    match = regex.exec(html);
  }
  return results;
}

export function resolveMaybeRelativeUrl(
  value: string,
  baseUrl: string,
): string | null {
  const cleaned = decodeEscapes(value).trim();
  if (!cleaned) return null;
  try {
    return new URL(cleaned, baseUrl).toString();
  } catch {
    return cleaned.startsWith("http") ? cleaned : null;
  }
}

export function extensionFromUrl(url: string): string | undefined {
  try {
    const pathname = new URL(url).pathname;
    const match = pathname.match(/\.([a-z0-9]{2,5})$/i);
    if (!match?.[1]) return undefined;
    const ext = match[1].toLowerCase();
    if (
      [
        "mp4",
        "webm",
        "mov",
        "m4v",
        "mkv",
        "jpg",
        "jpeg",
        "png",
        "webp",
        "gif",
        "mp3",
        "m4a",
        "aac",
        "opus",
        "ogg",
        "wav",
      ].includes(ext)
    ) {
      return ext;
    }
  } catch {
    // Ignore malformed URLs.
  }
  return undefined;
}

export function kindFromUrl(url: string): "video" | "image" | "audio" | null {
  const ext = extensionFromUrl(url);
  if (!ext) return null;
  if (["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return "image";
  if (["mp3", "m4a", "aac", "opus", "ogg", "wav"].includes(ext)) {
    return "audio";
  }
  if (["mp4", "webm", "mov", "m4v", "mkv"].includes(ext)) return "video";
  return null;
}

export function mimeFromExtension(ext?: string): string | undefined {
  switch (ext?.toLowerCase()) {
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "mov":
      return "video/quicktime";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "mp3":
      return "audio/mpeg";
    case "m4a":
    case "aac":
      return "audio/mp4";
    case "opus":
    case "ogg":
      return "audio/ogg";
    case "wav":
      return "audio/wav";
    default:
      return undefined;
  }
}

export function firstUrlInText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s]+/);
  if (!match) return null;
  return match[0].replace(/[),.}\]"'?!]+$/, "");
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 20_000,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}
