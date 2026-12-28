/**
 * Social links, the same person behind the app and the site. The email uses a
 * plus-tag so replies stay attributable to Yoink.
 */
export const EMAIL_LINK = {
  id: "email",
  label: "Email",
  href: "mailto:karume.dev+yoink@gmail.com",
} as const;

export const SOCIAL_LINKS = [
  { id: "x", label: "X (Twitter)", href: "https://x.com/karume_lab" },
  {
    id: "instagram",
    label: "Instagram",
    href: "https://www.instagram.com/karume_lab/",
  },
  { id: "tiktok", label: "TikTok", href: "https://www.tiktok.com/@karumelab" },
  {
    id: "linkedin",
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/daniel-karume/",
  },
  EMAIL_LINK,
] as const;
