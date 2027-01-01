/**
 * Search and share copy plus the JSON-LD graph rendered into every page.
 *
 * These strings live here instead of `constants.ts` because they are
 * crawler-facing: changing the tagline in the UI must not silently rewrite the
 * title and description a search engine has indexed.
 */
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import type { Faq } from "@/lib/faqs";
import { SOCIAL_LINKS } from "@/lib/socials";

export const SITE_TITLE =
  "Yoink - Save videos, photos and audio from supported links";

export const SITE_DESCRIPTION =
  "Yoink is a private Android downloader for YouTube, Instagram, TikTok, Facebook, X, Reddit, Pinterest, Threads, Vimeo, Twitch clips and VODs, SoundCloud, and direct media links. Save videos, photos, and audio straight to your phone. No account, no server, no ads.";

export const SITE_KEYWORDS = [
  "Yoink",
  "media downloader",
  "video downloader Android",
  "Instagram carousel downloader",
  "TikTok downloader",
  "YouTube downloader",
  "SoundCloud downloader",
  "Threads downloader",
  "Vimeo downloader",
  "Twitch VOD downloader",
  "save video to gallery",
  "audio downloader",
  "open source downloader",
  "Android",
];

export const AUTHOR = "Daniel Karume";
export const STUDIO_NAME = "Karume Labs";
export const STUDIO_URL = "https://karume.one";
export const LOCALE = "en_KE";
export const TWITTER_HANDLE = "@karume_lab";
export const OG_IMAGE_ALT =
  "Yoink and Karume Labs marks on a black card with the Yoink tagline";

export interface Breadcrumb {
  name: string;
  item: string;
}

const absolute = (path: string) => new URL(path, SITE_URL).toString();

const breadcrumbList = (breadcrumbs: Breadcrumb[]) => ({
  "@type": "BreadcrumbList",
  "@id": `${SITE_URL}/#breadcrumb`,
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
    ...breadcrumbs.map((breadcrumb, index) => ({
      "@type": "ListItem",
      position: index + 2,
      name: breadcrumb.name,
      item: absolute(breadcrumb.item),
    })),
  ],
});

export const buildStructuredData = ({
  breadcrumbs = [],
  faq = [],
}: {
  breadcrumbs?: Breadcrumb[];
  faq?: Faq[];
}) => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      inLanguage: "en",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: absolute("/logo.png"),
        width: 512,
        height: 512,
      },
      founder: { "@type": "Person", name: AUTHOR },
      parentOrganization: {
        "@type": "Organization",
        "@id": `${STUDIO_URL}/#organization`,
        name: STUDIO_NAME,
        url: STUDIO_URL,
        logo: {
          "@type": "ImageObject",
          url: absolute("/karume-labs.png"),
          width: 511,
          height: 441,
        },
      },
      sameAs: SOCIAL_LINKS.filter(({ href }) => href.startsWith("http")).map(
        ({ href }) => href,
      ),
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: SITE_NAME,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Android",
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      inLanguage: "en",
      author: { "@id": `${SITE_URL}/#organization` },
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    breadcrumbList(breadcrumbs),
    ...(faq.length > 0
      ? [
          {
            "@type": "FAQPage",
            "@id": `${SITE_URL}/#faq`,
            mainEntity: faq.map((entry) => ({
              "@type": "Question",
              name: entry.question,
              acceptedAnswer: {
                "@type": "Answer",
                text: entry.answer,
              },
            })),
          },
        ]
      : []),
  ],
});
