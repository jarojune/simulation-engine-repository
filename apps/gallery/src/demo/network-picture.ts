/**
 * The drawing of a network in the live demo (network.ts finds it in the snapshot): nodes
 * coloured by one of their values, links as wide as their flow with an arrow the way it runs,
 * and the same numbers in a table. Browser-only.
 */

import {
  type Curve,
  curves,
  fit,
  HEIGHT,
  labelSides,
  type Network,
  type NetworkField,
  type NetworkNames,
  networkNames,
  STILL,
  WIDTH,
} from './network.ts';
import { short } from './spec.ts';

/** Networks up to this many nodes have their names and values written on the drawing. */
const LABELLED = 12;
/** Link widths, in the drawing's units: no flow, and the largest flow. */
const THIN = 1.5;
const THICK = 9;
const DIGITS = 3;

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

const unitText = (f: NetworkField) => (f.unit ? `${f.label}, ${f.unit}` : f.label);
const valueText = (v: number, f: NetworkField) => `${short(v)}${f.unit ? ` ${f.unit}` : ''}`;
/** 'junctions' → 'junction', for one of them. */
const singular = (list: string) => list.replace(/s$/, '');

interface LinkMarks {
  readonly curve: Curve;
  readonly line: SVGPathElement;
  readonly arrow: SVGPathElement;
  readonly label: SVGTextElement | null;
  readonly cell: HTMLTableCellElement;
}

interface NodeMarks {
  readonly shape: SVGElement;
  readonly label: SVGTextElement | null;
  readonly cells: readonly HTMLTableCellElement[];
}

export class NetworkPicture {
  readonly root: HTMLElement;
  private readonly picture = svg('svg', {
    class: 'demo-network',
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    role: 'img',
  });
  private readonly choice = document.createElement('select');
  private readonly min = html('span');
  private readonly max = html('span');
  private readonly flowKey = html('span', 'demo-network-key');
  private readonly kindKey = html('span', 'demo-network-key');
  private readonly hover = html('p', 'demo-hover demo-network-hover');
  private readonly tables = html('div', 'demo-network-tables');
  private nodes: NodeMarks[] = [];
  private links: LinkMarks[] = [];
  private names: NetworkNames | null = null;
  /** What the marks were built from: the model, and each record's placing fields. */
  private builtFrom: { readonly model: unknown; readonly places: readonly number[] } | null = null;
  private last: { readonly nodes: Float32Array; readonly links: Float32Array } | null = null;
  private hovered: { readonly what: 'node' | 'link'; readonly k: number } | null = null;

  constructor(
    private readonly net: Network,
    private readonly colour: (f: number) => readonly [number, number, number],
  ) {
    this.choice.setAttribute('aria-label', 'Node colour');
    for (const f of net.nodeFields) {
      const option = html('option', '', unitText(f));
      option.value = f.key;
      this.choice.append(option);
    }
    this.choice.addEventListener('change', () => this.paint());
    this.root = html(
      'figure',
      'demo-figure',
      this.picture,
      this.hover,
      html(
        'figcaption',
        '',
        this.choice,
        html('div', 'demo-legend', this.min, html('span', 'demo-ramp'), this.max),
        this.kindKey,
        this.flowKey,
      ),
      html('details', 'demo-network-values', html('summary', '', 'Values as a table'), this.tables),
    );
  }

  /** Draw a decoded snapshot of a run on `model`. */
  draw(arrays: Readonly<Record<string, Float32Array>>, model: unknown): void {
    const nodes = arrays[this.net.nodes];
    const links = arrays[this.net.links];
    if (!nodes || !links) return;
    this.last = { nodes: nodes.slice(), links: links.slice() };
    const places = this.places(nodes, links);
    const built = this.builtFrom;
    if (
      !built ||
      built.model !== model ||
      built.places.length !== places.length ||
      places.some((p, i) => p !== built.places[i])
    ) {
      this.build(nodes, links, model);
      this.builtFrom = { model, places };
    }
    this.paint();
  }

  /** The numbers that decide where everything goes: a change of any rebuilds the drawing. */
  private places(nodes: Float32Array, links: Float32Array): number[] {
    const { nodeSize, linkSize, x, y, kind, from, to } = this.net;
    const out = [nodes.length];
    for (let o = 0; o < nodes.length; o += nodeSize)
      out.push(nodes[o + x]!, nodes[o + y]!, kind < 0 ? 0 : nodes[o + kind]!);
    for (let o = 0; o < links.length; o += linkSize) out.push(links[o + from]!, links[o + to]!);
    return out;
  }

  private build(nodes: Float32Array, links: Float32Array, model: unknown): void {
    const { nodeSize, linkSize, x, y, kind, from, to, nodeFields, flow } = this.net;
    const nodeCount = nodes.length / nodeSize;
    const column = (a: Float32Array, size: number, i: number) =>
      Array.from({ length: a.length / size }, (_, k) => a[k * size + i]!);
    const ends = column(links, linkSize, from).map(
      (a, k) => [a, links[k * linkSize + to]!] as const,
    );
    const at = fit(column(nodes, nodeSize, x), column(nodes, nodeSize, y));
    const names = networkNames(model, ends, nodeCount);
    const isSquare = (k: number) => kind >= 0 && nodes[k * nodeSize + kind] !== 0;
    this.names = names;
    this.hovered = null;
    this.showHover();
    const labelled = nodeCount <= LABELLED;
    const radius = Math.min(10, Math.max(3, 60 / Math.sqrt(nodeCount)));

    const lines = svg('g', { class: 'demo-network-links' });
    const shapes = svg('g', { class: 'demo-network-nodes' });
    const texts = svg('g', { class: 'demo-network-labels' });
    const hits = svg('g', { class: 'demo-network-hits' });
    /** An unseen target, larger than its mark, that shows the mark's values. */
    const hit = (e: SVGElement, what: 'node' | 'link', k: number) => {
      e.addEventListener('mouseenter', () => {
        this.hovered = { what, k };
        this.showHover();
      });
      e.addEventListener('mouseleave', () => {
        this.hovered = null;
        this.showHover();
      });
      hits.append(e);
    };
    const row = (name: string, count: number) => {
      const cells = Array.from({ length: count }, () => html('td', 'num'));
      return { cells, row: html('tr', '', html('td', '', name), ...cells) };
    };
    const table = (head: readonly string[], rows: readonly HTMLElement[]) =>
      html(
        'table',
        '',
        html('thead', '', html('tr', '', ...head.map((h, i) => html('th', i ? 'num' : '', h)))),
        html('tbody', '', ...rows),
      );

    const linkRows: HTMLElement[] = [];
    this.links = curves(at, ends).map((curve, k) => {
      const { a, b, control, middle, angle } = curve;
      const d = `M${a.x} ${a.y}Q${control.x} ${control.y} ${b.x} ${b.y}`;
      const line = svg('path', { d, class: 'demo-network-link' });
      const arrow = svg('path', { class: 'demo-network-arrow' });
      lines.append(line, arrow);
      hit(svg('path', { d, class: 'demo-network-hit' }), 'link', k);
      let label: SVGTextElement | null = null;
      if (labelled) {
        // Above a level link, beside an upright one (towards the middle), clear of the arrow.
        const upright = Math.abs(Math.sin((angle * Math.PI) / 180)) > 0.9;
        const left = middle.x > 0.75 * WIDTH;
        label = svg('text', {
          x: middle.x + (upright ? (left ? -14 : 14) : 0),
          y: middle.y + (upright ? 4 : -14),
          'text-anchor': upright ? (left ? 'end' : 'start') : 'middle',
        });
        texts.append(label);
      }
      const [start, end] = ends[k]!;
      const r = row(`${names.links[k]} (${names.nodes[start]} → ${names.nodes[end]})`, 1);
      linkRows.push(r.row);
      return { curve, line, arrow, label, cell: r.cells[0]! };
    });

    const nodeRows: HTMLElement[] = [];
    const sides = labelSides(at, ends);
    this.nodes = at.map((p, k) => {
      const shape = isSquare(k)
        ? svg('rect', { x: p.x - radius, y: p.y - radius, width: 2 * radius, height: 2 * radius })
        : svg('circle', { cx: p.x, cy: p.y, r: radius });
      shapes.append(shape);
      hit(svg('circle', { cx: p.x, cy: p.y, r: Math.max(12, 1.6 * radius) }), 'node', k);
      let label: SVGTextElement | null = null;
      if (labelled) {
        const side = sides[k]!;
        label = svg('text', {
          x: p.x + side.x * (radius + 8),
          y: p.y + (side.y > 0 ? radius + 18 : side.y < 0 ? -radius - 8 : 4),
          'text-anchor': side.x > 0 ? 'start' : side.x < 0 ? 'end' : 'middle',
        });
        texts.append(label);
      }
      const r = row(names.nodes[k]!, nodeFields.length);
      nodeRows.push(r.row);
      return { shape, label, cells: r.cells };
    });

    this.picture.replaceChildren(lines, shapes, texts, hits);
    this.tables.replaceChildren(
      table(['Node', ...nodeFields.map(unitText)], nodeRows),
      table([names.linkList.replace(/^./, (c) => c.toUpperCase()), unitText(flow)], linkRows),
    );
    const listOf = (square: boolean) => names.lists.find((_, k) => isSquare(k) === square);
    this.kindKey.textContent = [
      listOf(false) && `● ${listOf(false)}`,
      listOf(true) && `■ ${listOf(true)}`,
    ]
      .filter(Boolean)
      .join('  ');
  }

  /** Put the last snapshot's numbers on the marks. */
  private paint(): void {
    if (!this.last || !this.names) return;
    const { names } = this;
    const { nodes, links } = this.last;
    const { nodeSize, linkSize, nodeFields, flow } = this.net;
    const field = nodeFields.find((f) => f.key === this.choice.value) ?? nodeFields[0]!;
    let lo = Infinity;
    let hi = -Infinity;
    for (let o = field.index; o < nodes.length; o += nodeSize) {
      if (nodes[o]! < lo) lo = nodes[o]!;
      if (nodes[o]! > hi) hi = nodes[o]!;
    }
    this.nodes.forEach((n, k) => {
      const v = nodes[k * nodeSize + field.index]!;
      const [r, g, b] = this.colour(hi > lo ? (v - lo) / (hi - lo) : 0.5);
      n.shape.setAttribute('fill', `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`);
      if (n.label) n.label.textContent = `${names.nodes[k]}: ${short(v, DIGITS)}`;
      n.cells.forEach((c, i) => {
        c.textContent = short(nodes[k * nodeSize + nodeFields[i]!.index]);
      });
    });
    this.min.textContent = short(lo);
    this.max.textContent = short(hi);

    let most = 0;
    for (let o = flow.index; o < links.length; o += linkSize)
      if (Math.abs(links[o]!) > most) most = Math.abs(links[o]!);
    this.links.forEach((l, k) => {
      const q = links[k * linkSize + flow.index]!;
      const part = most > 0 ? Math.abs(q) / most : 0;
      const still = !(part > STILL);
      const width = THIN + (THICK - THIN) * part;
      l.line.setAttribute('stroke-width', width.toFixed(2));
      l.line.classList.toggle('demo-network-still', still);
      const { middle, angle } = l.curve;
      const s = 6 + 0.9 * width;
      l.arrow.setAttribute(
        'd',
        still ? '' : `M${s} 0L${-0.7 * s} ${0.8 * s}L${-0.7 * s} ${-0.8 * s}Z`,
      );
      l.arrow.setAttribute(
        'transform',
        `translate(${middle.x} ${middle.y}) rotate(${q < 0 ? angle + 180 : angle})`,
      );
      if (l.label) l.label.textContent = still ? '0' : short(Math.abs(q), DIGITS);
      l.cell.textContent = short(q);
    });
    const what = flow.label.toLowerCase();
    this.flowKey.textContent = `Line width: ${what}, up to ${valueText(most, flow)}`;
    this.picture.setAttribute(
      'aria-label',
      `${this.nodes.length} nodes and ${this.links.length} ${names.linkList}; ${field.label.toLowerCase()} from ${short(lo)} to ${valueText(hi, field)}; the largest ${what} is ${valueText(most, flow)}. The table below has every value.`,
    );
    this.showHover();
  }

  private showHover(): void {
    if (!this.hovered || !this.last || !this.names) {
      this.hover.textContent = 'Point at a node or a link for its values.';
      return;
    }
    const { names } = this;
    const { what, k } = this.hovered;
    const { nodeSize, linkSize, nodeFields, flow, from, to } = this.net;
    if (what === 'node') {
      const { nodes } = this.last;
      const values = nodeFields.map(
        (f) => `${f.label.toLowerCase()} ${valueText(nodes[k * nodeSize + f.index]!, f)}`,
      );
      const list = names.lists[k] ? `${singular(names.lists[k]!)} ` : '';
      this.hover.textContent = `${list}${names.nodes[k]}: ${values.join(', ')}`;
      return;
    }
    const { links } = this.last;
    const q = links[k * linkSize + flow.index]!;
    const ends = [from, to].map((i) => names.nodes[links[k * linkSize + i]!]!);
    if (q < 0) ends.reverse();
    this.hover.textContent = `${singular(names.linkList)} ${names.links[k]}, ${ends.join(' → ')}: ${valueText(Math.abs(q), flow)}`;
  }
}
