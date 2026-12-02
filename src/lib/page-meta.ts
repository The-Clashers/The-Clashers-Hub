import { useEffect } from 'react';

// Per-route document title and Open Graph metadata (T-M4-3, UR-05).
//
// Keeps the browser tab title, meta description, and Open Graph / Twitter
// Card tags aligned with the active route so every shareable URL carries a
// descriptive title and summary as the visitor navigates or after live
// clan/player data resolves.

export const SITE_NAME = 'The Clashers Hub';

export const DEFAULT_DESCRIPTION =
  'Live Clash of Clans clan and player analytics: rushed analysis, donation balance flags, war impact, and side-by-side compare with no account required.';

export interface PageMetaInput {
  /** Page-specific title without the site suffix; omit on the home route. */
  title?: string;
  /** Short plain-language summary for meta description and OG description. */
  description?: string;
}

export interface ResolvedPageMeta {
  title: string;
  description: string;
}

/** Formats a page title with the site name suffix, avoiding duplicate
 * suffixes when the title is omitted or already matches the site name. */
export function formatPageTitle(title?: string): string {
  const trimmed = title?.trim() ?? '';
  if (trimmed.length === 0 || trimmed === SITE_NAME) {
    return SITE_NAME;
  }
  return `${trimmed} | ${SITE_NAME}`;
}

/** Resolves the final title and description pair for a route. */
export function resolvePageMeta(input: PageMetaInput): ResolvedPageMeta {
  const description = input.description?.trim() || DEFAULT_DESCRIPTION;
  return {
    title: formatPageTitle(input.title),
    description,
  };
}

function setMetaContent(selector: string, attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let tag = document.head.querySelector<HTMLMetaElement>(selector);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

/** Applies the resolved page metadata to document.title and the head meta
 * tags. Safe to call in non-DOM test environments (no-op without document). */
export function applyPageMeta(input: PageMetaInput): ResolvedPageMeta {
  const resolved = resolvePageMeta(input);
  if (typeof document === 'undefined') {
    return resolved;
  }

  document.title = resolved.title;
  setMetaContent('meta[name="description"]', 'name', 'description', resolved.description);
  setMetaContent('meta[property="og:title"]', 'property', 'og:title', resolved.title);
  setMetaContent('meta[property="og:description"]', 'property', 'og:description', resolved.description);
  setMetaContent('meta[name="twitter:title"]', 'name', 'twitter:title', resolved.title);
  setMetaContent('meta[name="twitter:description"]', 'name', 'twitter:description', resolved.description);

  if (typeof window !== 'undefined' && window.location?.href) {
    setMetaContent('meta[property="og:url"]', 'property', 'og:url', window.location.href);
  }

  return resolved;
}

/** Syncs document title and Open Graph tags whenever the route or loaded
 * entity identity changes. */
export function usePageMeta(input: PageMetaInput): void {
  const { title, description } = input;
  useEffect(() => {
    applyPageMeta({ title, description });
  }, [title, description]);
}
