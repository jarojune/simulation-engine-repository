/**
 * EPANET `.inp` files and Pipe Network's JSON networks, both ways (phase 5, step 5; P5-D10).
 * Dev-only: tools/references/pipe-network-epanet.ts uses it to convert EPANET's example networks
 * into stage-1 networks for the tests, and to write any network back out as `.inp` for
 * OWA-EPANET. It is not the published `.inp` reader, which waits until a host asks for one
 * (P5-D10): it reads only what the stage-1 conversion needs and refuses the rest.
 *
 * Units follow EPANET's own conversion factors (`types.h`), so the network written back is the
 * one EPANET read, to rounding: US flows reach SI through cubic feet per second (448.831 gpm,
 * 0.028317 m³), lengths through 0.3048 m a foot.
 */

/** As Pipe Network's model (engines/pipe-network/src/pipe-network.ts), kept apart so this tool needs no engine. */
export interface InpNetwork {
  headLoss: 'hazen-williams' | 'darcy-weisbach' | 'chezy-manning';
  viscosity?: number;
  junctions: { id: string; elevation: number; demand: number; x?: number; y?: number }[];
  reservoirs: { id: string; head: number; x?: number; y?: number }[];
  pipes: {
    id: string;
    from: string;
    to: string;
    length: number;
    diameter: number;
    roughness: number;
    minorLoss?: number;
  }[];
}

/** EPANET's conversion factors (OWA-EPANET 2.2 `types.h`). */
const M_PER_FT = 0.3048;
const M3_PER_FT3 = 0.028317;
const CFS_PER: Record<string, number> = {
  CFS: 1,
  GPM: 1 / 448.831,
  MGD: 1 / 0.64632,
  IMGD: 1 / 0.5382,
  AFD: 1 / 1.9837,
  LPS: 1 / 28.317,
  LPM: 1 / 1699.0,
  MLD: 1 / 2.4466,
  CMH: 1 / 101.94,
  CMD: 1 / 2446.6,
};
const US_UNITS = new Set(['CFS', 'GPM', 'MGD', 'IMGD', 'AFD']);
/** EPANET's default kinematic viscosity, 1.1e-5 ft²/s, in m²/s. */
const VISCOSITY = 1.1e-5 * M_PER_FT * M_PER_FT;

type Rows = Map<string, string[][]>;

/** The sections of an `.inp` file, each a list of rows of tokens, comments removed. */
export function parseInp(text: string): Rows {
  const rows: Rows = new Map();
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    const m = /^\[([A-Z_]+)\]$/i.exec(line);
    if (m) {
      section = m[1]!.toUpperCase();
      if (!rows.has(section)) rows.set(section, []);
      continue;
    }
    rows.get(section)?.push(line.split(/\s+/));
  }
  return rows;
}

function options(rows: Rows): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows.get('OPTIONS') ?? []) {
    // Option names may be two words ("Demand Multiplier", "Specific Gravity").
    const two = `${r[0]} ${r[1] ?? ''}`.toUpperCase();
    if (['DEMAND MULTIPLIER', 'SPECIFIC GRAVITY', 'EMITTER EXPONENT'].includes(two))
      out.set(two, r[2] ?? '');
    else out.set(r[0]!.toUpperCase(), r[1] ?? '');
  }
  return out;
}

const num = (s: string | undefined, what: string): number => {
  const v = Number(s);
  if (s === undefined || !Number.isFinite(v)) throw new Error(`${what}: "${s}" is not a number`);
  return v;
};

/**
 * Converts an EPANET network to a stage-1 network (P5-D10): what stage 1 cannot model is
 * replaced or removed by fixed rules, and every change is listed, one sentence each.
 *
 * - A tank becomes a reservoir at its elevation plus its initial level.
 * - A pump that starts closed is removed. A pump that runs is removed, and its delivery node
 *   becomes a reservoir at the suction head plus the pump's design head: the head of a
 *   one-point curve, or the middle point of a three-point curve. The suction head is the
 *   suction node's own, if it is a reservoir or tank, or else that of the reservoir or tank
 *   joined to it by a pipe, ignoring that pipe's loss. The delivery node must draw no demand.
 * - A pipe that starts closed is removed; a check valve becomes an open pipe.
 * - Junctions and reservoirs no longer joined to any reservoir by pipes are removed.
 * - Demands are the base demands, without patterns; controls, rules, quality, energy and
 *   times are dropped. Valves and emitters are refused.
 * - Units become SI by EPANET's own factors.
 */
export function stageOne(text: string): { network: InpNetwork; changes: string[] } {
  const rows = parseInp(text);
  const changes: string[] = [];
  const opt = options(rows);
  const units = (opt.get('UNITS') ?? 'GPM').toUpperCase();
  if (!(units in CFS_PER)) throw new Error(`flow units "${units}" are not known`);
  const us = US_UNITS.has(units);
  const len = (v: number) => (us ? v * M_PER_FT : v); // ft or m → m
  const flow = (v: number) => v * CFS_PER[units]! * M3_PER_FT3; // → cfs → m³/s
  const diam = (v: number) => (us ? (v / 12) * M_PER_FT : v / 1000); // in or mm → m
  const form = (opt.get('HEADLOSS') ?? 'H-W').toUpperCase();
  const headLoss =
    form === 'H-W' ? 'hazen-williams' : form === 'D-W' ? 'darcy-weisbach' : 'chezy-manning';
  const rough = (v: number) =>
    headLoss === 'darcy-weisbach' ? (us ? (v / 1000) * M_PER_FT : v / 1000) : v; // millifeet or mm → m

  for (const s of ['VALVES', 'EMITTERS', 'DEMANDS'])
    if (rows.get(s)?.length) throw new Error(`[${s}] is not empty; stage 1 cannot convert it`);
  const mult = num(opt.get('DEMAND MULTIPLIER') ?? '1', 'Demand Multiplier');
  if (mult !== 1) throw new Error(`Demand Multiplier ${mult}: give the base demands instead`);
  const visc = opt.get('VISCOSITY');
  const viscosity =
    headLoss === 'darcy-weisbach' && visc !== undefined && num(visc, 'Viscosity') !== 1
      ? num(visc, 'Viscosity') * VISCOSITY
      : undefined;

  const coords = new Map<string, { x: number; y: number }>();
  for (const r of rows.get('COORDINATES') ?? [])
    coords.set(r[0]!, { x: num(r[1], `${r[0]} x`), y: num(r[2], `${r[0]} y`) });
  const at = (id: string) => coords.get(id) ?? {};

  type J = InpNetwork['junctions'][number];
  type R = InpNetwork['reservoirs'][number];
  const junctions = new Map<string, J>();
  const reservoirs = new Map<string, R>();
  for (const r of rows.get('JUNCTIONS') ?? [])
    junctions.set(r[0]!, {
      id: r[0]!,
      elevation: len(num(r[1], `junction ${r[0]} elevation`)),
      demand: flow(num(r[2] ?? '0', `junction ${r[0]} demand`)),
      ...at(r[0]!),
    });
  for (const r of rows.get('RESERVOIRS') ?? [])
    reservoirs.set(r[0]!, {
      id: r[0]!,
      head: len(num(r[1], `reservoir ${r[0]} head`)),
      ...at(r[0]!),
    });
  for (const r of rows.get('TANKS') ?? []) {
    const head = len(num(r[1], `tank ${r[0]} elevation`) + num(r[2], `tank ${r[0]} level`));
    reservoirs.set(r[0]!, { id: r[0]!, head, ...at(r[0]!) });
    changes.push(
      `Tank ${r[0]} is a reservoir at its elevation plus its initial level, ${round(head)} m.`,
    );
  }
  if ((rows.get('PATTERNS') ?? []).length)
    changes.push('Demands are the base demands: patterns are dropped.');
  const dropped = ['CONTROLS', 'RULES', 'QUALITY', 'SOURCES', 'REACTIONS', 'ENERGY', 'MIXING']
    .filter((s) => rows.get(s)?.length)
    .map((s) => s.toLowerCase());
  if (dropped.length) changes.push(`Dropped: ${dropped.join(', ')}.`);
  changes.push(
    us
      ? `Units: ${units} and US customary to SI, by EPANET's factors (0.3048 m a foot, 0.028317 m³ a cubic foot).`
      : `Units: ${units} to m³/s, by EPANET's factors.`,
  );

  const status = new Map<string, string>();
  for (const r of rows.get('STATUS') ?? []) status.set(r[0]!, r[1]!.toUpperCase());

  type P = InpNetwork['pipes'][number];
  const pipes: P[] = [];
  for (const r of rows.get('PIPES') ?? []) {
    const id = r[0]!;
    const st = (status.get(id) ?? r[7] ?? 'OPEN').toUpperCase();
    if (st === 'CLOSED') {
      changes.push(`Pipe ${id} starts closed: removed.`);
      continue;
    }
    if (st === 'CV') changes.push(`Pipe ${id} is a check valve: an open pipe.`);
    const minor = num(r[6] ?? '0', `pipe ${id} minor loss`);
    pipes.push({
      id,
      from: r[1]!,
      to: r[2]!,
      length: len(num(r[3], `pipe ${id} length`)),
      diameter: diam(num(r[4], `pipe ${id} diameter`)),
      roughness: rough(num(r[5], `pipe ${id} roughness`)),
      ...(minor > 0 && { minorLoss: minor }),
    });
  }

  const curves = new Map<string, [number, number][]>();
  for (const r of rows.get('CURVES') ?? []) {
    const c = curves.get(r[0]!) ?? [];
    c.push([num(r[1], `curve ${r[0]}`), num(r[2], `curve ${r[0]}`)]);
    curves.set(r[0]!, c);
  }
  for (const r of rows.get('PUMPS') ?? []) {
    const [id, from, to] = [r[0]!, r[1]!, r[2]!];
    if ((status.get(id) ?? 'OPEN') === 'CLOSED') {
      changes.push(`Pump ${id} starts closed: removed.`);
      continue;
    }
    const k = r.findIndex((t) => t.toUpperCase() === 'HEAD');
    const curve = k >= 0 ? curves.get(r[k + 1]!) : undefined;
    if (!curve || (curve.length !== 1 && curve.length !== 3))
      throw new Error(`pump ${id}: only one- or three-point head curves are converted`);
    const design = len(curve[curve.length === 1 ? 0 : 1]![1]);
    let suction = reservoirs.get(from)?.head;
    let via = '';
    if (suction === undefined) {
      const feed = pipes.find(
        (p) =>
          (p.from === from && reservoirs.has(p.to)) || (p.to === from && reservoirs.has(p.from)),
      );
      if (!feed) throw new Error(`pump ${id}: its suction node ${from} has no fixed head`);
      const src = feed.from === from ? feed.to : feed.from;
      suction = reservoirs.get(src)!.head;
      via = ` (from ${src}, through pipe ${feed.id})`;
    }
    const j = junctions.get(to);
    if (!j) throw new Error(`pump ${id}: its delivery node ${to} is not a junction`);
    if (j.demand !== 0) throw new Error(`pump ${id}: its delivery node ${to} draws a demand`);
    junctions.delete(to);
    const head = suction + design;
    reservoirs.set(to, { id: to, head, ...at(to) });
    changes.push(
      `Pump ${id} is removed; its delivery node ${to} is a reservoir at the suction head${via} plus the pump's design head, ${round(head)} m.`,
    );
  }

  // Keep only what pipes join to a reservoir.
  const reached = new Set<string>(reservoirs.keys());
  for (let grew = true; grew;) {
    grew = false;
    for (const p of pipes) {
      const a = reached.has(p.from);
      const b = reached.has(p.to);
      if (a !== b && (junctions.has(p.from) || junctions.has(p.to))) {
        reached.add(a ? p.to : p.from);
        grew = true;
      }
    }
  }
  for (const id of [...junctions.keys()])
    if (!reached.has(id)) {
      junctions.delete(id);
      changes.push(`Junction ${id} is no longer joined to a reservoir: removed.`);
    }
  const kept = pipes.filter((p) => {
    const ok =
      (junctions.has(p.from) || reservoirs.has(p.from)) &&
      (junctions.has(p.to) || reservoirs.has(p.to));
    if (!ok) changes.push(`Pipe ${p.id} lost an end node: removed.`);
    return ok;
  });
  for (const id of [...reservoirs.keys()])
    if (!kept.some((p) => p.from === id || p.to === id)) {
      reservoirs.delete(id);
      changes.push(`Reservoir ${id} is joined to no pipe: removed.`);
    }

  return {
    network: {
      headLoss,
      ...(viscosity !== undefined && { viscosity }),
      junctions: [...junctions.values()],
      reservoirs: [...reservoirs.values()],
      pipes: kept,
    },
    changes,
  };
}

const round = (x: number) => +x.toPrecision(6);
const g = (x: number) => String(x); // shortest round-trip decimal: EPANET's atof reads it exactly

/**
 * The network as an EPANET `.inp` file in SI (flows in L/s, lengths and heads in m, diameters
 * in mm), with the demand multiplier and the first reservoir's head shift applied as Pipe
 * Network's inputs apply them. No patterns, controls or tanks: one steady solve.
 */
export function writeInp(
  net: InpNetwork,
  inputs: { demandMultiplier?: number; headShift?: number } = {},
): string {
  const out: string[] = ['[TITLE]', 'Written by tools/references/pipe-network-inp.ts', ''];
  out.push('[JUNCTIONS]');
  for (const j of net.junctions) out.push(`${j.id} ${g(j.elevation)} ${g(j.demand * 1000)}`);
  out.push('', '[RESERVOIRS]');
  net.reservoirs.forEach((r, k) =>
    out.push(`${r.id} ${g(k === 0 ? r.head + (inputs.headShift ?? 0) : r.head)}`),
  );
  out.push('', '[PIPES]');
  for (const p of net.pipes) {
    const rough = net.headLoss === 'darcy-weisbach' ? p.roughness * 1000 : p.roughness;
    out.push(
      `${p.id} ${p.from} ${p.to} ${g(p.length)} ${g(p.diameter * 1000)} ${g(rough)} ${g(p.minorLoss ?? 0)} Open`,
    );
  }
  out.push('', '[OPTIONS]', 'Units LPS');
  out.push(
    `Headloss ${net.headLoss === 'hazen-williams' ? 'H-W' : net.headLoss === 'darcy-weisbach' ? 'D-W' : 'C-M'}`,
  );
  if (net.viscosity !== undefined) out.push(`Viscosity ${g(net.viscosity / VISCOSITY)}`);
  out.push(`Demand Multiplier ${g(inputs.demandMultiplier ?? 1)}`);
  out.push('Unbalanced Continue', '', '[TIMES]', 'Duration 0', '', '[END]', '');
  return out.join('\n');
}
