/**
 * What the claims' tests share: solving a network, and head losses and exact solutions computed
 * from the network's description instead of the engine's arrays. Dev-only: the build leaves this
 * file out.
 */

import { createRng, exact, prepareModel } from '@simengr/kernel';
import {
  EPANET_VISCOSITY,
  HAZEN_WILLIAMS_EXPONENT,
  chezyManningResistance,
  darcyWeisbachHeadLoss,
  darcyWeisbachResistance,
  hazenWilliamsResistance,
  minorLossResistance,
  powerLawHeadLossGradient,
} from '@simengr/equations/models/head-loss';
import { EXAMPLES } from './examples.js';
import {
  type Network,
  type Pipe,
  type PipeNetworkInputs,
  type PipeNetworkParams,
  type PipeNetworkState,
  RQTOL,
  pipeNetwork,
} from './pipe-network.js';

/** The unit roundoff of a double, 2⁻⁵³. */
export const U = exact.pow(2, -53);
export const DEFAULT_TOL = 1e-10;

export function example(id: string): Network {
  return EXAMPLES.find((e) => e.id === id)!.model;
}

/** Solve a network at the given inputs and tolerance: init, apply the inputs, one step. */
export function solve(
  net: Network,
  inputs: Partial<PipeNetworkInputs> = {},
  tol = DEFAULT_TOL,
): PipeNetworkState {
  const model = prepareModel(pipeNetwork.manifest, net) as unknown as Network;
  const p: PipeNetworkParams = { tol, servicePressure: 0 };
  const rng = createRng(1); // the engine is deterministic and draws nothing
  const s = pipeNetwork.init(p, rng, model);
  pipeNetwork.applyInputs!(s, { demandMultiplier: 1, headShift: 0, ...inputs }, p);
  pipeNetwork.step(s, p, 3600, rng);
  if (s.status !== 1) throw new Error(`the solve did not converge (status ${s.status})`);
  return s;
}

/**
 * A pipe's head loss h(Q), m, computed here from the network's description: the law's
 * resistance, EPANET's straight line below the gradient RQTOL for a power law, and the minor
 * loss.
 */
export function headLossOf(net: Network, pipe: Pipe, flow: number): number {
  const q = Math.abs(flow);
  const minor = pipe.minorLoss ? minorLossResistance(pipe.minorLoss, pipe.diameter) : 0;
  if (net.headLoss === 'darcy-weisbach') {
    const r = darcyWeisbachResistance(pipe.length, pipe.diameter);
    const nu = net.viscosity ?? EPANET_VISCOSITY;
    return darcyWeisbachHeadLoss(flow, r, pipe.diameter, pipe.roughness, nu) + minor * flow * q;
  }
  const hw = net.headLoss === 'hazen-williams';
  const r = hw
    ? hazenWilliamsResistance(pipe.length, pipe.diameter, pipe.roughness)
    : chezyManningResistance(pipe.length, pipe.diameter, pipe.roughness);
  const e = hw ? HAZEN_WILLIAMS_EXPONENT : 2;
  const g = powerLawHeadLossGradient(flow, r, e);
  const h = g < RQTOL ? RQTOL * q : (g * q) / e;
  return Math.sign(flow) * (h + minor * q * q);
}

/** The flow through a pipe that loses `head`, m: h(Q) inverted by bisection. */
export function flowFor(net: Network, pipe: Pipe, head: number): number {
  let lo = -50;
  let hi = 50;
  for (let i = 0; i < 200 && hi - lo > 0; i++) {
    const mid = 0.5 * (lo + hi);
    if (mid === lo || mid === hi) break;
    if (headLossOf(net, pipe, mid) < head) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/**
 * The exact solution of a network with one junction J: the head H_J at which the pipes' flows,
 * each from h(Q) = H_from − H_to, balance J's demand. Bisection on H_J, to the last bit.
 */
export function oneJunction(
  net: Network,
  inputs: Partial<PipeNetworkInputs> = {},
): { head: number; flows: number[] } {
  const j = net.junctions[0]!;
  const shift = inputs.headShift ?? 0;
  const demand = (inputs.demandMultiplier ?? 1) * j.demand;
  const resHead = (id: string) => {
    const r = net.reservoirs.findIndex((x) => x.id === id);
    return net.reservoirs[r]!.head + (r === 0 ? shift : 0);
  };
  const flows = (h: number) =>
    net.pipes.map((p) =>
      flowFor(
        net,
        p,
        (p.from === j.id ? h : resHead(p.from)) - (p.to === j.id ? h : resHead(p.to)),
      ),
    );
  const inflow = (h: number) =>
    net.pipes.reduce((sum, p, k) => sum + (p.to === j.id ? 1 : -1) * flows(h)[k]!, 0) - demand;
  let lo = -1000;
  let hi = 1000;
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (lo + hi);
    if (mid === lo || mid === hi) break;
    if (inflow(mid) > 0) lo = mid;
    else hi = mid;
  }
  const head = 0.5 * (lo + hi);
  return { head, flows: flows(head) };
}

export const nodeHead = (s: PipeNetworkState, k: number) =>
  k < s.nj ? s.heads[k]! : s.reservoirHead[k - s.nj]!;

/**
 * A node's head less the solve's datum, the first reservoir's head. Heads of 80 m carry rounding
 * of 1.4e-14 m, which is more than 1e-10 of the head range when almost no water flows.
 */
export const relHead = (s: PipeNetworkState, k: number) =>
  k < s.nj ? s.relHeads[k]! : s.relReservoirHead[k - s.nj]!;

/**
 * The convergence claim's adjusted measure: a head discrepancy less both solves' continuity
 * correction estimates, over the scale `tol` × head range. Infinity when an estimate or the
 * discrepancy is not finite, or when the scale is not positive and the discrepancy is not
 * zero, so an unavailable estimate or an empty range can never pass the claim.
 */
export function adjustedDiscrepancy(
  error: number,
  estimates: readonly number[],
  scale: number,
): number {
  if (!Number.isFinite(error) || !estimates.every((e) => Number.isFinite(e)))
    return Number.POSITIVE_INFINITY;
  if (!(scale > 0)) return error === 0 ? 0 : Number.POSITIVE_INFINITY;
  return (error - estimates.reduce((a, b) => a + b, 0)) / scale;
}
