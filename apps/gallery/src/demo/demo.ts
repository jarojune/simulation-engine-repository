/**
 * The live demo on an engine page (P3-D11): the engine runs in the gallery's Web Worker through
 * SimHost, with controls from its params and inputs, its presets and button actions, readouts
 * with error bars from the runtime's `Averages`, strip charts, and a picture of any snapshot
 * array that is a grid, or of the network, the span (a beam) or the Campbell diagram a snapshot
 * holds. Everything comes from the engine (spec.ts); nothing here names one.
 *
 * The run is recorded (P4-D2) from the last preset or reset: the page's URL holds the run
 * record after `#run=` (run-link.ts), so the link reproduces the run; "Download run record"
 * saves it as JSON; and a record pasted, opened from a file or linked is replayed in place,
 * checked checkpoint by checkpoint, and the run carries on from its end (phase 4, step 6).
 *
 * Browser-only: the page's script calls `mountDemos` once the page has loaded.
 */

import {
  clampParams,
  decodeSnapshot,
  defaultParams,
  jsonEquals,
  type JsonValue,
} from '@simengr/kernel';
import {
  Averages,
  type Frame,
  type RunRecord,
  SimHost,
  type SimStats,
  decodeValues,
} from '@simengr/runtime';
import { CampbellPicture } from './campbell-picture.ts';
import { NetworkPicture } from './network-picture.ts';
import { SpanPicture } from './span-picture.ts';
import { LINK_KEY, MAX_LINK_CHARS, encodeRunLink, linkPayload, readRunRecord } from './run-link.ts';
import {
  type Control,
  type DemoEngine,
  type DemoSpec,
  demoSpec,
  presetModel,
  short,
  type Values,
} from './spec.ts';

/** Each engine's module, loaded only on its own page. */
const LOAD: Readonly<Record<string, () => Promise<DemoEngine>>> = {
  'heat-grid': () => import('@simengr/heat-grid').then((m) => m.heatGrid),
  'thermal-network': () => import('@simengr/thermal-network').then((m) => m.thermalNetwork),
  'quanta-exchange': () => import('@simengr/quanta-exchange').then((m) => m.quantaExchange),
  'monte-carlo': () => import('@simengr/monte-carlo').then((m) => m.monteCarlo),
  'particle-lab': () => import('@simengr/particle-lab').then((m) => m.particleLab),
  'piston-lab': () => import('@simengr/piston-lab').then((m) => m.pistonLab),
  'vibration-lab': () => import('@simengr/vibration-lab').then((m) => m.vibrationLab),
  'pipe-network': () => import('@simengr/pipe-network').then((m) => m.pipeNetwork),
  driveline: () => import('@simengr/driveline').then((m) => m.driveline),
  beam: () => import('@simengr/beam').then((m) => m.beam),
  'torsional-modes': () => import('@simengr/torsional-modes').then((m) => m.torsionalModes),
};

export const DEMO_ENGINES: readonly string[] = Object.keys(LOAD);

const createWorker = () =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'simengr-engines' });

const SPEEDS = [1, 5, 20, 100, 500];
/** Points each strip chart keeps. */
const HISTORY = 300;
/** Readouts and diagnostics refresh at most this often, ms; charts every frame. */
const TEXT_EVERY_MS = 200;
/** Significant figures on a strip chart's axis: fewer than the readouts, so the axis stays quiet. */
const AXIS_DIGITS = 3;
/** Steps between a run record's checkpoints: a minute of the demo fits in a link. */
const CHECKPOINT_EVERY = 1000;
/** While the demo plays, the link follows the run at most this often, ms. */
const LINK_EVERY_MS = 2000;
/** After a change, the link follows this soon, ms. */
const LINK_SOON_MS = 300;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

const withUnit = (text: string, unit: string) => (unit ? `${text} ${unit}` : text);

/** Mount a demo in every `[data-demo]` element of the page. */
export function mountDemos(root: ParentNode = document): void {
  for (const host of root.querySelectorAll<HTMLElement>('[data-demo]')) {
    const id = host.dataset.engine ?? '';
    const load = LOAD[id];
    if (!load) {
      host.textContent = `No live demo for the engine "${id}".`;
      continue;
    }
    load()
      .then((engine) => new Demo(host, engine))
      .catch((err: unknown) => {
        host.textContent = `The live demo could not start: ${String(err)}`;
      });
  }
}

const modelOption = (model: JsonValue | undefined) => (model === undefined ? {} : { model });

const sameModel = (a: JsonValue | undefined, b: JsonValue | undefined) =>
  a === undefined || b === undefined ? a === b : jsonEquals(a, b);

class Demo {
  private readonly spec: DemoSpec;
  /** The run's host: a new one when a preset changes the model, which a run cannot (ADR 0027). */
  private sim: SimHost;
  private readonly averages: Averages;
  private readonly fields = new Map<string, HTMLInputElement | HTMLSelectElement>();
  /** The field being typed in: a frame that arrives must not write over it. */
  private typing: HTMLElement | null = null;
  private readonly rows = new Map<string, HTMLTableRowElement>();
  private readonly charts: StripChart[];
  private readonly grid: GridPicture | null;
  private readonly network: NetworkPicture | null;
  private readonly span: SpanPicture | null;
  private readonly campbell: CampbellPicture | null;
  private readonly playButton: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly diagnostics: HTMLElement;
  private readonly presetSelect: HTMLSelectElement;
  private readonly replayStatus: HTMLElement;
  private readonly linkNote: HTMLElement;
  private readonly fromRecord: HTMLOptionElement;
  private lastText = 0;
  private epoch = -1;
  private lastLink = 0;
  private linkTimer: ReturnType<typeof setTimeout> | null = null;
  /** True while a record is being replayed: the link waits for its end. */
  private replaying = false;
  /** False until the demo is set up: the URL changes only once the person uses the demo. */
  private mounted = false;

  constructor(
    host: HTMLElement,
    private readonly engine: DemoEngine,
  ) {
    this.spec = demoSpec(engine);
    this.averages = new Averages(engine);
    this.sim = new SimHost({
      engine,
      seed: 1,
      stepsPerFrame: 20,
      createWorker,
      ...modelOption(presetModel(engine, this.spec.presets[0])),
    });

    this.playButton = el('button', { type: 'button', class: 'demo-play' }, 'Play');
    this.playButton.addEventListener('click', () => this.togglePlay());
    const stepButton = el('button', { type: 'button' }, 'Step');
    stepButton.addEventListener('click', () => {
      this.sim.step(1);
      this.linkSoon();
    });
    const resetButton = el('button', { type: 'button' }, 'Reset');
    resetButton.addEventListener('click', () => {
      this.restart(() => this.sim.reset());
      this.evaluate();
    });

    const speed = el('select', { 'aria-label': `${this.spec.stepName}s per frame` });
    for (const n of SPEEDS)
      speed.append(el('option', { value: String(n) }, `${n} ${this.spec.stepName}s / frame`));
    speed.value = String(this.sim.stepsPerFrame);
    speed.addEventListener('change', () => this.sim.setSpeed(Number(speed.value)));

    this.presetSelect = el('select', { 'aria-label': 'Preset' });
    for (const p of this.spec.presets)
      this.presetSelect.append(el('option', { value: p.id }, p.label));
    this.fromRecord = el('option', { value: '', disabled: '' }, 'From a run record');
    this.fromRecord.hidden = true;
    this.presetSelect.append(this.fromRecord);
    this.presetSelect.addEventListener('change', () => this.applyPreset(this.presetSelect.value));

    const actions = this.spec.actions.map((a) => {
      const b = el('button', { type: 'button', title: a.name }, a.label);
      b.addEventListener('click', () => {
        this.sim.dispatch(a.name);
        this.evaluate();
        this.linkSoon();
      });
      return b;
    });

    this.status = el('p', { class: 'demo-status', 'aria-live': 'off' });
    this.replayStatus = el('p', { class: 'demo-replay-status', role: 'status' });
    this.replayStatus.hidden = true;
    this.linkNote = el('span', { class: 'demo-link-note' });
    this.diagnostics = el('ul', { class: 'demo-diagnostics' });

    const toolbar = el(
      'div',
      { class: 'demo-toolbar' },
      ...(this.spec.steady ? [] : [this.playButton, stepButton]),
      resetButton,
      ...(this.spec.steady ? [] : [speed]),
      el('label', {}, 'Preset ', this.presetSelect),
    );
    const actionBar = actions.length
      ? el('div', { class: 'demo-actions' }, el('span', {}, 'Actions:'), ...actions)
      : '';

    const controls = el('div', { class: 'demo-controls' });
    if (this.spec.inputs.length)
      controls.append(
        this.controlGroup(
          'Live inputs',
          this.spec.steady ? 'a change is evaluated at once' : 'applied between steps',
          this.spec.inputs,
        ),
      );
    controls.append(
      this.controlGroup(
        'Params',
        this.spec.steady ? 'a change is evaluated at once' : 'a change restarts the averages',
        this.spec.params,
      ),
    );

    this.grid = this.spec.grids.length ? new GridPicture(this.spec) : null;
    this.network = this.spec.network ? new NetworkPicture(this.spec.network, rampColour) : null;
    this.span = this.spec.span ? new SpanPicture(this.spec.span) : null;
    this.campbell = this.spec.campbell ? new CampbellPicture(this.spec.campbell) : null;
    this.charts = this.spec.charts.map(
      (r) => new StripChart(r.label, r.unit, (t) => this.timeText(t)),
    );
    const charts = el('div', { class: 'demo-charts' }, ...this.charts.map((c) => c.root));

    const table = this.readoutTable();

    host.replaceChildren(
      toolbar,
      actionBar,
      this.recordBar(),
      this.replayStatus,
      this.status,
      el(
        'div',
        { class: 'demo-body' },
        el(
          'div',
          { class: 'demo-view' },
          ...[this.grid, this.network, this.span, this.campbell].flatMap((p) =>
            p ? [p.root] : [],
          ),
          charts,
        ),
        controls,
      ),
      this.diagnostics,
      table,
    );

    this.sim.subscribe((frame, stats) => this.onFrame(frame, stats));
    this.applyPreset(this.spec.presets[0]?.id ?? '');
    this.syncFields();
    this.mounted = true;
    const linked = linkPayload(location.href);
    if (linked) void this.open(linked, 'link');
  }

  /** The run record's controls: download, copy the link, and replay one pasted or opened. */
  private recordBar(): HTMLElement {
    const download = el(
      'button',
      { type: 'button', class: 'demo-download' },
      'Download run record',
    );
    download.addEventListener('click', () => void this.download());
    const copy = el('button', { type: 'button', class: 'demo-copy-link' }, 'Copy link');
    copy.addEventListener('click', () => void this.copyLink(copy));

    const pasted = el('textarea', {
      class: 'demo-replay-input',
      rows: '3',
      'aria-label': 'Run record to replay',
      placeholder: 'Paste a run record (JSON) or a link to one',
    });
    const replay = el('button', { type: 'button', class: 'demo-replay-button' }, 'Replay');
    replay.addEventListener('click', () => void this.open(pasted.value, 'paste'));
    const file = el('input', {
      type: 'file',
      accept: '.json,application/json',
      'aria-label': 'Open a run record file',
    });
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      if (f) void f.text().then((text) => this.open(text, 'file'));
      file.value = '';
    });
    const details = el(
      'details',
      { class: 'demo-replay' },
      el('summary', {}, 'Replay a run record'),
      el(
        'p',
        {},
        'A record replays on the engine version that wrote it. Every checkpoint is compared bit for bit, and the run carries on from its end.',
      ),
      pasted,
      el('div', { class: 'demo-toolbar' }, replay, el('label', {}, 'or open a file ', file)),
    );
    return el(
      'div',
      { class: 'demo-record' },
      el('div', { class: 'demo-toolbar' }, download, copy, this.linkNote),
      details,
    );
  }

  /** A steady engine takes one step after each change, which evaluates it (ADR 0031). */
  private evaluate(): void {
    if (this.spec.steady) this.sim.step(1);
  }

  /** Start a fresh recording around a change that starts the run over (a preset, a reset). */
  private restart(change: () => void): void {
    this.sim.stopRecording();
    change();
    this.sim.startRecording({ every: CHECKPOINT_EVERY });
    this.fromRecord.hidden = true;
    this.linkSoon();
  }

  /** Put the run record in the URL soon, after a change. */
  private linkSoon(): void {
    if (!this.mounted) return;
    if (this.linkTimer !== null) clearTimeout(this.linkTimer);
    this.linkTimer = setTimeout(() => {
      this.linkTimer = null;
      void this.updateLink();
    }, LINK_SOON_MS);
  }

  /** A number of steps in words: '1 step', '1,200 sweeps'. */
  private stepCount(steps: number): string {
    return `${steps.toLocaleString('en-GB')} ${this.spec.stepName}${steps === 1 ? '' : 's'}`;
  }

  /** The run so far, in the URL's fragment, unless it is too long for a link. */
  private async updateLink(): Promise<void> {
    if (this.replaying) return;
    this.lastLink = performance.now();
    let record: RunRecord;
    try {
      record = await this.sim.record();
    } catch {
      return; // not recording: nothing to link
    }
    const encoded = await encodeRunLink(record);
    const url = new URL(location.href);
    if (encoded.length > MAX_LINK_CHARS) {
      url.hash = '';
      this.linkNote.textContent = 'This run is too long for a link: download its run record.';
    } else {
      url.hash = `${LINK_KEY}=${encoded}`;
      this.linkNote.textContent = `The link holds this run: ${this.stepCount(record.steps)}.`;
    }
    history.replaceState(history.state, '', url);
  }

  private async download(): Promise<void> {
    let record: RunRecord;
    try {
      record = await this.sim.record();
    } catch (err) {
      return this.report('bad', `No run record to download: ${String(err)}`);
    }
    const blob = new Blob([`${JSON.stringify(record, null, 1)}\n`], { type: 'application/json' });
    const a = el('a', {
      href: URL.createObjectURL(blob),
      download: `${record.engine}-${record.version}-seed${record.seed}-${record.steps}steps.json`,
    });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }

  private async copyLink(button: HTMLButtonElement): Promise<void> {
    await this.updateLink();
    try {
      await navigator.clipboard.writeText(location.href);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Copy the address bar';
    }
    setTimeout(() => (button.textContent = 'Copy link'), 2000);
  }

  private report(kind: 'ok' | 'bad', text: string, ...more: (Node | string)[]): void {
    this.replayStatus.hidden = false;
    this.replayStatus.className = `demo-replay-status demo-replay-${kind}`;
    this.replayStatus.replaceChildren(text, ...more);
  }

  /** Replay a record from a link, a paste or a file, and carry on from its end. */
  private async open(text: string, from: 'link' | 'paste' | 'file'): Promise<void> {
    // Hold the link as it is until the replay is done, so a link that is opened stays put.
    this.replaying = true;
    try {
      await this.replayText(text, from);
    } finally {
      this.replaying = false;
    }
  }

  private async replayText(text: string, from: 'link' | 'paste' | 'file'): Promise<void> {
    let record: RunRecord;
    try {
      record = await readRunRecord(text);
    } catch (err) {
      return this.report('bad', err instanceof Error ? err.message : String(err));
    }
    const engine = this.engine.manifest;
    if (record.engine !== engine.id) {
      // Send the person to the engine's own page, with the record in its link.
      const there = new URL(`../${encodeURIComponent(record.engine)}/`, location.href);
      there.hash = `${LINK_KEY}=${await encodeRunLink(record)}`;
      return this.report(
        'bad',
        `This run record is of the engine "${record.engine}", not ${this.spec.title}. `,
        el('a', { href: there.href }, 'Open it on its own page'),
        '.',
      );
    }
    if (record.version !== engine.version)
      return this.report(
        'bad',
        `This run record was written by ${this.spec.title} ${record.version}; this page runs ${engine.version}. A record replays bit for bit only on the version that wrote it.`,
      );

    this.sim.pause();
    this.playButton.textContent = 'Play';
    this.report('ok', `Replaying ${this.stepCount(record.steps)}…`);
    try {
      const result = await this.sim.replay(record);
      this.epoch = -1;
      this.averages.clear();
      for (const c of this.charts) c.clear();
      this.showPreset(record);
      this.syncFields();
      const source = { link: 'the link', paste: 'the pasted record', file: 'the file' }[from];
      const checkpoints = `${result.compared} checkpoint${result.compared === 1 ? '' : 's'}`;
      if (result.matched)
        this.report(
          'ok',
          `Replayed ${this.stepCount(record.steps)} from ${source}: all ${checkpoints} match bit for bit. The run carries on from here.`,
        );
      else {
        const d = result.difference!;
        this.report(
          'bad',
          d.key === null
            ? `Replayed ${source}, but the checkpoints at ${this.spec.stepName} ${d.step} do not line up.`
            : `Replayed ${source}: it differs at ${this.spec.stepName} ${d.step}, in ${d.key}: recorded ${String(d.recorded)}, replayed ${String(d.replayed)} (${checkpoints} compared).`,
        );
      }
    } catch (err) {
      this.report('bad', err instanceof Error ? err.message : String(err));
    }
    this.linkSoon();
  }

  /** Show the preset the record started from, if its params and model are a preset's. */
  private showPreset(record: RunRecord): void {
    const params = decodeValues(record.params);
    const defaults = defaultParams(this.engine.params) as Values;
    const preset = this.spec.presets.find((p) => {
      const full = clampParams(this.engine.params, { ...defaults, ...p.params }) as Values;
      return (
        Object.keys(full).every((k) => Object.is(full[k], params[k])) &&
        // A record without a model ran on the first example.
        sameModel(record.model ?? presetModel(this.engine, undefined), presetModel(this.engine, p))
      );
    });
    this.fromRecord.hidden = preset !== undefined;
    this.presetSelect.value = preset?.id ?? '';
  }

  private controlGroup(title: string, note: string, controls: readonly Control[]): HTMLElement {
    const box = el(
      'fieldset',
      { class: 'demo-group' },
      el('legend', {}, title, el('small', {}, ` (${note})`)),
    );
    for (const c of controls) {
      const id = `demo-${this.spec.id}-${c.target}-${c.key}`;
      let field: HTMLInputElement | HTMLSelectElement;
      if (c.options) {
        field = el('select', { id });
        for (const o of c.options) field.append(el('option', { value: String(o.value) }, o.label));
      } else {
        field = el('input', {
          id,
          type: 'number',
          min: String(c.min),
          max: String(c.max),
          step: String(c.step),
          inputmode: 'decimal',
        });
      }
      field.addEventListener('input', () => (this.typing = field));
      field.addEventListener('blur', () => (this.typing = null));
      field.addEventListener('change', () => {
        this.typing = null;
        this.onControl(c, field);
      });
      this.fields.set(`${c.target}:${c.key}`, field);
      const label = el(
        'label',
        { for: id },
        c.label,
        c.unit ? el('span', { class: 'demo-unit' }, ` ${c.unit}`) : '',
      );
      box.append(el('div', { class: 'demo-field', 'data-key': c.key }, label, field));
    }
    return box;
  }

  private onControl(c: Control, field: HTMLInputElement | HTMLSelectElement): void {
    const shown = Number(field.value);
    if (!Number.isFinite(shown)) return this.syncFields();
    const si = c.options ? shown : c.fromDisplay(shown);
    if (c.target === 'param') this.sim.setParams({ [c.key]: si });
    else this.sim.setInputs({ [c.key]: si });
    this.evaluate();
    this.syncFields();
    this.linkSoon();
  }

  private applyPreset(id: string): void {
    const preset = this.spec.presets.find((p) => p.id === id);
    const params: Values = { ...defaultParams(this.engine.params), ...(preset?.params ?? {}) };
    this.useModel(presetModel(this.engine, preset));
    this.restart(() => {
      this.sim.setParams(clampParams(this.engine.params, params));
      this.sim.reset();
    });
    this.evaluate();
    this.syncFields();
  }

  /** Run on `model`: on a new host if the run is on another one, at the same speed and seed. */
  private useModel(model: JsonValue | undefined): void {
    const old = this.sim;
    if (sameModel(old.model, model)) return;
    const { running } = old;
    old.destroy();
    this.sim = new SimHost({
      engine: this.engine,
      seed: old.seed,
      stepsPerFrame: old.stepsPerFrame,
      createWorker,
      ...modelOption(model),
    });
    this.epoch = -1;
    this.averages.clear();
    this.sim.subscribe((frame, stats) => this.onFrame(frame, stats));
    if (running) this.sim.play();
  }

  /** Show the host's params and inputs in the controls, and hide irrelevant params. */
  private syncFields(): void {
    const params = this.sim.params;
    const inputs = this.sim.inputs;
    const show = (c: Control, si: number | undefined) => {
      const field = this.fields.get(`${c.target}:${c.key}`);
      if (!field || field === this.typing || si === undefined) return;
      field.value = c.options ? String(si) : String(Number(c.toDisplay(si).toPrecision(6)));
    };
    for (const c of this.spec.params) {
      show(c, params[c.key]);
      const row = this.fields.get(`param:${c.key}`)?.closest<HTMLElement>('.demo-field');
      if (row) row.hidden = !c.relevant(params);
    }
    for (const c of this.spec.inputs) {
      const spec = this.engine.manifest.inputs?.find((i) => i.key === c.key);
      const mirrored = spec?.param !== undefined ? params[spec.param] : undefined;
      show(c, inputs?.[c.key] ?? mirrored ?? spec?.default);
    }
  }

  private readoutTable(): HTMLElement {
    // A deterministic engine (no `se` observables) has no averages, so no column for them.
    const averaged = this.spec.readouts.some((r) => r.se);
    const body = el('tbody');
    for (const r of this.spec.readouts) {
      const row = el(
        'tr',
        { 'data-key': r.key },
        el('td', {}, el('code', {}, r.key)),
        el('td', {}, r.label),
        el('td', { class: 'num' }, '—'),
        ...(averaged ? [el('td', { class: 'num' }, r.se ? '—' : '')] : []),
        el('td', {}, r.unit),
      );
      row.hidden = true;
      this.rows.set(r.key, row);
      body.append(row);
    }
    return el(
      'table',
      { class: 'demo-readouts' },
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', {}, 'Key'),
          el('th', {}, 'Observable'),
          el('th', { class: 'num' }, 'Now'),
          ...(averaged ? [el('th', { class: 'num' }, 'Mean ± standard error')] : []),
          el('th', {}, 'Unit'),
        ),
      ),
      body,
    );
  }

  private togglePlay(): void {
    if (this.sim.running) this.sim.pause();
    else this.sim.play();
    this.playButton.textContent = this.sim.running ? 'Pause' : 'Play';
    this.linkSoon();
  }

  private onFrame(frame: Frame, stats: SimStats): void {
    if (frame.epoch !== this.epoch) {
      this.epoch = frame.epoch;
      for (const c of this.charts) c.clear();
      this.span?.rescale();
    }
    this.averages.push(frame);
    const values: Values = { ...frame.obs, ...frame.measured };
    const t = frame.obs.t ?? frame.seq;
    this.spec.charts.forEach((r, i) => this.charts[i]!.push(t, values[r.key]));
    if (frame.snapshot && (this.grid || this.network || this.span || this.campbell)) {
      try {
        const snap = decodeSnapshot(this.engine.manifest.snapshot!, frame.snapshot);
        this.grid?.draw(snap);
        this.network?.draw(snap.arrays, this.sim.model);
        this.span?.draw(snap, this.sim.params.loadPosition);
        this.campbell?.draw(snap, this.sim.model);
      } catch {
        // A snapshot that does not decode leaves the last picture.
      }
    }
    const now = performance.now();
    if (this.sim.running && !this.replaying && now - this.lastLink > LINK_EVERY_MS)
      void this.updateLink();
    if (now - this.lastText < TEXT_EVERY_MS && this.sim.running) return;
    this.lastText = now;
    this.showText(frame, stats, values);
  }

  /** A time as the engine counts it: seconds, or its `timeUnit` (sweeps, hop attempts). */
  private timeText(t: number): string {
    const unit = this.engine.manifest.timeUnit;
    return unit ? `${short(t)} ${unit}s` : `t = ${short(t)} s`;
  }

  private showText(frame: Frame, stats: SimStats, values: Values): void {
    const t = frame.obs.t;
    const time = t === undefined ? '' : this.timeText(t);
    const { steady } = this.spec;
    this.status.textContent = [
      steady ? '' : time,
      `${stats.mode === 'worker' ? 'in a Web Worker' : 'on the main thread'}`,
      !steady && stats.fps > 0 ? `${Math.round(stats.fps)} frames/s` : '',
      steady ? '' : `${stats.steps} ${this.spec.stepName}s/frame`,
      `seed ${frame.seed}`,
    ]
      .filter(Boolean)
      .join(' · ');

    for (const r of this.spec.readouts) {
      const row = this.rows.get(r.key)!;
      const v = values[r.key];
      row.hidden = v === undefined;
      if (v === undefined) continue;
      const cells = row.cells;
      cells[2]!.textContent = short(v);
      if (r.se) {
        const a = this.averages.get(r.key);
        cells[3]!.textContent = a ? `${short(a.mean)} ± ${short(a.stderr)}` : '—';
      }
    }

    this.diagnostics.replaceChildren(
      ...frame.diagnostics.map((d) =>
        el(
          'li',
          { class: `demo-diagnostic demo-${d.severity}` },
          el('strong', {}, `${d.code}: `),
          d.message,
        ),
      ),
    );
    this.syncFields();
  }
}

/** A sequential one-hue ramp, light to dark (the gallery's blue, 100 to 700). */
const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'].map(
  (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number],
);

function rampColour(f: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, f)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const u = x - i;
  const a = RAMP[i]!;
  const b = RAMP[i + 1]!;
  return [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]), a[2] + u * (b[2] - a[2])];
}

/** A snapshot array that is a grid, one cell per pixel, scaled up; low values light. */
class GridPicture {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly choice: HTMLSelectElement | null;
  private readonly min: HTMLElement;
  private readonly max: HTMLElement;
  private readonly hover: HTMLElement;
  private last: { w: number; h: number; data: Float32Array } | null = null;
  private snap: Parameters<GridPicture['draw']>[0] | null = null;

  constructor(private readonly spec: DemoSpec) {
    this.canvas = el('canvas', { class: 'demo-grid', width: '1', height: '1', role: 'img' });
    this.min = el('span');
    this.max = el('span');
    this.hover = el('span', { class: 'demo-hover' });
    this.choice =
      spec.grids.length > 1
        ? el(
            'select',
            { 'aria-label': 'Snapshot array' },
            ...spec.grids.map((g) => el('option', { value: g.key }, g.key)),
          )
        : null;
    const legend = el(
      'div',
      { class: 'demo-legend' },
      this.min,
      el('span', { class: 'demo-ramp' }),
      this.max,
    );
    this.root = el(
      'figure',
      { class: 'demo-figure' },
      this.canvas,
      el(
        'figcaption',
        {},
        this.choice ?? el('code', {}, spec.grids[0]!.key),
        ' ',
        legend,
        ' ',
        this.hover,
      ),
    );
    this.choice?.addEventListener('change', () => this.snap && this.draw(this.snap));
    this.canvas.addEventListener('mousemove', (e) => this.onHover(e));
    this.canvas.addEventListener('mouseleave', () => (this.hover.textContent = ''));
  }

  draw(snap: {
    header: Readonly<Record<string, number>>;
    arrays: Readonly<Record<string, Float32Array>>;
  }): void {
    this.snap = snap;
    const key = this.choice?.value ?? this.spec.grids[0]!.key;
    const g = this.spec.grids.find((x) => x.key === key)!;
    const w = snap.header[g.width]!;
    const h = snap.header[g.height]!;
    const data = snap.arrays[key];
    if (!data || !(w > 0) || !(h > 0) || data.length < w * h) return;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < w * h; i++) {
      const v = data[i]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = hi > lo ? hi - lo : 1;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const [r, gr, b] = rampColour((data[i]! - lo) / span);
      img.data[4 * i] = r;
      img.data[4 * i + 1] = gr;
      img.data[4 * i + 2] = b;
      img.data[4 * i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    this.min.textContent = short(lo);
    this.max.textContent = short(hi);
    this.canvas.setAttribute(
      'aria-label',
      `${key}, ${w} × ${h}, from ${short(lo)} to ${short(hi)}`,
    );
    this.last = { w, h, data: data.slice(0, w * h) };
  }

  private onHover(e: MouseEvent): void {
    if (!this.last) return;
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * this.last.w);
    const y = Math.floor(((e.clientY - r.top) / r.height) * this.last.h);
    if (x < 0 || y < 0 || x >= this.last.w || y >= this.last.h) return;
    this.hover.textContent = `(${x}, ${y}): ${short(this.last.data[y * this.last.w + x])}`;
  }
}

/** One observable over time: a 2 px line, its own scale, the latest value in its title. */
class StripChart {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly value: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly t: number[] = [];
  private readonly v: number[] = [];
  private hoverX: number | null = null;

  constructor(
    label: string,
    private readonly unit: string,
    private readonly timeText: (t: number) => string,
  ) {
    this.canvas = el('canvas', {
      class: 'demo-chart',
      height: '90',
      role: 'img',
      'aria-label': label,
    });
    this.value = el('span', { class: 'demo-chart-value' });
    this.tip = el('span', { class: 'demo-hover' });
    this.root = el(
      'figure',
      { class: 'demo-strip' },
      el(
        'figcaption',
        {},
        el('span', {}, withUnit(label, unit ? `(${unit})` : '')),
        ' ',
        this.value,
        ' ',
        this.tip,
      ),
      this.canvas,
    );
    this.canvas.addEventListener('mousemove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.hoverX = (e.clientX - r.left) / r.width;
      this.render();
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.hoverX = null;
      this.tip.textContent = '';
      this.render();
    });
  }

  clear(): void {
    this.t.length = 0;
    this.v.length = 0;
    this.render();
  }

  push(t: number, v: number | undefined): void {
    if (v === undefined || !Number.isFinite(v)) return;
    if (this.t.length && t <= this.t[this.t.length - 1]!) return; // a refresh: no new time
    this.t.push(t);
    this.v.push(v);
    if (this.t.length > HISTORY) {
      this.t.shift();
      this.v.shift();
    }
    this.value.textContent = short(v);
    this.render();
  }

  private render(): void {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const cssW = c.clientWidth || 300;
    const cssH = 90;
    if (c.width !== Math.round(cssW * dpr)) c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const style = getComputedStyle(c);
    const ink = style.getPropertyValue('--muted').trim() || '#5b6270';
    const line = style.getPropertyValue('--line').trim() || '#d9d6cf';
    const series = style.getPropertyValue('--series-1').trim() || '#257de0';
    const n = this.t.length;
    const top = 6;
    const bottom = cssH - 6;
    const right = cssW - 4;
    ctx.font = '11px system-ui, sans-serif';
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of this.v) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (hi === lo) {
      hi += Math.abs(hi) * 0.01 || 1;
      lo -= Math.abs(lo) * 0.01 || 1;
    }
    const hiText = short(hi, AXIS_DIGITS);
    const loText = short(lo, AXIS_DIGITS);
    // The plot starts after the wider of the two axis labels.
    const left =
      n < 2
        ? 8
        : Math.ceil(Math.max(ctx.measureText(hiText).width, ctx.measureText(loText).width)) + 10;
    ctx.fillStyle = ink;
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, bottom + 0.5);
    ctx.lineTo(right, bottom + 0.5);
    ctx.stroke();
    if (n < 2) return;
    const t0 = this.t[0]!;
    const t1 = this.t[n - 1]!;
    const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (right - left);
    const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(hiText, left - 6, top);
    ctx.textBaseline = 'bottom';
    ctx.fillText(loText, left - 6, bottom);
    ctx.strokeStyle = series;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const px = x(this.t[i]!);
      const py = y(this.v[i]!);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    if (this.hoverX !== null) {
      const tx = t0 + ((this.hoverX * cssW - left) / (right - left)) * (t1 - t0);
      let k = 0;
      for (let i = 1; i < n; i++) if (Math.abs(this.t[i]! - tx) < Math.abs(this.t[k]! - tx)) k = i;
      const px = x(this.t[k]!);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + 0.5, top);
      ctx.lineTo(px + 0.5, bottom);
      ctx.stroke();
      ctx.fillStyle = series;
      ctx.beginPath();
      ctx.arc(px, y(this.v[k]!), 4, 0, 2 * Math.PI);
      ctx.fill();
      this.tip.textContent = `${this.timeText(this.t[k]!)}: ${withUnit(short(this.v[k]), this.unit)}`;
    }
  }
}
