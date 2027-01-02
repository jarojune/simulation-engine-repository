/**
 * The drawing of a Campbell diagram in the live demo (campbell.ts finds it in the snapshot):
 * natural frequencies as level lines, orders as lines through the origin, and a dot at each
 * critical speed, filled if the operating range meets it; or the shape of one mode along the line;
 * and the same numbers in tables. Browser-only.
 */

import {
  type Campbell,
  type Critical,
  type Diagram,
  diagram,
  exit,
  HEIGHT,
  namesIn,
  place,
  PLOT,
  read,
  type Snap,
  spread,
  ticks,
  WIDTH,
} from './campbell.ts';
import { short } from './spec.ts';

/** Diagrams of up to this many orders, and lines of up to this many inertias, are labelled. */
const LABELLED = 8;
/** Room a label needs: across, above the plot, and down. */
const ACROSS = 86;
const DOWN = 15;
/** How far a mode's largest angle is drawn from the line at rest. */
const SWING = 110;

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

const hertz = (omega: number) => omega / (2 * Math.PI);
const perMinute = (omega: number) => (60 * omega) / (2 * Math.PI);
const rate = (omega: number) => `${short(omega)} rad/s (${short(hertz(omega))} Hz)`;
const turning = (omega: number) => `${short(omega)} rad/s (${short(perMinute(omega))} r/min)`;

function table(
  className: string,
  head: readonly string[],
  rows: readonly (readonly string[])[],
  words: number,
): HTMLTableElement {
  const kind = (i: number) => (i < words ? '' : 'num');
  return html(
    'table',
    className,
    html('thead', '', html('tr', '', ...head.map((h, i) => html('th', kind(i), h)))),
    html(
      'tbody',
      '',
      ...rows.map((r) => html('tr', '', ...r.map((c, i) => html('td', kind(i), c)))),
    ),
  );
}

export class CampbellPicture {
  readonly root: HTMLElement;
  private readonly choice = document.createElement('select');
  private readonly picture = svg('svg', {
    class: 'demo-campbell',
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    role: 'img',
  });
  private readonly caption = html('span', 'demo-campbell-caption');
  private readonly hover = html('p', 'demo-campbell-hover');
  private readonly tables = html('div', 'demo-network-tables');
  private last: { readonly snap: Snap; readonly model: unknown } | null = null;

  constructor(private readonly campbell: Campbell) {
    this.choice.setAttribute('aria-label', 'What to draw');
    this.choice.addEventListener('change', () => this.paint());
    this.root = html(
      'figure',
      'demo-figure',
      campbell.shapes ? html('label', 'demo-campbell-choice', 'Show ', this.choice) : '',
      this.picture,
      this.hover,
      html('figcaption', '', this.caption),
      html('details', 'demo-network-values', html('summary', '', 'Values as a table'), this.tables),
    );
  }

  /** Draw a decoded snapshot, with the names the run's model gives. */
  draw(snap: Snap, model: unknown): void {
    this.last = {
      snap: {
        header: { ...snap.header },
        arrays: Object.fromEntries(Object.entries(snap.arrays).map(([k, a]) => [k, a.slice()])),
      },
      model,
    };
    this.paint();
  }

  private names(list: string, count: number, one: string): string[] {
    return namesIn(this.last!.model, list, count, one);
  }

  private paint(): void {
    if (!this.last) return;
    const d = diagram(this.campbell, this.last.snap);
    const orders = this.names('orders', d.slopes.length, 'order');
    const picked = Number(this.choice.value) || 0;
    this.choice.replaceChildren(
      ...['Campbell diagram', ...d.frequencies.map((f, k) => `Mode ${k + 1}: ${rate(f)}`)].map(
        (text, k) => {
          const o = html('option', '', text);
          o.value = String(k);
          return o;
        },
      ),
    );
    const mode = picked <= d.frequencies.length ? picked : 0;
    this.choice.value = String(mode);
    this.hover.textContent = '';
    if (mode > 0) this.paintShape(d, mode - 1);
    else this.paintDiagram(d, orders);
    this.fillTables(d, orders);
  }

  private paintDiagram(d: Diagram, orders: readonly string[]): void {
    const { left, right, top, bottom } = PLOT;
    const text = (x: number, y: number, s: string, anchor = 'start', name = '') =>
      svg('text', { x: x.toFixed(1), y: y.toFixed(1), 'text-anchor': anchor, class: name }, s);
    const line = (name: string, x1: number, y1: number, x2: number, y2: number) =>
      svg('path', {
        class: name,
        d: `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`,
      });
    const out: SVGElement[] = [];

    if (d.range) {
      const [a, b] = d.range.map((s) => place(d, s, 0).x) as [number, number];
      out.push(
        svg('rect', {
          class: 'demo-campbell-range',
          x: a,
          y: top,
          width: Math.max(1, b - a),
          height: bottom - top,
        }),
      );
    }
    for (const s of ticks(d.top.speed)) {
      const { x } = place(d, s, 0);
      out.push(
        line('demo-campbell-tick', x, bottom, x, bottom + 5),
        text(x, bottom + 18, short(s), 'middle', 'demo-campbell-axis'),
      );
    }
    for (const f of ticks(d.top.frequency)) {
      const { y } = place(d, 0, f);
      out.push(
        line('demo-campbell-grid', left, y, right, y),
        text(left - 7, y + 4, short(f), 'end', 'demo-campbell-axis'),
      );
    }
    out.push(
      text((left + right) / 2, HEIGHT - 7, 'Running speed, rad/s', 'middle', 'demo-campbell-axis'),
      svg(
        'text',
        {
          class: 'demo-campbell-axis',
          'text-anchor': 'middle',
          transform: `translate(13 ${(top + bottom) / 2}) rotate(-90)`,
        },
        'Frequency, rad/s',
      ),
    );

    const exits = d.slopes.map((slope) => exit(d, slope));
    const origin = place(d, 0, 0);
    for (const e of exits) out.push(line('demo-campbell-order', origin.x, origin.y, e.x, e.y));
    const levels = d.frequencies
      .map((f, k) => ({ k, y: place(d, 0, f).y }))
      .filter(({ y }) => y >= top);
    for (const { y } of levels) out.push(line('demo-campbell-mode', left, y, right, y));
    if (d.speed <= d.top.speed) {
      const { x } = place(d, d.speed, 0);
      out.push(line('demo-campbell-speed', x, top, x, bottom));
    }

    // Names, each in the plain ink: orders where their lines leave, modes at the right edge.
    const named = d.slopes.length <= LABELLED;
    const atRight = [
      ...levels.map(({ k, y }) => ({ y, s: `Mode ${k + 1}` })),
      ...(named
        ? exits.flatMap((e, j) => (e.side === 'right' ? [{ y: e.y, s: orders[j]! }] : []))
        : []),
    ];
    spread(
      atRight.map((l) => l.y),
      DOWN,
      top,
      bottom,
    ).forEach((y, i) => out.push(text(right + 6, y + 4, atRight[i]!.s)));
    if (named) {
      const rows: number[] = [];
      exits
        .map((e, j) => ({ ...e, s: orders[j]! }))
        .filter((e) => e.side === 'top')
        .sort((a, b) => a.x - b.x)
        .forEach((e) => {
          let row = rows.findIndex((x) => e.x - x >= ACROSS);
          if (row < 0) row = rows.length;
          rows[row] = e.x;
          out.push(text(e.x, top - 6 - DOWN * Math.min(row, 2), e.s, 'middle'));
        });
    }

    for (const c of d.criticals) {
      const p = place(d, c.speed, c.frequency);
      if (p.x > right || p.y < top) continue;
      const says = this.says(c, orders);
      const dot = svg('circle', {
        class: c.inRange ? 'demo-campbell-dot demo-campbell-met' : 'demo-campbell-dot',
        cx: p.x.toFixed(2),
        cy: p.y.toFixed(2),
        r: 5,
      });
      const hit = svg(
        'circle',
        { class: 'demo-campbell-hit', cx: p.x.toFixed(2), cy: p.y.toFixed(2), r: 13 },
        svg('title', {}, says),
      );
      hit.addEventListener('mouseenter', () => (this.hover.textContent = says));
      hit.addEventListener('mouseleave', () => (this.hover.textContent = ''));
      out.push(dot, hit);
    }
    this.picture.replaceChildren(...out);

    const hidden = d.frequencies.length - levels.length;
    const met = d.criticals.filter((c) => c.inRange).length;
    this.caption.textContent = [
      'Level lines: natural frequencies. Sloping dashed lines: the orders, each a fixed number of swings per turn. Dots: critical speeds, where they meet; filled if the operating range (shaded) meets one or comes within the margin of it.',
      'Upright line: the running speed.',
      hidden > 0
        ? `${hidden} higher mode${hidden === 1 ? ' is' : 's are'} above the top: see the table.`
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    this.picture.setAttribute(
      'aria-label',
      `Campbell diagram: ${d.frequencies.length} modes and ${d.slopes.length} orders, running at ${turning(d.speed)}. The operating range meets ${met} critical speed${met === 1 ? '' : 's'}. The table below lists them all.`,
    );
  }

  private says(c: Critical, orders: readonly string[]): string {
    return `${orders[c.order]} meets mode ${c.mode + 1} at ${turning(c.speed)}${c.inRange ? ', in the operating range or within the margin of it' : ''}.`;
  }

  private paintShape(d: Diagram, mode: number): void {
    const { snap } = this.last!;
    const s = this.campbell.shapes!;
    const at = read(snap, s.position);
    const n = at.length;
    const angles = [...(snap.arrays[s.angles] ?? [])].slice(mode * n, (mode + 1) * n);
    const names = this.names('inertias', n, 'inertia');
    const { left } = PLOT;
    const right = WIDTH - left;
    const middle = HEIGHT / 2;
    const x = (i: number) => left + at[i]! * (right - left);
    const y = (i: number) => middle - angles[i]! * SWING;
    const from = read(snap, s.from);
    const to = read(snap, s.to);
    const springs = from
      .map(
        (a, k) =>
          `M${x(a).toFixed(2)} ${y(a).toFixed(2)}L${x(to[k]!).toFixed(2)} ${y(to[k]!).toFixed(2)}`,
      )
      .join('');
    // Neighbours along the line that no spring joins are joined by a gear.
    const along = at.map((_, i) => i).sort((a, b) => at[a]! - at[b]!);
    const sprung = new Set(from.flatMap((a, k) => [`${a} ${to[k]}`, `${to[k]} ${a}`]));
    const gears = along
      .slice(1)
      .map((b, i) => [along[i]!, b] as const)
      .filter(([a, b]) => !sprung.has(`${a} ${b}`))
      .map(
        ([a, b]) => `M${x(a).toFixed(2)} ${y(a).toFixed(2)}L${x(b).toFixed(2)} ${y(b).toFixed(2)}`,
      )
      .join('');
    this.picture.replaceChildren(
      svg('path', { class: 'demo-campbell-grid', d: `M${left} ${middle}H${right}` }),
      svg('path', {
        class: 'demo-campbell-stem',
        d: at.map((_, i) => `M${x(i).toFixed(2)} ${middle}V${y(i).toFixed(2)}`).join(''),
      }),
      svg('path', { class: 'demo-campbell-order', d: gears }),
      svg('path', { class: 'demo-campbell-shape', d: springs }),
      ...at.map((_, i) =>
        svg(
          'circle',
          { class: 'demo-campbell-inertia', cx: x(i).toFixed(2), cy: y(i).toFixed(2), r: 6 },
          svg('title', {}, `${names[i]}: ${short(angles[i])}`),
        ),
      ),
      ...(n <= LABELLED
        ? at.map((_, i) =>
            svg(
              'text',
              {
                x: x(i).toFixed(1),
                y: (y(i) + (angles[i]! >= 0 ? -12 : 22)).toFixed(1),
                'text-anchor': 'middle',
              },
              names[i]!,
            ),
          )
        : []),
    );
    this.caption.textContent = `Mode ${mode + 1} at ${rate(d.frequencies[mode]!)}: the angle each inertia swings to, at its own shaft, over the largest. Solid: springs, which twist. Dashed: gears, where the angle changes by the ratio. Only the shape means anything: a mode has no size of its own.`;
    this.picture.setAttribute(
      'aria-label',
      `The shape of mode ${mode + 1}: ${names.map((name, i) => `${name} ${short(angles[i])}`).join(', ')}`,
    );
  }

  private fillTables(d: Diagram, orders: readonly string[]): void {
    const s = this.campbell.shapes;
    const open = this.tables;
    open.replaceChildren(
      table(
        'demo-campbell-criticals',
        ['Order', 'Mode', 'Critical speed, rad/s', 'r/min', 'In range'],
        [...d.criticals]
          .sort((a, b) => a.speed - b.speed)
          .map((c) => [
            orders[c.order]!,
            String(c.mode + 1),
            short(c.speed),
            short(perMinute(c.speed)),
            c.inRange ? 'yes' : 'no',
          ]),
        2,
      ),
      table(
        'demo-campbell-modes',
        ['Mode', 'Frequency, rad/s', 'Hz'],
        d.frequencies.map((f, k) => [String(k + 1), short(f), short(hertz(f))]),
        1,
      ),
    );
    if (!s) return;
    const torques = read(this.last!.snap, s.torque);
    const names = this.names('springs', torques.length, 'spring');
    open.append(
      table(
        'demo-campbell-torques',
        ['Spring', 'Torque now, N·m'],
        torques.map((t, i) => [names[i]!, short(t)]),
        1,
      ),
    );
  }
}
