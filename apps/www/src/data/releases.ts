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
    version: "1.0.0",
    date: "2026-12-28",
    title: "Every link, every format, straight to your gallery",
    summary:
      "Multi-site extraction, per-download format preferences, a persistent retry queue, local history and in-app updates.",
    highlights: [
      "Download videos, photo carousels, single images and audio from YouTube, Instagram, TikTok, Facebook, LinkedIn, X/Twitter, Reddit, Pinterest and other major sites.",
      "YouTube videos keep their sound: Yoink fetches the best video and m4a audio streams separately and muxes them into one MP4 on the phone.",
      "Saved downloads can be re-downloaded from History or the Queue with one tap, even after the gallery file has been deleted.",
      "Choose video, image or audio and pick quality, audio format, carousel items and whether to keep the audio track in the download preferences sheet.",
      "Save default preferences in Settings, or leave Ask before downloading on to pick per link.",
      "On-device extraction for supported sites, with an optional Cobalt-compatible resolver for the rest and for higher qualities.",
      "Downloads run one at a time in a persistent queue with automatic retries, backoff, manual Retry, Retry all and Clear failed actions.",
      "Local SQLite history with search, opening, sharing and deleting, plus the Yoink album in your gallery.",
      "A branded start screen and welcome step with the Karume Labs mark, About credits, Karume Labs attributions for other projects, and quiet credits-at-rest cards on empty Queue and History screens.",
      "Share cards and the site carry the Yoink and Karume Labs marks.",
      "In-app update check and Android APK download with a launch prompt, a 24-hour Later option, Skip this version and a full-screen block for builds too far behind.",
    ],
    githubUrl: tagUrl("1.0.0"),
  },
];
