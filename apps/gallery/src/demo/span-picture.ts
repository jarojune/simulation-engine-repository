/**
 * The drawing of a span in the live demo (span.ts finds it in the snapshot): the member as it
 * bends, where it would rest, its supports and its loads; or one of its mode shapes, picked from
 * a list with their frequencies; and the same numbers in tables. Browser-only.
 */

import {
  AXIS,
  column,
  type End,
  endsOf,
  HEIGHT,
  heightAt,
  LEFT,
  magnification,
  place,
  type Point,
  RIGHT,
  smooth,
  type Span,
  type SpanField,
  WIDTH,
  BEND,
} from './span.ts';
import { short } from './spec.ts';

/** Arrows across the member for a load spread over it, and the arrows' lengths. */
const SPREAD = 13;
const SPREAD_ARROW = 18;
const POINT_ARROW = 40;
/** Room between an arrow's tip and the member. */
const GAP = 5;

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  ...children: (Node | string)[]
): SVGElementTagNameMap[K] {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...children);
  return e;
}

function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}

const heading = (f: SpanField) => (f.unit ? `${f.label}, ${f.unit}` : f.label);
const hertz = (omega: number) => omega / (2 * Math.PI);

/** A table whose rows are kept and refilled, since it changes every frame. */
class Table {
  readonly root: HTMLTableElement;
  private readonly body = html('tbody');

  constructor(className: string, head: readonly string[]) {
    this.root = html(
      'table',
      className,
      html('thead', '', html('tr', '', ...head.map((h) => html('th', 'num', h)))),
      this.body,
    );
  }

  fill(rows: readonly (readonly string[])[]): void {
    while (this.body.rows.length > rows.length) this.body.deleteRow(-1);
    rows.forEach((cells, i) => {
      const row = this.body.rows[i] ?? this.body.insertRow();
      cells.forEach((text, k) => {
        const cell = row.cells[k] ?? row.insertCell();
        cell.className = 'num';
        cell.textContent = text;
      });
    });
  }
}

/** A drawn end: a wall for one that cannot turn, a triangle for one that can. */
function support(end: End, left: boolean): SVGElement | null {
  if (end === 'free') return null;
  const x = left ? LEFT : RIGHT;
  if (end === 'pinned')
    return svg('path', {
      class: 'demo-span-support',
      d: `M${x} ${AXIS + 3}l-11 18h22zM${x - 16} ${AXIS + 25}h32`,
    });
  const out = left ? -1 : 1;
  const hatch = [-24, -12, 0, 12, 24].map((y) => `M${x} ${AXIS + y}l${out * 9} 9`).join('');
  return svg('path', {
    class: 'demo-span-support',
    d: `M${x} ${AXIS - 30}v60${hatch}`,
  });
}

/** An arrow across the member that ends at its surface, pushing down (1) or up (−1). */
function arrow(x: number, surface: number, size: number, down: number): string {
  const tip = surface - down * GAP;
  const head = size > 30 ? 7 : 4;
  return `M${x} ${tip - down * size}V${tip}M${x - head} ${tip - down * head * 1.4}L${x} ${tip}L${x + head} ${tip - down * head * 1.4}`;
}

export class SpanPicture {
  readonly root: HTMLElement;
  private readonly choice = document.createElement('select');
  private readonly supports = svg('g');
  private readonly other = svg('path', { class: 'demo-span-other' });
  private readonly member = svg('path', { class: 'demo-span-member' });
  private readonly dots = svg('path', { class: 'demo-span-dots' });
  private readonly spreadLoad = svg('path', { class: 'demo-span-spread' });
  private readonly pointLoad = svg('path', { class: 'demo-span-point' });
  private readonly loadText = svg('text', { class: 'demo-span-label', 'text-anchor': 'middle' });
  private readonly picture = svg(
    'svg',
    { class: 'demo-span', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img' },
    svg('path', { class: 'demo-span-axis', d: `M${LEFT} ${AXIS}H${RIGHT}` }),
    this.supports,
    this.other,
    this.spreadLoad,
    this.pointLoad,
    this.member,
    this.dots,
    this.loadText,
  );
  private readonly caption = html('span', 'demo-span-caption');
  private readonly motionTable: Table;
  private readonly modeTable: Table;
  /** The most the member has bent since the run or its settings last changed, m. */
  private most = 0;
  private heldAs = '';
  private last: {
    readonly header: Readonly<Record<string, number>>;
    readonly nodes: Float32Array;
    readonly frequencies: readonly number[];
    readonly loadAt: number | undefined;
  } | null = null;

  constructor(private readonly span: Span) {
    this.choice.setAttribute('aria-label', 'What to draw');
    this.choice.append(html('option', '', 'Motion'));
    span.modes.forEach((_, k) => this.choice.append(html('option', '', `Mode ${k + 1}`)));
    [...this.choice.options].forEach((o, k) => (o.value = String(k)));
    this.choice.addEventListener('change', () => this.paint());
    const { position, motion, modes } = span;
    this.motionTable = new Table('demo-span-motion', [position, ...motion].map(heading));
    this.modeTable = new Table('demo-span-modes', ['Mode', 'Frequency, Hz', 'rad/s']);
    this.root = html(
      'figure',
      'demo-figure',
      modes.length ? html('label', 'demo-span-choice', 'Show ', this.choice) : '',
      this.picture,
      html('figcaption', '', this.caption),
      html(
        'details',
        'demo-network-values',
        html('summary', '', 'Values as a table'),
        html(
          'div',
          'demo-network-tables',
          this.motionTable.root,
          modes.length ? this.modeTable.root : '',
        ),
      ),
    );
  }

  /** Forget how far the member has bent, so that the next drawing picks its scale afresh. */
  rescale(): void {
    this.most = 0;
  }

  /** Draw a decoded snapshot. `loadAt`: where the point load acts, as a fraction of the length. */
  draw(
    snap: {
      readonly header: Readonly<Record<string, number>>;
      readonly arrays: Readonly<Record<string, Float32Array>>;
    },
    loadAt: number | undefined,
  ): void {
    const nodes = snap.arrays[this.span.array];
    if (!nodes || nodes.length < 3 * this.span.size) return;
    this.last = {
      header: { ...snap.header },
      nodes: nodes.slice(),
      frequencies: [...(snap.arrays.frequencies ?? [])],
      loadAt,
    };
    this.paint();
  }

  private column(index: number): number[] {
    return column(this.last!.nodes, this.span.size, index);
  }

  private paint(): void {
    if (!this.last) return;
    const { span } = this;
    const { frequencies } = this.last;
    const positions = this.column(span.position.index);
    span.modes.forEach((_, k) => {
      const text = `Mode ${k + 1}: ${short(hertz(frequencies[k]!))} Hz`;
      const option = this.choice.options[k + 1]!;
      if (option.textContent !== text) option.textContent = text;
    });
    this.showSupports();
    const mode = Number(this.choice.value);
    if (mode > 0) this.paintMode(mode, positions);
    else this.paintMotion(positions);
    this.fillTables(positions);
  }

  private showSupports(): void {
    if (!this.span.modes.length) return;
    const ends = endsOf(this.column(this.span.modes[0]!));
    const held = ends.join(' ');
    if (held === this.heldAs) return;
    this.heldAs = held;
    this.supports.replaceChildren(
      ...ends.map((e, i) => support(e, i === 0)).filter((e) => e !== null),
    );
  }

  private line(points: readonly Point[]): void {
    this.member.setAttribute('d', smooth(points));
    this.dots.setAttribute('d', points.map((p) => `M${p.x} ${p.y.toFixed(2)}h0`).join(''));
  }

  private paintMode(mode: number, positions: readonly number[]): void {
    const shape = this.column(this.span.modes[mode - 1]!);
    const omega = this.last!.frequencies[mode - 1]!;
    this.line(place(positions, shape, BEND));
    this.other.setAttribute('d', smooth(place(positions, shape, -BEND)));
    this.spreadLoad.setAttribute('d', '');
    this.pointLoad.setAttribute('d', '');
    this.loadText.textContent = '';
    const rate = `${short(hertz(omega))} Hz (${short(omega)} rad/s)`;
    this.caption.textContent = `Mode ${mode} at ${rate}: the two ends of its swing, the second dashed. Only the shape means anything: a mode has no size of its own.`;
    this.picture.setAttribute('aria-label', `The shape of mode ${mode}, at ${rate}`);
  }

  private paintMotion(positions: readonly number[]): void {
    const { span } = this;
    const { header, loadAt } = this.last!;
    const w = this.column(span.deflection.index);
    const rest = span.rest ? this.column(span.rest.index) : null;
    for (const v of rest ? [...w, ...rest] : w) this.most = Math.max(this.most, Math.abs(v));
    const length = positions[positions.length - 1]! - positions[0]!;
    const times = magnification(this.most, length);
    const perMetre = (times * (RIGHT - LEFT)) / length;
    const points = place(positions, w, perMetre);
    this.line(points);
    this.other.setAttribute('d', rest ? smooth(place(positions, rest, perMetre)) : '');

    const q = header.uniformLoad ?? 0;
    const at = Array.from({ length: SPREAD }, (_, i) => LEFT + ((RIGHT - LEFT) * i) / (SPREAD - 1));
    this.spreadLoad.setAttribute(
      'd',
      q === 0
        ? ''
        : at.map((x) => arrow(x, heightAt(points, x), SPREAD_ARROW, Math.sign(q))).join(''),
    );
    const P = loadAt === undefined ? 0 : (header.pointLoad ?? 0);
    const x = LEFT + (loadAt ?? 0) * (RIGHT - LEFT);
    const y = heightAt(points, x);
    const down = Math.sign(P);
    this.pointLoad.setAttribute('d', P === 0 ? '' : arrow(x, y, POINT_ARROW, down));
    this.loadText.textContent = P === 0 ? '' : `${short(Math.abs(P))} N`;
    this.loadText.setAttribute('x', String(x));
    this.loadText.setAttribute(
      'y',
      (y - down * (POINT_ARROW + GAP) + (down > 0 ? -6 : 16)).toFixed(2),
    );

    this.caption.textContent = [
      `Deflections are drawn ${short(times)} times their size, positive downwards.`,
      rest ? 'Dashed: where it would rest under these loads.' : '',
      q === 0 ? '' : `Small arrows: a uniform load of ${short(q)} N/m.`,
    ]
      .filter(Boolean)
      .join(' ');
    const largest = w.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
    this.picture.setAttribute(
      'aria-label',
      `The member as it bends now; the largest deflection at a node is ${short(largest)} ${span.deflection.unit}. The table below has every value.`,
    );
  }

  private fillTables(positions: readonly number[]): void {
    const columns = this.span.motion.map((f) => this.column(f.index));
    this.motionTable.fill(positions.map((x, i) => [short(x), ...columns.map((c) => short(c[i]))]));
    this.modeTable.fill(
      this.last!.frequencies.map((o, k) => [String(k + 1), short(hertz(o)), short(o)]),
    );
  }
}
