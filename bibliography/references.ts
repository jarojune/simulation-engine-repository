/**
 * The shared bibliography that engine manifests (`references`) and model cards cite by key
 * (concept.md, "Admission criteria"; phase 2 plan, P2-D9).
 *
 * Same format and helpers as thermo-explore's `apps/site/src/references.ts`. The entries marked
 * as from thermo-explore are copied unchanged from it at d6d551c.
 * `pnpm check:bibliography` (in `pnpm verify`) checks that every key an engine cites is here,
 * that each engine cites at least two, and that every entry here is cited by some engine.
 *
 * Same format, plus one field: `needsChecking` marks what has not yet been checked against the
 * source (ADR 0018).
 *
 * Articles carry a DOI. `pnpm check:references` checks every DOI against Crossref (title,
 * year, volume and first page); run it after adding or editing an entry. It needs network
 * access to api.crossref.org, which this repository's cloud sessions cannot reach, so it is
 * not part of `pnpm verify` and is run by hand.
 */

export interface Reference {
  kind: 'article' | 'book' | 'web';
  /** As printed: initials first, e.g. 'D. V. Schroeder'. */
  authors: readonly string[];
  /** Editors instead of authors (edited books, handbooks, web databases). */
  editors?: boolean;
  /** Omitted for continuously updated web resources. */
  year?: number;
  title: string;
  /** Articles: journal, volume and pages (or article number). */
  journal?: string;
  volume?: string;
  pages?: string;
  /** Books: publisher (with place for older works) and edition. */
  publisher?: string;
  edition?: string;
  doi?: string;
  url?: string;
  /** Free to read online (open access, or the publisher's free edition). */
  free?: boolean;
  /** Shown after the citation: translations, reprints. */
  note?: string;
  /**
   * What has not yet been checked against the source, such as the chapters the engines cite
   * from a book nobody has had at hand. Not in thermo-explore's format. The gallery shows it
   * with the reference, and `pnpm check:bibliography` lists every entry that has it. Remove it
   * once the entry is checked.
   */
  needsChecking?: string;
}

export const REFERENCES = {
  // ---- Textbooks (from thermo-explore at d6d551c) -------------------------------------------
  schroeder: {
    kind: 'book',
    authors: ['D. V. Schroeder'],
    year: 2000,
    title: 'An Introduction to Thermal Physics',
    publisher: 'Addison Wesley Longman',
    note: 'Reissued by Oxford University Press, 2021.',
  },
  callen: {
    kind: 'book',
    authors: ['H. B. Callen'],
    year: 1985,
    title: 'Thermodynamics and an Introduction to Thermostatistics',
    edition: '2nd',
    publisher: 'Wiley',
  },
  incropera: {
    kind: 'book',
    authors: ['T. L. Bergman', 'A. S. Lavine', 'F. P. Incropera', 'D. P. DeWitt'],
    year: 2011,
    title: 'Fundamentals of Heat and Mass Transfer',
    edition: '7th',
    publisher: 'Wiley',
  },
  lienhard: {
    kind: 'book',
    authors: ['J. H. Lienhard IV', 'J. H. Lienhard V'],
    year: 2019,
    title: 'A Heat Transfer Textbook',
    edition: '5th',
    publisher: 'Dover',
    url: 'https://ahtt.mit.edu',
    free: true,
  },
  'kondepudi-prigogine': {
    kind: 'book',
    authors: ['D. Kondepudi', 'I. Prigogine'],
    year: 2015,
    title: 'Modern Thermodynamics: From Heat Engines to Dissipative Structures',
    edition: '2nd',
    publisher: 'Wiley',
  },
  crc: {
    kind: 'book',
    authors: ['J. R. Rumble'],
    editors: true,
    year: 2023,
    title: 'CRC Handbook of Chemistry and Physics',
    edition: '104th',
    publisher: 'CRC Press',
  },
  // ---- Numerical methods (new here) ---------------------------------------------------------
  patankar: {
    kind: 'book',
    authors: ['S. V. Patankar'],
    year: 1980,
    title: 'Numerical Heat Transfer and Fluid Flow',
    publisher: 'Hemisphere, Washington',
    needsChecking: 'the chapter Heat Grid cites (ch. 4) has not been checked against the book',
  },
  'hairer-norsett-wanner': {
    kind: 'book',
    authors: ['E. Hairer', 'S. P. Nørsett', 'G. Wanner'],
    year: 1993,
    title: 'Solving Ordinary Differential Equations I: Nonstiff Problems',
    edition: '2nd',
    publisher: 'Springer, Berlin',
    needsChecking:
      'the chapter Thermal Network cites (ch. II.1) has not been checked against the book',
  },
  // ---- Historical sources (from thermo-explore at d6d551c) ----------------------------------
  'fourier-1822': {
    kind: 'book',
    authors: ['J. Fourier'],
    year: 1822,
    title: 'Théorie analytique de la chaleur',
    publisher: 'Firmin Didot, Paris',
    note: 'English translation: A. Freeman, The Analytical Theory of Heat, Cambridge University Press, 1878.',
  },
  'newton-1701': {
    kind: 'article',
    authors: ['I. Newton'],
    year: 1701,
    title: 'Scala graduum caloris',
    journal: 'Philosophical Transactions of the Royal Society of London',
    volume: '22',
    pages: '824–829',
    doi: '10.1098/rstl.1700.0082',
    note: 'Published anonymously.',
  },
  'clausius-1865': {
    kind: 'article',
    authors: ['R. Clausius'],
    year: 1865,
    title:
      'Ueber verschiedene für die Anwendung bequeme Formen der Hauptgleichungen der mechanischen Wärmetheorie',
    journal: 'Annalen der Physik',
    volume: '201',
    pages: '353–400',
    doi: '10.1002/andp.18652010702',
  },
} satisfies Record<string, Reference>;

export type ReferenceKey = keyof typeof REFERENCES;
export const REFERENCE_KEYS = Object.keys(REFERENCES) as ReferenceKey[];

export function getReference(key: string): Reference | undefined {
  return (REFERENCES as Record<string, Reference>)[key];
}

const joinNames = (names: readonly string[]) =>
  names.length <= 2
    ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Author list as cited: up to four names, then "et al.". */
export function formatAuthors(r: Reference): string {
  const names = r.authors.length > 4 ? `${r.authors[0]} et al.` : joinNames(r.authors);
  return r.editors ? `${names} (${r.authors.length > 1 ? 'eds' : 'ed.'})` : names;
}

/** Everything after the title: journal details, or edition and publisher. */
export function formatSource(r: Reference): string {
  if (r.kind === 'article') {
    const vol = r.volume ? ` ${r.volume}` : '';
    const pages = r.pages ? `, ${r.pages}` : '';
    return `${r.journal}${vol}${pages}`;
  }
  return [r.edition && `${r.edition} ed.`, r.publisher].filter(Boolean).join(', ');
}

export const doiUrl = (doi: string) => `https://doi.org/${doi}`;
