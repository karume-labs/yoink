import {
  LOCALE,
  OG_IMAGE_ALT,
  SITE_DESCRIPTION,
  SITE_TITLE,
  TWITTER_HANDLE,
} from "@/lib/seo";

export interface ShareTag {
  property?: string;
  name?: string;
  content: string;
}

interface BuildShareTagsInput {
  title: string;
  description: string;
  canonical: URL;
  image?: string;
  imageAlt?: string;
  ogType?: string;
  site: URL;
}

/** The Open Graph and Twitter tags shared by every page. */
export const buildShareTags = ({
  title,
  description,
  canonical,
  image,
  imageAlt,
  ogType = "website",
  site,
}: BuildShareTagsInput): ShareTag[] => {
  const imageUrl = new URL(image ?? "/og.png", site).toString();
  const tags: ShareTag[] = [
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical.toString() },
    { property: "og:site_name", content: site.hostname.split(".")[0] },
    { property: "og:locale", content: LOCALE },
    { property: "og:type", content: ogType },
    { property: "og:image", content: imageUrl },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: imageAlt ?? OG_IMAGE_ALT },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:site", content: TWITTER_HANDLE },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: imageUrl },
    { name: "twitter:image:alt", content: imageAlt ?? OG_IMAGE_ALT },
  ];
  return tags;
};

export { SITE_DESCRIPTION, SITE_TITLE };
