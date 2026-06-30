/**
 * URL-slug generation from a human title.
 *
 * Backend requires slugs matching ^[a-z0-9]+(?:-[a-z0-9]+)*$. We lowercase,
 * keep ascii alphanumerics, and collapse every other run into a single hyphen.
 * CJK and other non-ascii characters have no ascii form, so a pure-CJK title
 * yields an empty slug — the caller then leaves the field for the user to fill
 * (we never block save on it; backend can also derive one).
 *
 * ponytail: ascii-only. Add transliteration (pinyin) only if users ask for
 * readable slugs from Chinese titles.
 */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
