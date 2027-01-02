/**
 * The JSON shape of a shaft line, Torsional Modes' structured model (ADR 0027). In a file of its
 * own so that the example lines and the manifest can use it without importing the engine.
 */

/** Something that turns with the line: a rotor, a flywheel, a gear wheel. */
export interface Inertia {
  readonly id: string;
  /** Moment of inertia about the line's axis, kg·m², at its own speed (not referred). */
  readonly inertia: number;
}

/** A length of shaft or a coupling: elastic, without inertia. Its ends turn at one mean speed. */
export interface Spring {
  readonly id: string;
  /** The id of an inertia. Twist is the angle of `from` less the angle of `to`. */
  readonly from: string;
  readonly to: string;
  /** Torsional stiffness, N·m/rad, at its own speed (not referred). */
  readonly stiffness: number;
}

/** Two meshing wheels with rigid teeth: the speed of `from` is `ratio` times the speed of `to`. */
export interface Gear {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** ω_from / ω_to. Negative when the two turn opposite ways, as external gears do. */
  readonly ratio: number;
}

/** A torque that swings a fixed number of times in each turn of the shaft it acts on. */
export interface Order {
  readonly id: string;
  /** The id of the inertia it acts on. */
  readonly at: string;
  /** Cycles in one turn of that inertia: 1 for imbalance, the blade count for a propeller. */
  readonly order: number;
  /** Amplitude, N·m: half of peak to peak. */
  readonly torque: number;
}

/** A shaft line, free at both ends: the structured model of Torsional Modes (ADR 0027). */
export interface ShaftLine {
  /** The first is the reference: every running speed is its speed. */
  readonly inertias: readonly Inertia[];
  readonly springs: readonly Spring[];
  readonly gears: readonly Gear[];
  readonly orders: readonly Order[];
}
