import { describe, expect, test } from "bun:test";
import { buildShareTags, type ShareTag } from "@/lib/sharePreview";

const tagContent = (tags: ShareTag[], key: string) =>
  tags.find((tag) => tag.property === key || tag.name === key)?.content;

describe("buildShareTags", () => {
  const base = {
    title: "Yoink - Every link. Every format. Yours to keep.",
    description: "A private Android downloader.",
    canonical: new URL("https://yoink.karume.one/"),
    site: new URL("https://yoink.karume.one"),
  };

  test("uses the brand card and canonical URL by default", () => {
    const tags = buildShareTags(base);
    expect(tagContent(tags, "og:url")).toBe("https://yoink.karume.one/");
    expect(tagContent(tags, "og:site_name")).toBe("yoink");
    expect(tagContent(tags, "og:image")).toBe(
      "https://yoink.karume.one/og.png",
    );
    expect(tagContent(tags, "og:image:width")).toBe("1200");
    expect(tagContent(tags, "og:image:height")).toBe("630");
    expect(tagContent(tags, "twitter:card")).toBe("summary_large_image");
  });

  test("honours a page-specific image and alt text", () => {
    const tags = buildShareTags({
      ...base,
      image: "/twitter.png",
      imageAlt: "Yoink and Karume Labs marks",
      ogType: "article",
    });
    expect(tagContent(tags, "og:image")).toBe(
      "https://yoink.karume.one/twitter.png",
    );
    expect(tagContent(tags, "og:image:alt")).toBe(
      "Yoink and Karume Labs marks",
    );
    expect(tagContent(tags, "twitter:image")).toBe(
      "https://yoink.karume.one/twitter.png",
    );
    expect(tagContent(tags, "og:type")).toBe("article");
  });
});
