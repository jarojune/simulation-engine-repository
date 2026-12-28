/**
 * Pipe Network: steady-state hydraulics of a water network of junctions, fixed-head reservoirs
 * and full pipes, as EPANET computes it. Stage 1 of the EPANET port (docs/phase-5-plan.md,
 * step 5; docs/exploration-epanet.md).
 *
 * The network is the structured model (ADR 0027): junctions with an elevation and a demand,
 * reservoirs with a fixed head, and pipes with a length, a diameter, a roughness and an
 * optional minor-loss coefficient, all under one head-loss law (Hazen–Williams, Darcy–Weisbach
 * or Chezy–Manning). The unknowns are the head at every junction and the flow in every pipe:
 *
 *   H_from − H_to = h(Q)              for every pipe (energy),
 *   Σ Q_in − Σ Q_out = d              at every junction (continuity).
 *
 * **The solve** is EPANET's global gradient algorithm (Todini and Pilati 1988), as OWA-EPANET
 * 2.2 implements it (`hydsolver.c`, `hydcoeffs.c`): Newton's method on the two sets of
 * equations, with the flows eliminated, so each iteration solves one symmetric positive
 * definite system for the junction heads, A H = F, with A_ii = Σ 1/h′ over the pipes at junction
 * i and A_ij = −1/h′ for each pipe joining i and j. The system is factored by the kernel's sparse
 * Cholesky (step 3), ordered by minimum degree once, in `init`. The head-loss laws and their
 * gradients are `@simengr/equations/models/head-loss` (step 4), with EPANET's coefficients and
 * unit conversions, and EPANET's two departures from them: below a gradient of RQTOL a power
 * law is replaced by a straight line through zero (so a pipe with no flow still has a finite
 * resistance), and flows start at 1 ft/s in every pipe. With the same equations, the same start
 * and the same iteration, this engine and OWA-EPANET agree to rounding (the claim
 * `pipe-network/epanet`).
 *
 * **Stopping.** The solve stops when the largest head imbalance of any pipe,
 * |H_from − H_to − h(Q)|, is at most `tol` times the network's head range (the highest head less
 * the lowest): the ledger `head-balance`, of class `solver` (ADR 0028). The flows balance at
 * every junction to rounding after any iteration, as the algorithm guarantees: the ledger
 * `flow-balance`, of class `rounding`, relative to the flows plus the flow a rounding of the
 * heads drives through the pipes. (In a pipe with no flow, a power law's gradient vanishes and
 * EPANET's straight line makes 1/h′ about 10⁶ m²/s, so that flow is not small.) The solve also
 * iterates until the flow balance holds, which matters after an input change. After 200
 * iterations it stops and reports `not-converged`.
 *
 * **The datum.** The solve works with heads measured from the first reservoir's head. EPANET
 * works with the heads themselves; the solution is the same, but when almost no water flows the
 * heads differ by less than rounding of their own size (1.4e-14 m at 80 m) can carry.
 *
 * **A step** (P5-D7) solves the equilibrium for the current inputs, starting from the last
 * solution, and advances time by a nominal hour that only labels the step. The inputs are a
 * demand multiplier applied to every junction and a shift of the first reservoir's head. With
 * the inputs unchanged a step finds the balances already closed and changes nothing.
 */

import {
  type Diagnostic,
  type EngineV2,
  type ParamSchema,
  type SparseCholesky,
  StateReader,
  createSparseCholesky,
  envelopeDiagnostics,
  exact,
  packState,
} from '@simengr/kernel';
import {
  EPANET_M3_PER_FT3,
  EPANET_M_PER_FT,
  EPANET_VISCOSITY,
  HAZEN_WILLIAMS_EXPONENT,
  chezyManningResistance,
  darcyWeisbachHeadLoss,
  darcyWeisbachHeadLossGradient,
  darcyWeisbachResistance,
  hazenWilliamsResistance,
  minorLossResistance,
  powerLawHeadLossGradient,
} from '@simengr/equations/models/head-loss';
import { MANIFEST, ROUGHNESS_ENVELOPE, VISCOSITY_ENVELOPE } from './manifest.js';
import type { HeadLossLaw, Network } from './network.js';

export { MANIFEST } from './manifest.js';
export type { HeadLossLaw, Junction, Network, Pipe, Reservoir } from './network.js';

// --- Params, inputs, state --------------------------------------------------------------------

export interface PipeNetworkParams extends Record<string, number> {
  /** Convergence tolerance: the largest balance residual allowed, relative to its scale. */
  tol: number;
  /**
   * The pressure head below which `diagnostics` warns `low-pressure`, m; 0 turns the warning off.
   * It changes nothing in the solve: demands are met whatever the pressure.
   */
  servicePressure: number;
}

export interface PipeNetworkInputs extends Record<string, number> {
  /** Multiplies every junction's demand. */
  demandMultiplier: number;
  /** Added to the head of the first reservoir in the model, m. */
  headShift: number;
}

export interface PipeNetworkObservables extends Record<string, number> {
  t: number;
  /** Total demand, the multiplier times the sum of the junctions' demands, m³/s. */
  demand: number;
  /** Total net outflow of the reservoirs, m³/s: the demand, once the flows balance. */
  supply: number;
  /** Largest flow imbalance at any junction, m³/s. */
  flowImbalance: number;
  /** Sum of |Q| over the pipes, m³/s. */
  flowScale: number;
  /**
   * The flow ledger's scale, m³/s: Σ|Q| plus 2 max|H| Σ 1/h′, H measured from the datum: the flow
   * that a rounding of the heads drives through the pipes.
   */
  flowRounding: number;
  /** Largest |H_from − H_to − h(Q)| over the pipes, m. */
  headImbalance: number;
  /** Highest head less the lowest, over every node, m: the head ledger's scale. */
  headRange: number;
  /** Newton iterations the last solve took (0 when the balances already held). */
  iterations: number;
  /**
   * The largest flow correction of the last iteration, m³/s (EPANET's MAXFLOWCHANGE). The error
   * left in any flow is within twice this, plus rounding (the claim `flow-accuracy`).
   */
  maxFlowChange: number;
  /** Lowest pressure head at any junction, m. */
  minPressure: number;
}

/** EPANET's limit on Newton iterations (`MAXITER`, input1.c). */
export const MAX_ITERATIONS = 200;
/**
 * EPANET's low-flow resistance tolerance, `RQTOL` = 10⁻⁷ ft/(ft³/s), in s/m²: below this head-loss
 * gradient a power law becomes the line h = RQTOL × Q.
 */
export const RQTOL = (1e-7 * EPANET_M_PER_FT) / EPANET_M3_PER_FT3;
/** The nominal timestep that labels a step (P5-D7): EPANET's default hydraulic step, s. */
export const NOMINAL_STEP = 3600;

const LAW_HW = 0;
const LAW_DW = 1;
const LAW_CM = 2;

export interface PipeNetworkState {
  readonly model: Network;
  /** Junctions, reservoirs and pipes. Node k < nj is a junction, k ≥ nj reservoir k − nj. */
  readonly nj: number;
  readonly nr: number;
  readonly np: number;
  readonly law: number;
  /** The head-loss law's flow exponent: 1.852 (Hazen–Williams) or 2. */
  readonly exponent: number;
  readonly viscosity: number;
  // Pipes
  readonly from: Int32Array;
  readonly to: Int32Array;
  /** Index into the solver's `offDiag` for a pipe joining two junctions, else −1. */
  readonly offIndex: Int32Array;
  readonly resistance: Float64Array;
  readonly minor: Float64Array;
  readonly diameter: Float64Array;
  readonly roughness: Float64Array;
  /** Head loss h(Q) at the current flow, m, signed with Q. */
  readonly headLoss: Float64Array;
  /** 1/h′(Q), the GGA's P. */
  readonly p: Float64Array;
  /** h(Q)/h′(Q), the GGA's Y. */
  readonly y: Float64Array;
  readonly flows: Float64Array;
  /** |ΔQ| of each pipe in the last iteration, m³/s: Newton's last correction. */
  readonly flowChange: Float64Array;
  // Junctions
  readonly elevation: Float64Array;
  readonly baseDemand: Float64Array;
  readonly heads: Float64Array;
  readonly pressures: Float64Array;
  /** Inflow less outflow less demand at each junction, m³/s: the result `imbalances`. */
  readonly excess: Float64Array;
  readonly rhs: Float64Array;
  /** |ΔH| of each junction in the last iteration, m. */
  readonly headChange: Float64Array;
  /** Scratch for `continuityCorrectionEstimate`, one entry a junction. */
  readonly floorWork: Float64Array;
  // Reservoirs
  readonly baseHead: Float64Array;
  readonly reservoirHead: Float64Array;
  /**
   * The head the solve measures from, m: the first reservoir's, shift included. Heads relative
   * to it keep their digits when almost no water flows and every head is close to it.
   */
  datum: number;
  /** Junction heads less the datum, m: what the solve works with. `heads` adds the datum. */
  readonly relHeads: Float64Array;
  /** Reservoir heads less the datum, m; the first is always 0. */
  readonly relReservoirHead: Float64Array;
  readonly outflows: Float64Array;
  /** The sparse factorisation of the head system; null for a network with no junction. */
  readonly solver: SparseCholesky | null;
  readonly out: Readonly<Record<string, Float64Array>>;
  /** Where each node is drawn, for the snapshot alone: the model's coordinates, or a circle. */
  readonly nodeX: Float64Array;
  readonly nodeY: Float64Array;
  // Inputs in effect
  demandMultiplier: number;
  headShift: number;
  // The last solve
  t: number;
  iterations: number;
  /** 1 when the last solve met the tolerance, 0 when it stopped at the limit, −1 when singular. */
  status: number;
  flowImbalance: number;
  flowScale: number;
  flowRounding: number;
  headImbalance: number;
  headRange: number;
  /**
   * The continuity correction estimate of the last solve, m (`continuityCorrectionEstimate`).
   * NaN when it is unavailable: the solve did not converge, or the estimate failed.
   */
  headCorrection: number;
  /** The demand multiplier and head shift `headCorrection` was computed at. */
  correctionInputs: [number, number];
  supply: number;
  minPressure: number;
}

export const params: ParamSchema<PipeNetworkParams> = {
  tol: {
    key: 'tol',
    min: 1e-12,
    max: 1e-6,
    default: 1e-10,
    scale: 'log',
    label: 'Convergence tolerance',
  },
  servicePressure: {
    key: 'servicePressure',
    min: 0,
    max: 100,
    default: 0,
    unit: 'm',
    label: 'Service pressure head (0: no check)',
  },
};

// --- Building the state -----------------------------------------------------------------------

function lawOf(name: HeadLossLaw): number {
  return name === 'hazen-williams' ? LAW_HW : name === 'darcy-weisbach' ? LAW_DW : LAW_CM;
}

/** Why `checkNetwork` refuses a network: one code for each condition it checks. */
export type NetworkProblemCode =
  'duplicate-node' | 'duplicate-pipe' | 'unknown-node' | 'self-loop' | 'isolated-junction';

/** One reason a network cannot be solved, with the element at fault. */
export interface NetworkProblem {
  readonly code: NetworkProblemCode;
  /** JSON pointer to the element at fault, such as `/pipes/3/to` or `/junctions/7`. */
  readonly path: string;
  readonly message: string;
}

/**
 * Checks what a network's schema cannot, before any solve (the input checker of
 * docs/exploration-rattle.md, section 5.3), and returns every problem found, in the order of
 * the conditions below; an empty list means the network is accepted. A network is refused when:
 *
 * 1. `duplicate-node`: two nodes (junctions and reservoirs together) share an id;
 * 2. `duplicate-pipe`: two pipes share an id;
 * 3. `unknown-node`: a pipe starts or ends at an id that is no node;
 * 4. `self-loop`: a pipe starts and ends at the same node, so it carries no head difference;
 * 5. `isolated-junction`: a junction reaches no reservoir through pipes, so nothing fixes its
 *    head and the head system is singular. Checked only when 1 to 4 find nothing, since a
 *    pipe they refuse joins nothing.
 *
 * Each condition leaves the network undefined or its head system singular for every input, so
 * no network the checker refuses can be solved. It does not judge sizes: a pipe so narrow or so
 * rough that its head-loss gradient overflows passes the schema and the checker, and its solve
 * ends in `not-converged`, an error. The envelope's `out-of-envelope` warnings come long before.
 */
export function checkNetwork(model: Network): NetworkProblem[] {
  const problems: NetworkProblem[] = [];
  const refuse = (code: NetworkProblemCode, path: string, message: string) =>
    problems.push({ code, path, message: `pipe-network: ${message}` });
  const nj = model.junctions.length;
  const nodes = new Map<string, number>();
  const add = (id: string, k: number, path: string) => {
    if (nodes.has(id)) refuse('duplicate-node', path, `node id "${id}" is used twice`);
    else nodes.set(id, k);
  };
  model.junctions.forEach((j, k) => add(j.id, k, `/junctions/${k}/id`));
  model.reservoirs.forEach((r, k) => add(r.id, nj + k, `/reservoirs/${k}/id`));
  const pipeIds = new Set<string>();
  const ends: [number, number][] = [];
  model.pipes.forEach((p, k) => {
    if (pipeIds.has(p.id))
      refuse('duplicate-pipe', `/pipes/${k}/id`, `pipe id "${p.id}" is used twice`);
    pipeIds.add(p.id);
    const a = nodes.get(p.from);
    const b = nodes.get(p.to);
    if (a === undefined)
      refuse(
        'unknown-node',
        `/pipes/${k}/from`,
        `pipe "${p.id}" starts at "${p.from}", which is not a node`,
      );
    if (b === undefined)
      refuse(
        'unknown-node',
        `/pipes/${k}/to`,
        `pipe "${p.id}" ends at "${p.to}", which is not a node`,
      );
    if (a !== undefined && a === b)
      refuse('self-loop', `/pipes/${k}`, `pipe "${p.id}" starts and ends at "${p.from}"`);
    if (a !== undefined && b !== undefined) ends.push([a, b]);
  });
  if (problems.length) return problems;
  // Every junction must reach a reservoir through pipes.
  const n = nj + model.reservoirs.length;
  const adjacency: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of ends) {
    adjacency[a]!.push(b);
    adjacency[b]!.push(a);
  }
  const reached = new Uint8Array(n);
  const queue: number[] = [];
  for (let r = nj; r < n; r++) {
    reached[r] = 1;
    queue.push(r);
  }
  while (queue.length) {
    const a = queue.pop()!;
    for (const b of adjacency[a]!)
      if (!reached[b]) {
        reached[b] = 1;
        queue.push(b);
      }
  }
  for (let k = 0; k < nj; k++)
    if (!reached[k])
      refuse(
        'isolated-junction',
        `/junctions/${k}`,
        `junction "${model.junctions[k]!.id}" is not connected to any reservoir`,
      );
  return problems;
}

/**
 * Indexes a network that `checkNetwork` accepts: each pipe's start and end node. Throws with
 * every problem `checkNetwork` finds, one a line, if it refuses the network.
 */
export function indexNetwork(model: Network): {
  readonly from: Int32Array;
  readonly to: Int32Array;
} {
  const problems = checkNetwork(model);
  if (problems.length) throw new Error(problems.map((p) => p.message).join('\n'));
  const nj = model.junctions.length;
  const nodes = new Map<string, number>();
  model.junctions.forEach((j, k) => nodes.set(j.id, k));
  model.reservoirs.forEach((r, k) => nodes.set(r.id, nj + k));
  return {
    from: Int32Array.from(model.pipes, (p) => nodes.get(p.from)!),
    to: Int32Array.from(model.pipes, (p) => nodes.get(p.to)!),
  };
}

/**
 * Where the nodes are drawn: at the model's coordinates if every node has them, otherwise
 * evenly round a circle of radius 1, in the order junctions then reservoirs. The solve never
 * reads them.
 */
function positions(model: Network): { readonly x: Float64Array; readonly y: Float64Array } {
  const nodes = [...model.junctions, ...model.reservoirs];
  const placed = nodes.every((n) => n.x !== undefined && n.y !== undefined);
  const angle = (k: number) => (2 * Math.PI * k) / nodes.length;
  return {
    x: Float64Array.from(nodes, (n, k) => (placed ? n.x! : exact.cos(angle(k)))),
    y: Float64Array.from(nodes, (n, k) => (placed ? n.y! : exact.sin(angle(k)))),
  };
}

function build(model: Network): PipeNetworkState {
  const { from, to } = indexNetwork(model);
  const nj = model.junctions.length;
  const nr = model.reservoirs.length;
  const np = model.pipes.length;
  const law = lawOf(model.headLoss);

  // The off-diagonal pattern: one pair per pipe joining two junctions (parallel pipes repeat it).
  const offIndex = new Int32Array(np).fill(-1);
  const pi: number[] = [];
  const pj: number[] = [];
  for (let k = 0; k < np; k++)
    if (from[k]! < nj && to[k]! < nj) {
      offIndex[k] = pi.length;
      pi.push(from[k]!);
      pj.push(to[k]!);
    }
  const solver = nj > 0 ? createSparseCholesky(nj, pi, pj) : null;

  const resistance = new Float64Array(np);
  const minor = new Float64Array(np);
  const diameter = new Float64Array(np);
  const roughness = new Float64Array(np);
  const flows = new Float64Array(np);
  model.pipes.forEach((p, k) => {
    diameter[k] = p.diameter;
    roughness[k] = p.roughness;
    resistance[k] =
      law === LAW_HW
        ? hazenWilliamsResistance(p.length, p.diameter, p.roughness)
        : law === LAW_DW
          ? darcyWeisbachResistance(p.length, p.diameter)
          : chezyManningResistance(p.length, p.diameter, p.roughness);
    minor[k] = p.minorLoss ? minorLossResistance(p.minorLoss, p.diameter) : 0;
    // EPANET starts every open pipe at 1 ft/s (`initlinkflow`, hydraul.c), in its units.
    const dFt = p.diameter / EPANET_M_PER_FT;
    flows[k] = ((Math.PI * dFt * dFt) / 4) * EPANET_M3_PER_FT3;
  });

  const heads = new Float64Array(nj);
  const excess = new Float64Array(nj);
  const pressures = new Float64Array(nj);
  const outflows = new Float64Array(nr);
  const baseHead = Float64Array.from(model.reservoirs, (r) => r.head);
  const { x: nodeX, y: nodeY } = positions(model);
  return {
    model,
    nj,
    nr,
    np,
    law,
    exponent: law === LAW_HW ? HAZEN_WILLIAMS_EXPONENT : 2,
    viscosity: model.viscosity ?? EPANET_VISCOSITY,
    from,
    to,
    offIndex,
    resistance,
    minor,
    diameter,
    roughness,
    headLoss: new Float64Array(np),
    p: new Float64Array(np),
    y: new Float64Array(np),
    flows,
    flowChange: new Float64Array(np),
    elevation: Float64Array.from(model.junctions, (j) => j.elevation),
    baseDemand: Float64Array.from(model.junctions, (j) => j.demand),
    heads,
    pressures,
    excess,
    rhs: new Float64Array(nj),
    headChange: new Float64Array(nj),
    floorWork: new Float64Array(nj),
    baseHead,
    reservoirHead: Float64Array.from(baseHead),
    datum: baseHead[0]!,
    relHeads: new Float64Array(nj),
    relReservoirHead: baseHead.map((h) => h - baseHead[0]!),
    outflows,
    solver,
    out: { heads, pressures, imbalances: excess, flows, outflows },
    nodeX,
    nodeY,
    demandMultiplier: 1,
    headShift: 0,
    t: 0,
    iterations: 0,
    status: 1,
    flowImbalance: 0,
    flowScale: 0,
    flowRounding: 0,
    headImbalance: 0,
    headRange: 0,
    headCorrection: Number.NaN,
    correctionInputs: [Number.NaN, Number.NaN],
    supply: 0,
    minPressure: 0,
  };
}

// --- The solve --------------------------------------------------------------------------------

/** A node's head less the datum, m. */
function relHead(s: PipeNetworkState, k: number): number {
  return k < s.nj ? s.relHeads[k]! : s.relReservoirHead[k - s.nj]!;
}

/**
 * Head loss and the GGA's coefficients P = 1/h′ and Y = h/h′ for every pipe at its current flow,
 * as EPANET's `pipecoeff` and `DWpipecoeff` (hydcoeffs.c).
 */
function coefficients(s: PipeNetworkState): void {
  const { np, flows, resistance, minor, exponent } = s;
  for (let k = 0; k < np; k++) {
    const flow = flows[k]!;
    const q = Math.abs(flow);
    const ml = minor[k]!;
    let hloss: number;
    let hgrad: number;
    if (s.law === LAW_DW) {
      const d = s.diameter[k]!;
      const e = s.roughness[k]!;
      hloss = darcyWeisbachHeadLoss(flow, resistance[k]!, d, e, s.viscosity) + ml * flow * q;
      hgrad = darcyWeisbachHeadLossGradient(flow, resistance[k]!, d, e, s.viscosity) + 2 * ml * q;
    } else {
      hgrad = powerLawHeadLossGradient(flow, resistance[k]!, exponent);
      // Below RQTOL the power law becomes a straight line through zero (EPANET's `RQtol`).
      if (hgrad < RQTOL) {
        hgrad = RQTOL;
        hloss = hgrad * q;
      } else hloss = (hgrad * q) / exponent;
      hloss += ml * q * q;
      hgrad += 2 * ml * q;
      if (flow < 0) hloss = -hloss;
    }
    s.headLoss[k] = hloss;
    s.p[k] = 1 / hgrad;
    s.y[k] = hloss / hgrad;
  }
}

/**
 * The flow balance's rounding bound, relative to `flowRounding`: the global gradient algorithm
 * keeps every junction balanced to rounding at every iteration, as exactly as the head system is
 * solved (P5-D6 expected a solver-class ledger here; it closes to rounding instead).
 */
export const FLOW_ROUNDING_BOUND = 1e-13;

/**
 * The two balances at the current heads and flows. True when the head balance meets `tol` and
 * the flow balance its rounding bound.
 */
function balances(s: PipeNetworkState, tol: number): boolean {
  const { nj, np, flows, from, to, excess } = s;
  for (let i = 0; i < nj; i++) excess[i] = -s.demandMultiplier * s.baseDemand[i]!;
  let flowScale = 0;
  let conductance = 0;
  let headImbalance = 0;
  for (let k = 0; k < np; k++) {
    const q = flows[k]!;
    const a = from[k]!;
    const b = to[k]!;
    if (a < nj) excess[a] = excess[a]! - q;
    if (b < nj) excess[b] = excess[b]! + q;
    flowScale += Math.abs(q);
    conductance += s.p[k]!;
    const r = Math.abs(relHead(s, a) - relHead(s, b) - s.headLoss[k]!);
    if (r > headImbalance || Number.isNaN(r)) headImbalance = r;
  }
  let flowImbalance = 0;
  for (let i = 0; i < nj; i++) {
    const r = Math.abs(excess[i]!);
    if (r > flowImbalance || Number.isNaN(r)) flowImbalance = r;
  }
  let hi = -Infinity;
  let lo = Infinity;
  for (let k = 0; k < nj + s.nr; k++) {
    const h = relHead(s, k);
    if (h > hi) hi = h;
    if (h < lo) lo = h;
  }
  s.flowImbalance = flowImbalance;
  s.flowScale = flowScale;
  // The flow a rounding of the heads drives through the pipes: the head system is solved to
  // within rounding of |A| |H|, and each pipe turns a head error into a flow error times 1/h′.
  s.flowRounding = flowScale + 2 * Math.max(Math.abs(hi), Math.abs(lo)) * conductance;
  s.headImbalance = headImbalance;
  s.headRange = hi - lo;
  return (
    flowImbalance <= FLOW_ROUNDING_BOUND * s.flowRounding && headImbalance <= tol * s.headRange
  );
}

/**
 * One Newton iteration of the global gradient algorithm, as EPANET's `matrixcoeffs`, `linsolve`
 * and `newflows`: assemble A H = F from the current coefficients, solve for the junction heads,
 * then correct each flow by dQ = Y − P (H_from − H_to). Returns false if A is singular.
 */
function iterate(s: PipeNetworkState): boolean {
  const { nj, np, from, to, p, y, flows, rhs, solver } = s;
  if (solver) {
    for (let i = 0; i < nj; i++) rhs[i] = s.excess[i]!; // inflow − outflow − demand, as EPANET's Xflow
    for (let k = 0; k < np; k++) {
      const a = from[k]!;
      const b = to[k]!;
      const pk = p[k]!;
      if (a < nj) rhs[a] = rhs[a]! + y[k]!;
      else if (b < nj) rhs[b] = rhs[b]! + pk * s.relReservoirHead[a - nj]!;
      if (b < nj) rhs[b] = rhs[b]! - y[k]!;
      else if (a < nj) rhs[a] = rhs[a]! + pk * s.relReservoirHead[b - nj]!;
    }
    if (!factorHeadSystem(s, solver)) return false;
    const { relHeads: heads, headChange } = s;
    for (let i = 0; i < nj; i++) headChange[i] = heads[i]!;
    solver.solve(rhs, heads);
    for (let i = 0; i < nj; i++) headChange[i] = Math.abs(heads[i]! - headChange[i]!);
  }
  for (let k = 0; k < np; k++) {
    const dh = relHead(s, from[k]!) - relHead(s, to[k]!);
    const dq = y[k]! - p[k]! * dh;
    flows[k] = flows[k]! - dq;
    s.flowChange[k] = Math.abs(dq);
  }
  return true;
}

/**
 * Assembles the head system's matrix A from the current P (A_ii = Σ 1/h′ over the pipes at
 * junction i, A_ij = −1/h′ for each pipe joining i and j) and factors it. False if singular.
 */
function factorHeadSystem(s: PipeNetworkState, solver: SparseCholesky): boolean {
  const { nj, np, from, to, p } = s;
  const { diag, offDiag } = solver;
  for (let i = 0; i < nj; i++) diag[i] = 0;
  for (let k = 0; k < np; k++) {
    const a = from[k]!;
    const b = to[k]!;
    const pk = p[k]!;
    if (s.offIndex[k]! >= 0) offDiag[s.offIndex[k]!] = -pk;
    if (a < nj) diag[a] = diag[a]! + pk;
    if (b < nj) diag[b] = diag[b]! + pk;
  }
  return solver.factor() < 0;
}

/**
 * The continuity correction estimate, m: the largest change in a junction head that would
 * remove the junctions' flow imbalances, to first order, through the head system at the
 * current flows, ρ = max |A⁻¹e|, with A the linearised head matrix and e the result
 * `imbalances`. NaN if the head system cannot be factored or the result is not finite: the
 * estimate is then unavailable, and never a reason to believe the heads.
 *
 * It is an estimate, not a bound. It takes in only the continuity residual; the full
 * linearised correction also carries the pipes' energy residual r, as B P r (B the incidence
 * matrix, P the conductances), which the stopping rule holds to `tol` of the head range. In
 * the networks studied the continuity part is mostly rounding: a nearly still pipe on EPANET's
 * straight line has a P of up to 10⁶ m²/s, so rounding of its end heads moves its flow by up to
 * 10⁻¹⁰ m³/s, and where that imbalance has to pass a stiff pipe (small P) the heads move by e/P.
 * Over 3 million random networks the head discrepancy of a solve against one at 10⁻¹² stayed
 * within 10 `tol` of the head range plus both solves' estimates
 * (docs/spikes/pipe-network-input-checker.md), an empirical finding for that population. It
 * costs one factorisation and one solve of the head system.
 */
function continuityCorrectionEstimate(s: PipeNetworkState): number {
  const { solver, nj } = s;
  if (!solver) return 0;
  if (!factorHeadSystem(s, solver)) return Number.NaN;
  solver.solve(s.excess, s.floorWork);
  let rho = 0;
  for (let i = 0; i < nj; i++) {
    const x = Math.abs(s.floorWork[i]!);
    if (!(x < Infinity)) return Number.NaN; // Infinity or NaN
    if (x > rho) rho = x;
  }
  return rho;
}

/**
 * Brings `headCorrection` up to date after a solve. The estimate depends on the flows (through
 * A) and the imbalances (through the flows and the demands): it is kept only when the solve did
 * not iterate and neither input changed, which leaves both as they were.
 */
function updateCorrection(s: PipeNetworkState, iterated: boolean): void {
  if (s.status !== 1) {
    s.headCorrection = Number.NaN;
    s.correctionInputs[0] = Number.NaN;
    return;
  }
  const [m, h] = s.correctionInputs;
  if (!iterated && m === s.demandMultiplier && h === s.headShift) return;
  s.headCorrection = continuityCorrectionEstimate(s);
  s.correctionInputs[0] = s.demandMultiplier;
  s.correctionInputs[1] = s.headShift;
}

/** Heads with the datum added, pressures, reservoir outflows, supply and the lowest pressure. */
function finish(s: PipeNetworkState): void {
  const { nj, nr, np, flows, from, to } = s;
  let minPressure = Infinity;
  for (let i = 0; i < nj; i++) {
    const head = s.datum + s.relHeads[i]!;
    s.heads[i] = head;
    const ph = head - s.elevation[i]!;
    s.pressures[i] = ph;
    if (ph < minPressure) minPressure = ph;
  }
  for (let r = 0; r < nr; r++) s.outflows[r] = 0;
  for (let k = 0; k < np; k++) {
    if (from[k]! >= nj) s.outflows[from[k]! - nj] = s.outflows[from[k]! - nj]! + flows[k]!;
    if (to[k]! >= nj) s.outflows[to[k]! - nj] = s.outflows[to[k]! - nj]! - flows[k]!;
  }
  let supply = 0;
  for (let r = 0; r < nr; r++) supply += s.outflows[r]!;
  s.supply = supply;
  s.minPressure = nj > 0 ? minPressure : Number.NaN;
}

/** Solves the network for the current inputs, from the current flows (P5-D7). */
function solve(s: PipeNetworkState, tol: number): void {
  coefficients(s);
  let converged = balances(s, tol);
  let it = 0;
  let status = 1;
  while (!converged && it < MAX_ITERATIONS) {
    if (!iterate(s)) {
      status = -1;
      break;
    }
    it++;
    coefficients(s);
    converged = balances(s, tol);
  }
  if (status === 1 && !converged) status = 0;
  s.iterations = it;
  s.status = status;
  updateCorrection(s, it > 0);
  finish(s);
}

// --- The engine -------------------------------------------------------------------------------

function applyHeadShift(s: PipeNetworkState): void {
  s.datum = s.baseHead[0]! + s.headShift;
  s.reservoirHead[0] = s.datum;
  for (let r = 0; r < s.nr; r++) s.relReservoirHead[r] = s.reservoirHead[r]! - s.datum;
}

function observe(s: PipeNetworkState): PipeNetworkObservables {
  let demand = 0;
  for (let i = 0; i < s.nj; i++) demand += s.baseDemand[i]!;
  let maxFlowChange = 0;
  for (let k = 0; k < s.np; k++)
    if (s.flowChange[k]! > maxFlowChange) maxFlowChange = s.flowChange[k]!;
  return {
    t: s.t,
    demand: s.demandMultiplier * demand,
    supply: s.supply,
    flowImbalance: s.flowImbalance,
    flowScale: s.flowScale,
    flowRounding: s.flowRounding,
    headImbalance: s.headImbalance,
    headRange: s.headRange,
    iterations: s.iterations,
    maxFlowChange,
    minPressure: s.minPressure,
  };
}

/** Header fields, then fields per node and per pipe, of the manifest's snapshot layout. */
const SNAPSHOT_HEADER = 3;
const NODE_FIELDS = 5;
const PIPE_FIELDS = 3;

/** The network as it is drawn (ADR 0012): where the nodes are, and the solution on them. */
function snapshot(s: PipeNetworkState): Float32Array {
  const { nj, np } = s;
  const nodes = nj + s.nr;
  const out = new Float32Array(SNAPSHOT_HEADER + nodes * NODE_FIELDS + np * PIPE_FIELDS);
  out[0] = nodes;
  out[1] = np;
  out[2] = s.t;
  let o = SNAPSHOT_HEADER;
  for (let k = 0; k < nodes; k++) {
    out[o++] = s.nodeX[k]!;
    out[o++] = s.nodeY[k]!;
    out[o++] = k < nj ? 0 : 1;
    out[o++] = k < nj ? s.heads[k]! : s.reservoirHead[k - nj]!;
    out[o++] = k < nj ? s.pressures[k]! : 0;
  }
  for (let k = 0; k < np; k++) {
    out[o++] = s.from[k]!;
    out[o++] = s.to[k]!;
    out[o++] = s.flows[k]!;
  }
  return out;
}

/**
 * The convergence accuracy target, in `tol` of the head range: the factor of the claim
 * `convergence`. `diagnostics` reports `continuity-correction` when the estimate exceeds it.
 */
export const CONVERGENCE_TARGET_FACTOR = 10;

/**
 * The last solve's continuity correction estimate, m (see `continuityCorrectionEstimate`): an
 * empirical estimate of the head error left by the junction imbalances, mostly rounding, not a
 * bound. NaN when unavailable.
 */
export const continuityCorrection = (s: PipeNetworkState): number => s.headCorrection;

/**
 * When a junction's own flow balance is bad enough to report: an imbalance above 10⁻⁹ m³/s (a
 * millionth of a litre a second) plus 10⁻⁶ of the flow through the junction. The ledger
 * `flow-balance` is held to one scale for the whole network, which a nearly still pipe makes
 * large; this looks at each junction by itself. The absolute part is there because a ratio says
 * nothing where almost no water flows.
 */
export const JUNCTION_IMBALANCE = { absolute: 1e-9, relative: 1e-6 } as const;

/** |demand| + Σ|Q| over the pipes at each junction, m³/s: the flow a junction's balance adds up. */
export function junctionThroughflow(s: PipeNetworkState): Float64Array {
  const out = s.baseDemand.map((d) => Math.abs(s.demandMultiplier * d));
  for (let k = 0; k < s.np; k++) {
    const q = Math.abs(s.flows[k]!);
    if (s.from[k]! < s.nj) out[s.from[k]!] = out[s.from[k]!]! + q;
    if (s.to[k]! < s.nj) out[s.to[k]!] = out[s.to[k]!]! + q;
  }
  return out;
}

/**
 * The parts of the envelope the manifest cannot state as one range: roughness, whose range
 * depends on the head-loss law, and viscosity, which only Darcy–Weisbach uses.
 */
function lawDiagnostics(model: Network): Diagnostic[] {
  const { min, max, unit } = ROUGHNESS_ENVELOPE[model.headLoss];
  const out: Diagnostic[] = [];
  model.pipes.forEach((pipe, k) => {
    if (pipe.roughness >= min && pipe.roughness <= max) return;
    out.push({
      code: 'out-of-envelope',
      severity: 'warning',
      key: `/pipes/${k}/roughness`,
      message: `model /pipes/${k}/roughness = ${pipe.roughness} is outside the verified envelope for ${model.headLoss} (${min} to ${max}${unit}): results are unverified`,
    });
  });
  const nu = model.viscosity;
  if (
    model.headLoss === 'darcy-weisbach' &&
    nu !== undefined &&
    !(nu >= VISCOSITY_ENVELOPE.min && nu <= VISCOSITY_ENVELOPE.max)
  )
    out.push({
      code: 'out-of-envelope',
      severity: 'warning',
      key: '/viscosity',
      message: `model /viscosity = ${nu} is outside the verified envelope (${VISCOSITY_ENVELOPE.min} to ${VISCOSITY_ENVELOPE.max} m²/s): results are unverified`,
    });
  return out;
}

function diagnostics(s: PipeNetworkState, p: PipeNetworkParams): Diagnostic[] {
  const out: Diagnostic[] = envelopeDiagnostics(
    MANIFEST,
    p,
    { demandMultiplier: s.demandMultiplier, headShift: s.headShift },
    s.model,
  );
  out.push(...lawDiagnostics(s.model));
  if (s.status === -1)
    out.push({
      code: 'not-converged',
      severity: 'error',
      message:
        'the head system became singular (a pipe’s head-loss gradient vanished or overflowed); heads and flows are not a solution',
    });
  else if (s.status === 0)
    out.push({
      code: 'not-converged',
      severity: 'error',
      message: `the solve stopped after ${MAX_ITERATIONS} iterations with flow imbalance ${s.flowImbalance.toPrecision(3)} m³/s and head imbalance ${s.headImbalance.toPrecision(3)} m, above tol × their scales; heads and flows are not a solution`,
    });
  else if (s.nj > 0) {
    const target = CONVERGENCE_TARGET_FACTOR * p.tol * s.headRange;
    if (Number.isNaN(s.headCorrection))
      out.push({
        code: 'continuity-correction',
        severity: 'warning',
        key: 'tol',
        message:
          'the continuity correction estimate is unavailable (its head system could not be solved), so nothing is known of the head error the junction imbalances leave',
      });
    else if (s.headCorrection > target)
      out.push({
        code: 'continuity-correction',
        severity: 'warning',
        key: 'tol',
        message: `estimated head correction from continuity imbalance (${s.headCorrection.toPrecision(2)} m) exceeds the convergence accuracy target (${target.toPrecision(2)} m, ${CONVERGENCE_TARGET_FACTOR} tol of the head range); reducing tol may not provide a corresponding improvement in accuracy`,
      });
    const through = junctionThroughflow(s);
    const over = (i: number) =>
      Math.abs(s.excess[i]!) -
      (JUNCTION_IMBALANCE.absolute + JUNCTION_IMBALANCE.relative * through[i]!);
    let worst = 0;
    for (let i = 1; i < s.nj; i++) if (over(i) > over(worst)) worst = i;
    if (over(worst) > 0)
      out.push({
        code: 'junction-imbalance',
        severity: 'warning',
        key: s.model.junctions[worst]!.id,
        message: `junction "${s.model.junctions[worst]!.id}" is out of balance by ${s.excess[worst]!.toPrecision(3)} m³/s, with ${through[worst]!.toPrecision(3)} m³/s flowing through it, although the network's flow balance holds on its own scale`,
      });
  }
  if (s.nj > 0 && s.minPressure < Math.max(0, p.servicePressure)) {
    let worst = 0;
    let low = 0;
    for (let i = 0; i < s.nj; i++) {
      if (s.pressures[i]! < s.pressures[worst]!) worst = i;
      if (s.pressures[i]! < p.servicePressure) low++;
    }
    const id = s.model.junctions[worst]!.id;
    const lowest = `${s.minPressure.toPrecision(3)} m`;
    if (s.minPressure < 0)
      out.push({
        code: 'negative-pressure',
        severity: 'warning',
        message: `junction "${id}" has a pressure head of ${lowest}: the solve is demand-driven, so it reports every demand as met, but the network could not deliver this one`,
      });
    if (p.servicePressure > 0)
      out.push({
        code: 'low-pressure',
        severity: 'warning',
        message: `${low} of ${s.nj} junctions ${low === 1 ? 'has' : 'have'} a pressure head below the service pressure of ${p.servicePressure} m (lowest ${lowest}, at "${id}"); the solve reports their demands as met all the same`,
      });
  }
  return out;
}

/** The layout `save` writes. Give a changed layout a new number, so old data is refused. */
const LAYOUT = 3;

export const pipeNetwork: EngineV2<
  PipeNetworkParams,
  PipeNetworkInputs,
  PipeNetworkState,
  PipeNetworkObservables,
  Network
> = {
  id: 'pipe-network',
  title: 'Pipe Network',
  params,
  manifest: MANIFEST,
  init(p, _rng, model) {
    if (!model) throw new Error('pipe-network: init needs a network');
    const s = build(model);
    solve(s, p.tol);
    return s;
  },
  timestep: () => NOMINAL_STEP,
  step(s, p, dt) {
    solve(s, p.tol);
    s.t += dt;
  },
  observe,
  results: (s) => s.out,
  snapshot,
  reconfigure: () => true,
  applyInputs(s, inputs) {
    s.demandMultiplier = inputs.demandMultiplier;
    s.headShift = inputs.headShift;
    applyHeadShift(s);
  },
  diagnostics,
  // Restorable state (P4-D3): the flows and heads the next solve starts from, the inputs in
  // effect, and the last solve's figures. Coefficients, pressures and outflows follow from them.
  save: (s) =>
    packState(LAYOUT, [
      s.nj,
      s.np,
      s.flows,
      s.relHeads,
      s.flowChange,
      s.headChange,
      s.excess,
      s.demandMultiplier,
      s.headShift,
      s.t,
      s.iterations,
      s.status,
      s.flowImbalance,
      s.flowScale,
      s.flowRounding,
      s.headImbalance,
      s.headRange,
    ]),
  restore(data, _p, model) {
    if (!model) throw new Error('pipe-network: restore needs the run’s network');
    const r = new StateReader(data, LAYOUT, 'pipe-network');
    const s = build(model);
    const nj = r.integer(0);
    const np = r.integer(0);
    if (nj !== s.nj || np !== s.np)
      throw new Error(
        `pipe-network: saved state has ${nj} junctions and ${np} pipes, but the network has ${s.nj} and ${s.np}`,
      );
    r.into(s.flows);
    r.into(s.relHeads);
    r.into(s.flowChange);
    r.into(s.headChange);
    r.into(s.excess);
    s.demandMultiplier = r.number();
    s.headShift = r.number();
    applyHeadShift(s);
    s.t = r.number();
    s.iterations = r.integer(0);
    s.status = r.number();
    s.flowImbalance = r.number();
    s.flowScale = r.number();
    s.flowRounding = r.number();
    s.headImbalance = r.number();
    s.headRange = r.number();
    r.end();
    // The continuity correction follows from the flows and imbalances, as the solve computed it.
    coefficients(s);
    updateCorrection(s, true);
    finish(s);
    return s;
  },
};
