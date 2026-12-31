/** Stable, readable fragment ids for H2 and H3 headings. */

export function sectionSlug(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'section';
}

/** Returns a unique id, adding -2, -3, ... when the base slug is already used. */
export function uniqueSectionId(text: string, used: Set<string>): string {
  const base = sectionSlug(text);
  let id = base;
  let n = 2;
  while (used.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  used.add(id);
  return id;
}

export function uniqueSectionIds(labels: string[]): string[] {
  const used = new Set<string>();
  return labels.map((label) => uniqueSectionId(label, used));
}
