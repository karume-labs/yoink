import { REPO_URL } from "@/lib/constants";

export interface Release {
  version: string;
  date: string;
  title: string;
  summary: string;
  highlights: string[];
  /** Link to the release page with the APK files and full notes. */
  githubUrl: string;
}

const tagUrl = (version: string) => `${REPO_URL}/releases/tag/v${version}`;

/**
 * Android releases, newest first. Each entry says what changed for the person
 * using the app. The GitHub link holds the APK files and the full notes.
 */
export const RELEASES: Release[] = [
  {
    version: "1.0.2",
    date: "2027-01-01",
    title: "Vimeo, SoundCloud, Threads and Twitch VODs on-device",
    summary:
      "Download from Vimeo, SoundCloud, Threads and Twitch VODs directly on your phone, save HLS streams as standard files, and skip LinkedIn and Snapchat.",
    highlights: [
      "Download videos from Vimeo and Twitch VODs, and photos or videos from Threads, directly on-device.",
      "Download tracks and playlists from SoundCloud without an API key.",
      "HLS streams download in segments and are remuxed into standard MP4/M4A files on your phone, with playback timelines normalized.",
      "LinkedIn and Snapchat are no longer supported or shown in the app or on the site.",
      "The media resolver remains available as a fallback for DRM-protected Vimeo videos, Twitch live streams, and MP3/Opus audio conversion.",
      "An Attribution link is available on the About screen and in the license.",
    ],
    githubUrl: tagUrl("1.0.2"),
  },
  {
    version: "1.0.1",
    date: "2026-12-31",
    title: "Hardened extraction for every supported link",
    summary:
      "Hardened extraction for the supported sources, fallback download URLs, and better session and short-link handling.",
    highlights: [
      "Extraction is hardened: local extraction is preferred for the supported sources, with resolver and generic fallbacks.",
      "Downloads try fallback URLs when a primary media URL fails, including video+audio for YouTube, alternate Twitch clip qualities, and image/video versions for Instagram.",
      "TikTok session handling, Facebook plugin embeds, and extensionless media URLs are supported.",
      "Short links for Instagram /share/, TikTok /t/, and Facebook /share/ resolve to their target pages before extraction.",
    ],
    githubUrl: tagUrl("1.0.1"),
  },
  {
    version: "1.0.0",
    date: "2026-12-28",
    title: "Videos, photos, and audio, straight to your gallery",
    summary:
      "On-device downloads for supported links, per-download format preferences, a persistent retry queue, local history, and in-app updates.",
    highlights: [
      "Download videos, photos, and audio from YouTube, Instagram, TikTok, Facebook, X (Twitter), Pinterest, Twitch clips, and direct media links.",
      "YouTube videos keep their sound: Yoink fetches the best video and m4a audio streams separately and muxes them into one MP4 on the phone.",
      "Saved downloads can be re-downloaded from History or the Queue with one tap, even after the gallery file has been deleted.",
      "Choose video, image, or audio and pick quality, audio format, and whether to keep the audio track in the download preferences sheet.",
      "Save default preferences in Settings, or leave Ask before downloading on to pick per link.",
      "Downloads run one at a time in a persistent queue with automatic retries, backoff, manual Retry, Retry all, and Clear failed actions.",
      "Local SQLite history with search, opening, sharing, and deleting, plus the Yoink album in your gallery.",
      "In-app update check and Android APK download with a launch prompt, a 24-hour Later option, Skip this version, and a full-screen block for builds too far behind.",
      "Android builds cover 64-bit ARM, 32-bit ARM, x86_64 emulators, and a universal fallback; the in-app updater picks the right file for the phone.",
    ],
    githubUrl: tagUrl("1.0.0"),
  },
];
