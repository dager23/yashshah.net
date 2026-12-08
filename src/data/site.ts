export interface ProfileLink {
  /** lowercase label, rendered in mono */
  label: string;
  href: string;
  /** false = defined but not shown anywhere yet */
  enabled: boolean;
  /** append the ↗ marker and rel=noopener */
  external?: boolean;
}

export const site = {
  name: 'Yash Shah',
  role: 'SDE 2 at NetApp',
  location: 'Bengaluru, India',
  /** one-line pitch — used in <meta description> and JSON-LD */
  tagline:
    'Software engineer at NetApp building virtualization tooling, automation ' +
    'and AI agents, with published computer-vision research behind it.',
  /** hero prose, one <p> per entry */
  intro: [
    'SDE 2 at NetApp.',
    'I build automation and AI agents for virtualization tooling — with ' +
      'published computer-vision research behind it.',
  ],
  email: 'hello@yashshah.net',
} as const;

/**
 * Every link the site knows about. `enabled: false` entries are kept here on
 * purpose so turning one on is a one-word edit:
 *   - github → add the URL and flip
 */
export const links = {
  linkedin: {
    label: 'linkedin',
    href: 'https://www.linkedin.com/in/yash-shah-139636220/',
    enabled: true,
    external: true,
  },
  resume: {
    label: 'résumé (pdf)',
    href: '/resume.pdf',
    enabled: true,
    external: true,
  },
  email: {
    label: 'email',
    href: 'mailto:hello@yashshah.net',
    enabled: true,
  },
  github: {
    label: 'github',
    href: 'https://github.com/dager23',
    enabled: true,
    external: true,
  },
} satisfies Record<string, ProfileLink>;

/** profile links shown in the hero, in order */
export const profileLinks: ProfileLink[] = [
  links.linkedin,
  links.resume,
  links.email,
  links.github,
].filter((l) => l.enabled && l.href);

/**
 * Measurement and search-console verification.
 *
 * Both are empty until the real values exist, and nothing is injected while they are —
 * the site never loads a tag it doesn't have, so local builds stay clean.
 *   - ga4: the Measurement ID from analytics.google.com, shaped "G-XXXXXXXXXX"
 *   - googleSiteVerification: the token from Search Console's "HTML tag" method
 *     (the content attribute only, not the whole tag)
 *   - bingVerification: the token from Bing Webmaster Tools, same idea
 *
 * Vercel Analytics needs nothing here: it is wired as a component in the layouts and
 * served first-party from /_vercel/insights, so it has no ID and sets no cookies.
 */
export const measurement = {
  ga4: 'G-BSDPJ8V8MQ',
  googleSiteVerification: '9CSCVOYMGxhej-QrYybxA37gHZZaoKg0Bp4X8Zq8sxA',
  bingVerification: '',
} as const;
