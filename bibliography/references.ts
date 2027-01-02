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
  // ---- Textbooks (from thermo-explore at 4dedd6c, phase 3) ------------------------------------
  'newman-barkema': {
    kind: 'book',
    authors: ['M. E. J. Newman', 'G. T. Barkema'],
    year: 1999,
    title: 'Monte Carlo Methods in Statistical Physics',
    publisher: 'Oxford University Press',
  },
  'frenkel-smit': {
    kind: 'book',
    authors: ['D. Frenkel', 'B. Smit'],
    year: 2002,
    title: 'Understanding Molecular Simulation: From Algorithms to Applications',
    edition: '2nd',
    publisher: 'Academic Press',
  },
  'allen-tildesley': {
    kind: 'book',
    authors: ['M. P. Allen', 'D. J. Tildesley'],
    year: 2017,
    title: 'Computer Simulation of Liquids',
    edition: '2nd',
    publisher: 'Oxford University Press',
  },
  'leff-rex': {
    kind: 'book',
    authors: ['H. S. Leff', 'A. F. Rex'],
    editors: true,
    year: 2003,
    title: "Maxwell's Demon 2: Entropy, Classical and Quantum Information, Computing",
    publisher: 'Institute of Physics Publishing',
  },
  'maxwell-1871': {
    kind: 'book',
    authors: ['J. C. Maxwell'],
    year: 1871,
    title: 'Theory of Heat',
    publisher: 'Longmans, Green, London',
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
      'the chapters Thermal Network (ch. II.1), and Vibration Lab and Driveline, after the template engine (ch. II.7), cite have not been checked against the book',
  },
  // ---- Phase 5 engines -----------------------------------------------------------------------
  'rao-vibrations': {
    kind: 'book',
    authors: ['S. S. Rao'],
    year: 2017,
    title: 'Mechanical Vibrations',
    edition: '6th',
    publisher: 'Pearson, Hoboken',
    needsChecking:
      'the chapters Vibration Lab (ch. 2 and 3), Driveline and Torsional Modes (ch. 5 and 6) and Beam (ch. 8 and 12) cite, and the edition details, have not been checked against the book',
  },
  'tasora-chrono': {
    kind: 'article',
    authors: [
      'A. Tasora',
      'R. Serban',
      'H. Mazhar',
      'A. Pazouki',
      'D. Melanz',
      'J. Fleischmann',
      'M. Taylor',
      'H. Sugiyama',
      'D. Negrut',
    ],
    year: 2016,
    title: 'Chrono: An open source multi-physics dynamics engine',
    journal:
      'High Performance Computing in Science and Engineering, Lecture Notes in Computer Science',
    volume: '9611',
    pages: '19–49',
    doi: '10.1007/978-3-319-40361-8_2',
  },
  'hibbeler-structural': {
    kind: 'book',
    authors: ['R. C. Hibbeler'],
    year: 2018,
    title: 'Structural Analysis',
    edition: '10th',
    publisher: 'Pearson, Hoboken',
    needsChecking:
      'the chapter Beam cites (ch. 4) and the table of fixed-end moments, and the edition details, have not been checked against the book',
  },
  'newmark-1959': {
    kind: 'article',
    authors: ['N. M. Newmark'],
    year: 1959,
    title: 'A Method of Computation for Structural Dynamics',
    journal: 'Journal of the Engineering Mechanics Division',
    volume: '85',
    pages: '67–94',
    doi: '10.1061/JMCEA3.0000098',
    needsChecking:
      'the paper has not been read: Beam cites it for the method, whose average-acceleration form and energy balance its model card derives',
  },
  'timbo-ross': {
    kind: 'article',
    authors: [
      'R. Timbó',
      'R. Martins',
      'G. Bachmann',
      'F. Rangel',
      'J. Mota',
      'J. Valério',
      'T. G. Ritto',
    ],
    year: 2020,
    title: 'ROSS - Rotordynamic Open Source Software',
    journal: 'Journal of Open Source Software',
    volume: '5',
    pages: '2120',
    doi: '10.21105/joss.02120',
  },
  'stewart-trinkle': {
    kind: 'article',
    authors: ['D. E. Stewart', 'J. C. Trinkle'],
    year: 1996,
    title:
      'An implicit time-stepping scheme for rigid body dynamics with inelastic collisions and Coulomb friction',
    journal: 'International Journal for Numerical Methods in Engineering',
    volume: '39',
    pages: '2673–2691',
    doi: '10.1002/(SICI)1097-0207(19960815)39:15<2673::AID-NME972>3.0.CO;2-I',
  },
  'todini-pilati-1988': {
    kind: 'book',
    authors: ['E. Todini', 'S. Pilati'],
    year: 1988,
    title: 'A gradient algorithm for the analysis of pipe networks',
    publisher: 'Research Studies Press, Letchworth',
    note: 'In B. Coulbeck and C.-H. Orr (eds), Computer Applications in Water Supply, vol. 1, pp. 1–20.',
    needsChecking:
      'written from memory: the editors, the volume and the pages have not been checked against the book',
  },
  'rossman-epanet-2-2': {
    kind: 'book',
    authors: ['L. A. Rossman', 'H. Woo', 'M. Tryby', 'F. Shang', 'R. Janke', 'T. Haxton'],
    year: 2020,
    title: 'EPANET 2.2 User Manual',
    publisher: 'U.S. Environmental Protection Agency, Cincinnati',
    note: 'Report EPA/600/R-20/133.',
    free: true,
    needsChecking:
      'Table 3.1 and §13.2 were checked against the copy JRJune supplied (2026-12-18); the author list and §12, which Pipe Network cites for the solver, have not been',
  },
  'swamee-jain-1976': {
    kind: 'article',
    authors: ['P. K. Swamee', 'A. K. Jain'],
    year: 1976,
    title: 'Explicit equations for pipe-flow problems',
    journal: 'Journal of the Hydraulics Division, ASCE',
    volume: '102',
    pages: '657–664',
    doi: '10.1061/JYCEAJ.0004542',
    needsChecking:
      'the DOI, title, year, volume and first page match Crossref (2026-12-18); the paper itself has not been read',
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
  // ---- Statistical mechanics (from thermo-explore at 4dedd6c, phase 3) -----------------------
  'boltzmann-1877': {
    kind: 'article',
    authors: ['K. Sharp', 'F. Matschinsky'],
    year: 2015,
    title:
      'Translation of Ludwig Boltzmann’s paper “On the relationship between the second fundamental theorem of the mechanical theory of heat and probability calculations regarding the conditions for thermal equilibrium”',
    journal: 'Entropy',
    volume: '17',
    pages: '1971–2009',
    doi: '10.3390/e17041971',
    free: true,
    note: 'English translation of L. Boltzmann, Wiener Berichte 76, 373–435 (1877), where S = k ln W first appears in substance.',
  },
  'einstein-1907': {
    kind: 'article',
    authors: ['A. Einstein'],
    year: 1907,
    title: 'Die Plancksche Theorie der Strahlung und die Theorie der spezifischen Wärme',
    journal: 'Annalen der Physik',
    volume: '327',
    pages: '180–190',
    doi: '10.1002/andp.19063270110',
    note: 'Volume 22 in the old numbering.',
  },
  'ising-1925': {
    kind: 'article',
    authors: ['E. Ising'],
    year: 1925,
    title: 'Beitrag zur Theorie des Ferromagnetismus',
    journal: 'Zeitschrift für Physik',
    volume: '31',
    pages: '253–258',
    doi: '10.1007/BF02980577',
  },
  'kac-1947': {
    kind: 'article',
    authors: ['M. Kac'],
    year: 1947,
    title: 'Random walk and the theory of Brownian motion',
    journal: 'American Mathematical Monthly',
    volume: '54',
    pages: '369–391',
    doi: '10.1080/00029890.1947.11990189',
  },
  'metropolis-1953': {
    kind: 'article',
    authors: ['N. Metropolis', 'A. W. Rosenbluth', 'M. N. Rosenbluth', 'A. H. Teller', 'E. Teller'],
    year: 1953,
    title: 'Equation of state calculations by fast computing machines',
    journal: 'Journal of Chemical Physics',
    volume: '21',
    pages: '1087–1092',
    doi: '10.1063/1.1699114',
  },
  'onsager-1944': {
    kind: 'article',
    authors: ['L. Onsager'],
    year: 1944,
    title: 'Crystal statistics. I. A two-dimensional model with an order-disorder transition',
    journal: 'Physical Review',
    volume: '65',
    pages: '117–149',
    doi: '10.1103/PhysRev.65.117',
  },
  'moore-schroeder-1997': {
    kind: 'article',
    authors: ['T. A. Moore', 'D. V. Schroeder'],
    year: 1997,
    title: 'A different approach to introducing statistical mechanics',
    journal: 'American Journal of Physics',
    volume: '65',
    pages: '26–36',
    doi: '10.1119/1.18490',
  },
  // ---- Molecular dynamics and kinetic theory (from thermo-explore at 4dedd6c, phase 3) -------
  'alder-wainwright-1959': {
    kind: 'article',
    authors: ['B. J. Alder', 'T. E. Wainwright'],
    year: 1959,
    title: 'Studies in molecular dynamics. I. General method',
    journal: 'Journal of Chemical Physics',
    volume: '31',
    pages: '459–466',
    doi: '10.1063/1.1730376',
  },
  'alder-wainwright-1970': {
    kind: 'article',
    authors: ['B. J. Alder', 'T. E. Wainwright'],
    year: 1970,
    title: 'Decay of the velocity autocorrelation function',
    journal: 'Physical Review A',
    volume: '1',
    pages: '18–21',
    doi: '10.1103/PhysRevA.1.18',
  },
  'verlet-1967': {
    kind: 'article',
    authors: ['L. Verlet'],
    year: 1967,
    title:
      'Computer "experiments" on classical fluids. I. Thermodynamical properties of Lennard-Jones molecules',
    journal: 'Physical Review',
    volume: '159',
    pages: '98–103',
    doi: '10.1103/PhysRev.159.98',
  },
  'wca-1971': {
    kind: 'article',
    authors: ['J. D. Weeks', 'D. Chandler', 'H. C. Andersen'],
    year: 1971,
    title: 'Role of repulsive forces in determining the equilibrium structure of simple liquids',
    journal: 'Journal of Chemical Physics',
    volume: '54',
    pages: '5237–5247',
    doi: '10.1063/1.1674820',
  },
  'lennard-jones-1924': {
    kind: 'article',
    authors: ['J. E. Lennard-Jones'],
    year: 1924,
    title: 'On the determination of molecular fields. II. From the equation of state of a gas',
    journal: 'Proceedings of the Royal Society of London A',
    volume: '106',
    pages: '463–477',
    doi: '10.1098/rspa.1924.0082',
    note: 'Published under the name J. E. Jones.',
  },
  'maxwell-1860': {
    kind: 'article',
    authors: ['J. C. Maxwell'],
    year: 1860,
    title:
      'Illustrations of the dynamical theory of gases. Part I. On the motions and collisions of perfectly elastic spheres',
    journal: 'Philosophical Magazine',
    volume: '19',
    pages: '19–32',
    doi: '10.1080/14786446008642818',
  },
  'einstein-1905': {
    kind: 'article',
    authors: ['A. Einstein'],
    year: 1905,
    title:
      'Über die von der molekularkinetischen Theorie der Wärme geforderte Bewegung von in ruhenden Flüssigkeiten suspendierten Teilchen',
    journal: 'Annalen der Physik',
    volume: '322',
    pages: '549–560',
    doi: '10.1002/andp.19053220806',
    note: 'Volume 17 in the old numbering.',
  },
  'joule-1850': {
    kind: 'article',
    authors: ['J. P. Joule'],
    year: 1850,
    title: 'On the mechanical equivalent of heat',
    journal: 'Philosophical Transactions of the Royal Society of London',
    volume: '140',
    pages: '61–82',
    doi: '10.1098/rstl.1850.0004',
  },
  // ---- Information and thermodynamics (from thermo-explore at 4dedd6c, phase 3) --------------
  'szilard-1929': {
    kind: 'article',
    authors: ['L. Szilard'],
    year: 1929,
    title:
      'Über die Entropieverminderung in einem thermodynamischen System bei Eingriffen intelligenter Wesen',
    journal: 'Zeitschrift für Physik',
    volume: '53',
    pages: '840–856',
    doi: '10.1007/BF01341281',
    note: 'An English translation is reprinted in Leff and Rex, Maxwell’s Demon 2.',
  },
  'landauer-1961': {
    kind: 'article',
    authors: ['R. Landauer'],
    year: 1961,
    title: 'Irreversibility and heat generation in the computing process',
    journal: 'IBM Journal of Research and Development',
    volume: '5',
    pages: '183–191',
    doi: '10.1147/rd.53.0183',
  },
  'bennett-1982': {
    kind: 'article',
    authors: ['C. H. Bennett'],
    year: 1982,
    title: 'The thermodynamics of computation — a review',
    journal: 'International Journal of Theoretical Physics',
    volume: '21',
    pages: '905–940',
    doi: '10.1007/BF02084158',
  },
  // ---- Statistical mechanics (new here, phase 3) --------------------------------------------
  'yang-1952': {
    kind: 'article',
    authors: ['C. N. Yang'],
    year: 1952,
    title: 'The spontaneous magnetization of a two-dimensional Ising model',
    journal: 'Physical Review',
    volume: '85',
    pages: '808–816',
    doi: '10.1103/PhysRev.85.808',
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
