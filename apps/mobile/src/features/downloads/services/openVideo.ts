import * as IntentLauncher from "expo-intent-launcher";
import * as Linking from "expo-linking";
import { Platform } from "react-native";

const FLAG_GRANT_READ_URI_PERMISSION = 0x1;

export function resolveOpenableUri(
  localUri: string,
  assetId: string | null,
): string {
  if (assetId?.startsWith("content://")) return assetId;
  return localUri;
}

function mimeFromUri(uri: string): string | undefined {
  const path = uri.split("?")[0] ?? uri;
  const ext = path.split(".").pop()?.toLowerCase();
  switch (ext) {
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

export async function openVideoFile(
  localUri: string,
  assetId: string | null,
  mediaType?: "video" | "image" | "audio",
): Promise<void> {
  const uri = resolveOpenableUri(localUri, assetId);
  const mimeType =
    mediaType === "image"
      ? (mimeFromUri(localUri) ?? "image/jpeg")
      : mediaType === "audio"
        ? (mimeFromUri(localUri) ?? "audio/mpeg")
        : mediaType === "video"
          ? (mimeFromUri(localUri) ?? "video/mp4")
          : mimeFromUri(localUri);

  if (Platform.OS === "android") {
    try {
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
        data: uri,
        type: mimeType,
        flags: FLAG_GRANT_READ_URI_PERMISSION,
      });
      return;
    } catch (error) {
      console.warn("Intent launcher failed, falling back to Linking:", error);
    }
  }

  Linking.openURL(uri).catch(() => {});
}
