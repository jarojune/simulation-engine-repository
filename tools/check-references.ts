/**
 * Checks every DOI in the bibliography (bibliography/references.ts) against Crossref: the
 * DOI must resolve, and its title, year, volume and first page must match the entry. Needs
 * network access to api.crossref.org, so it is run by hand (`pnpm check:references`) after
 * the bibliography changes, not in `pnpm verify`.
 */

import { REFERENCES, type Reference } from '../bibliography/references.js';

const UA = 'simengr-citation-check/1.0';

interface CrossrefWork {
  title?: string[];
  volume?: string;
  page?: string;
  'article-number'?: string;
  issued?: { 'date-parts'?: number[][] };
  'published-print'?: { 'date-parts'?: number[][] };
}

const words = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);

/** Share of the entry's title words that appear in Crossref's title. */
function titleMatch(ours: string, theirs: string): number {
  const t = new Set(words(theirs));
  const o = words(ours);
  return o.filter((w) => t.has(w)).length / Math.max(1, o.length);
}

async function fetchWork(doi: string): Promise<CrossrefWork> {
  let last: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
        headers: { 'User-Agent': UA },
      });
      if (res.status === 404) throw new Error('DOI not found');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return ((await res.json()) as { message: CrossrefWork }).message;
    } catch (e) {
      last = e;
      if (e instanceof Error && e.message === 'DOI not found') break;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw last;
}

const problems: string[] = [];
const entries = Object.entries(REFERENCES as Record<string, Reference>).filter(([, r]) => r.doi);

for (const [key, r] of entries) {
  try {
    const w = await fetchWork(r.doi!);
    const theirTitle = w.title?.[0] ?? '';
    const years = [w.issued, w['published-print']]
      .map((d) => d?.['date-parts']?.[0]?.[0])
      .filter((y): y is number => typeof y === 'number');
    const firstPage = (w.page ?? w['article-number'] ?? '').split('-')[0];
    const ours = (r.pages ?? '').split(/[–-]/)[0];
    const issues = [
      titleMatch(r.title, theirTitle) < 0.8 && `title "${theirTitle}"`,
      r.year !== undefined && years.length && !years.includes(r.year) && `year ${years.join('/')}`,
      w.volume && r.volume && w.volume !== r.volume && `volume ${w.volume}`,
      firstPage &&
        ours &&
        firstPage.toLowerCase() !== ours.toLowerCase() &&
        `first page ${firstPage}`,
    ].filter(Boolean);
    console.log(`${issues.length ? '✗' : '✓'} ${key} (${r.doi})`);
    if (issues.length) problems.push(`${key}: Crossref has ${issues.join(', ')}`);
  } catch (e) {
    console.log(`✗ ${key} (${r.doi})`);
    problems.push(`${key}: ${(e as Error).message}`);
  }
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`\nAll ${entries.length} DOIs match Crossref.`);
