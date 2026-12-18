/**
 * The JSON shape of a water network, Pipe Network's structured model (ADR 0027). In a file of
 * its own so that the example networks and the manifest can use it without importing the engine.
 */

/** The head-loss laws a network may use, one per network as in EPANET. */
export type HeadLossLaw = 'hazen-williams' | 'darcy-weisbach' | 'chezy-manning';

export interface Junction {
  readonly id: string;
  /** Elevation of the junction, m. Pressure head is head less elevation. */
  readonly elevation: number;
  /** Water drawn at the junction, m³/s, before the demand multiplier. */
  readonly demand: number;
  /** Where to draw it, in any unit; not used by the solve. */
  readonly x?: number;
  readonly y?: number;
}

export interface Reservoir {
  readonly id: string;
  /** Fixed head, m. */
  readonly head: number;
  readonly x?: number;
  readonly y?: number;
}

export interface Pipe {
  readonly id: string;
  /** Start node: the id of a junction or a reservoir. Positive flow runs from it. */
  readonly from: string;
  /** End node. */
  readonly to: string;
  /** Length, m. */
  readonly length: number;
  /** Inside diameter, m. */
  readonly diameter: number;
  /**
   * Hazen–Williams C (dimensionless), Darcy–Weisbach roughness height ε (m), or Manning's n
   * (s/m^(1/3)), by the network's law.
   */
  readonly roughness: number;
  /** Minor-loss coefficient K of the pipe's fittings; 0 when omitted. */
  readonly minorLoss?: number;
}

/** A water network: the structured model of Pipe Network (ADR 0027). */
export interface Network {
  readonly headLoss: HeadLossLaw;
  /** Kinematic viscosity for Darcy–Weisbach, m²/s; EPANET's default (water at 20 °C) if omitted. */
  readonly viscosity?: number;
  readonly junctions: readonly Junction[];
  readonly reservoirs: readonly Reservoir[];
  readonly pipes: readonly Pipe[];
}
