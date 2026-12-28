export interface Faq {
  question: string;
  answer: string;
}

// Answers written to be checkable against the app, not aspirational. Shared
// with the landing page's JSON-LD, so the FAQ rich result and the visible copy
// cannot drift apart.
export const FAQS: Faq[] = [
  {
    question: "What can Yoink download?",
    answer:
      "Videos, photo carousels, single images and audio-only files from YouTube, Instagram, TikTok, Facebook, LinkedIn, X/Twitter, Reddit, Pinterest, Threads, Snapchat, Vimeo, Twitch, SoundCloud, direct media links and general web pages. YouTube, Instagram, TikTok, X, Reddit, Twitch clips and direct links are extracted on your phone, with a generic on-device fallback for simple pages. An optional Cobalt-compatible resolver covers the rest and unlocks higher qualities.",
  },
  {
    question: "Does Yoink host or provide any media?",
    answer:
      "No. Yoink is a downloader that runs on your device. It extracts the media address from a link you give it and saves the file to your gallery. It does not host, store or serve any media, and it has no catalogue of content.",
  },
  {
    question: "Where do my downloads go?",
    answer:
      "Saved files go to the Yoink album in your phone's gallery. Yoink also keeps a local record in its History tab with search, sharing and deleting, plus a persistent Queue with retries for anything that failed.",
  },
  {
    question: "Is there an account?",
    answer:
      "No. There is no sign-up, no login, and no Yoink server between you and the link. Your queue, history, preferences and optional cookies are stored on your phone. Delete the app and they go with it.",
  },
  {
    question: "Do I need a resolver or API key?",
    answer:
      "Not for YouTube, Instagram, TikTok, X, Reddit, Twitch clips, direct links and most general pages: Yoink extracts those itself. A Cobalt-compatible resolver is optional and helps with sites like Facebook and LinkedIn, higher video qualities and audio conversion. You can leave the default URL, point it at your own Cobalt instance, or add an API key in Settings.",
  },
  {
    question: "Why does it ask for an Instagram cookie?",
    answer:
      "Instagram stories and some richer carousel or audio metadata need a logged-in session. The optional sessionid cookie is stored only on your phone and is only sent to Instagram when you download an Instagram link. You can leave it blank or clear it in Settings at any time.",
  },
  {
    question: "Is it free?",
    answer:
      "Yes. Yoink is a personal utility with no ads, no subscriptions and nothing to buy inside it. The source code is public on GitHub.",
  },
  {
    question: "Which phones does it run on?",
    answer:
      "Android, 64-bit ARM. Yoink ships as a direct APK from GitHub Releases, not from a store. The APK names Android 7.0 as its minimum. iOS is not built yet.",
  },
  {
    question: "Do you collect anything?",
    answer:
      "No analytics, no tracking, no account. Requests leave the phone only for the links you download, an optional resolver you configure, the app update check, and the small credits list. The privacy policy lists each one in plain words.",
  },
];
