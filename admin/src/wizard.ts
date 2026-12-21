import type { CompanionParams, CompanionResults } from './companion-types';
import { style } from './style.ts';

type Request = <K extends keyof CompanionParams>(operation: K, params: CompanionParams[K]) => Promise<CompanionResults[K]>;
type Action = 'install' | 'stage' | 'deploy' | 'rollback';
type Plan = {
  approval: string;
  plan: { files?: string[]; paths?: string[]; okfPaths?: string[]; entryPoint?: string; appId?: string };
};

export function mountWizard(request: Request) {
  const main = document.createElement('main');
  // Static template only. Project data, plans, errors and results use textContent.
  main.innerHTML = `
    <style>${style}</style>
    <header><h1>Vitrina administration</h1><h2 data-name></h2></header>
    <p role="alert" hidden></p>
    <p data-connect>Start the pinned Vitrina CLI and allow the browser to connect to the local service.
      <button type="button" data-action="status">Retry connection</button>
    </p>
    <section data-case hidden>
      <h3>What’s in the display case?</h3>
      <p>Choose the first collection visitors see on the home page.</p>
      <div class="case" hidden>
        <div class="glass" aria-hidden="true"><div class="objects"></div></div>
        <div class="shelf"></div>
        <div class="caption"><div><strong></strong><p></p></div><small>Collection preview · illustrative covers</small></div>
      </div>
      <div class="controls" hidden>
        <label>Opening collection<select></select></label>
        <button class="primary" type="button" data-action="save-case">Save selection</button>
      </div>
      <p data-note></p>
      <p data-saved aria-live="polite"></p>
    </section>
    <section aria-label="Review plan" hidden>
      <h2></h2><p data-destination></p>
      <button type="button" data-action="cancel">Cancel</button>
      <button class="primary" type="button" data-action="apply"></button>
      <ul></ul>
    </section>
    <form data-install hidden>
      <p>Local project: <code></code></p>
      <fieldset>
        <legend>Configure the new library</legend>
        <p><label>Site name <input name="name" required maxlength="200"></label></p>
        <p><label>App directory <input name="appPath" value="/vitrina/" required></label></p>
        <p><label>Library directory <input name="libraryPath" value="/" required></label></p>
        <p><label>Accent color (optional) <input name="accent" placeholder="#2459b8"></label></p>
        <p><label>Viewer GitHub release tag <input name="viewerTag" placeholder="v1.0.0" required></label></p>
        <p><label>Viewer archive SHA-256 <input name="viewerSha256" minlength="64" maxlength="64" required></label></p>
        <button class="primary" type="button" data-action="plan-install">Review local setup</button>
      </fieldset>
    </form>
    <details data-admin hidden>
      <summary>Project and publishing</summary>
      <p data-root>Local project: <code></code></p>
      <p data-credentials></p>
      <p>Configure the write transport locally and commit reviewed OKF before preparing the catalog.</p>
      <p>
        <button type="button" data-action="check-sources">Check read access</button>
        <button type="button" data-action="check-inventory">Check inventory transport</button>
        <button type="button" data-action="index-status">Index freshness</button>
      </p>
      <p>
        <button type="button" data-action="refresh">Prepare viewer and catalog</button>
        <button type="button" data-action="plan-stage">Review staging</button>
        <button type="button" data-action="plan-deploy">Review activation</button>
      </p>
      <form data-rollback>
        <label>Retained app release ID <input name="appId" required pattern="[a-f0-9]{24}"></label>
        <button type="button" data-action="plan-rollback">Review rollback</button>
      </form>
    </details>
    <p role="status" hidden>Waiting for the local Vitrina process…</p>
    <section data-result hidden><h2>Result</h2><pre></pre></section>`;
  const query = <T extends HTMLElement = HTMLElement>(selector: string) => main.querySelector<T>(selector)!;
  const install = query<HTMLFormElement>('[data-install]');
  const rollback = query<HTMLFormElement>('[data-rollback]');
  const alert = query('[role=alert]');
  const review = query('[aria-label="Review plan"]');
  const select = query<HTMLSelectElement>('select');
  const save = query<HTMLButtonElement>('[data-action=save-case]');
  let choices: CompanionResults['case-options'] | undefined;
  let busy = false;
  let planned: { action: Action; response: Plan } | undefined;

  function showResult(value: unknown) {
    query('[data-result]').hidden = false;
    query('[data-result] pre').textContent = JSON.stringify(value, null, 2);
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    alert.hidden = true;
    query('[role=status]').hidden = false;
    for (const button of main.querySelectorAll('button')) button.disabled = true;
    try { await task(); }
    catch (error) {
      alert.textContent = error instanceof Error ? error.message : 'Vitrina operation failed';
      alert.hidden = false;
    } finally {
      busy = false;
      query('[role=status]').hidden = true;
      for (const button of main.querySelectorAll('button')) button.disabled = false;
      updateControls();
    }
  }

  async function status() {
    const state = await request('status', {});
    query('h1').textContent = state.mode === 'install' ? 'Install Vitrina' : 'Vitrina administration';
    query('[data-connect]').hidden = true;
    query('[data-root] code').textContent = state.mode === 'admin' ? state.root : '';
    query('[data-install] code').textContent = state.mode === 'install' ? state.root : '';
    install.hidden = state.mode !== 'install';
    query('[data-admin]').hidden = state.mode !== 'admin';
    query('[data-name]').textContent = state.name ?? '';
    query('[data-credentials]').textContent = state.credentialsConfigured
      ? 'Storage Box read credentials are configured.'
      : 'Configure the subvolume SSH key in .vitrina/operator.json or check legacy WebDAV credentials.';
    if (state.mode === 'admin') await loadCase();
  }

  function updateControls() {
    select.disabled = busy || !choices?.writable;
    save.disabled = select.disabled || select.value === choices?.selected;
  }

  function preview() {
    const collection = choices?.collections.find(item => item.path === select.value) ?? choices?.collections[0];
    query('.case').hidden = !collection;
    if (!collection) return;
    query('.caption strong').textContent = collection.title;
    query('.caption p').textContent = `${collection.count} ${collection.count === 1 ? 'item' : 'items'} · ${collection.path}`;
    const symbols = { video: '▶', tree: '♧', photo: '', audio: '♫', document: 'DOC' };
    const kinds = (Object.keys(symbols) as (keyof typeof symbols)[]).filter(kind => collection.kinds.includes(kind));
    query('.objects').replaceChildren(...kinds.slice(0, 3).map(kind => {
      const cover = document.createElement('div'), label = document.createElement('span');
      cover.className = `object ${kind}`;
      label.textContent = symbols[kind];
      cover.append(label);
      return cover;
    }));
  }

  async function loadCase() {
    choices = undefined;
    query('[data-case]').hidden = true;
    const result = await request('case-options', { offset: 0 });
    while (result.collections.length < result.total) {
      const next = await request('case-options', { offset: result.collections.length });
      if (!next.collections.length || next.total !== result.total) throw new Error('Catalog changed. Reload the project.');
      result.collections.push(...next.collections);
    }
    choices = result;
    const available = result.collections.some(item => item.path === result.selected);
    const titles = new Set<string>(), duplicates = new Set<string>();
    for (const { title } of result.collections) {
      if (titles.has(title)) duplicates.add(title);
      titles.add(title);
    }
    select.replaceChildren(new Option('Automatic', ''), ...result.collections.map(({ title, path }) =>
      new Option(duplicates.has(title) ? `${title} · ${path}` : title, path)));
    select.value = available ? result.selected : '';
    query('[data-case]').hidden = false;
    query('.controls').hidden = !result.total && !result.selected;
    save.hidden = !result.writable;
    query('[data-note]').textContent = [
      !result.indexed ? 'Prepare the viewer and catalog under Project and publishing to list collections.'
        : !result.total ? 'No collections yet. The case uses files at the library root when available.'
        : 'Automatic starts with the collection that has the widest mix of media.',
      result.selected && !available ? 'The saved collection is unavailable. The viewer will use Automatic.' : '',
      !result.writable ? 'Read-only connection.' : '',
    ].filter(Boolean).join(' ');
    preview();
  }
  select.addEventListener('change', () => {
    cancel();
    query('[data-saved]').textContent = '';
    preview();
  });

  function cancel() {
    planned = undefined;
    review.hidden = true;
    updateControls();
  }

  async function plan(action: Action, work: Promise<Plan>) {
    cancel();
    const response = await work;
    const { entryPoint, appId, files, paths, okfPaths } = response.plan;
    planned = { action, response };
    query('[aria-label="Review plan"] h2').textContent = `Review ${action}`;
    query('[data-action=apply]').textContent = {
      install: 'Create project', stage: 'Stage release', deploy: 'Activate release', rollback: 'Roll back release',
    }[action];
    query('[data-destination]').textContent = [entryPoint && `Live entry: ${entryPoint}`, appId && `Release: ${appId}`].filter(Boolean).join(' · ');
    const items = [...(files ?? []), ...(paths ?? []), ...(okfPaths ?? [])].map(path => {
      const item = document.createElement('li');
      item.textContent = path;
      return item;
    });
    query('[aria-label="Review plan"] ul').replaceChildren(...items);
    review.hidden = false;
    review.scrollIntoView({ block: 'nearest' });
  }

  function reviewForm(form: HTMLFormElement, action: 'install' | 'rollback') {
    if (busy || !form.reportValidity()) return;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '');
    void run(() => action === 'install' ? plan(action, request('plan-install', {
      name: text('name'), appPath: text('appPath'), libraryPath: text('libraryPath'),
      accent: text('accent'), viewerTag: text('viewerTag'), viewerSha256: text('viewerSha256'),
    })) : plan(action, request('plan-rollback', { appId: text('appId') })));
  }

  const actions: Record<string, () => void> = {
    status: () => void run(status),
    cancel,
    apply: () => void run(async () => {
      if (!planned) return;
      const { action, response } = planned;
      cancel();
      const result = await request(action, { approval: response.approval });
      showResult(result);
      await status();
    }),
    'plan-install': () => reviewForm(install, 'install'),
    'save-case': () => void run(async () => {
      cancel();
      const { approval } = await request('plan-case', { path: select.value });
      await request('case', { approval });
      await loadCase();
      query('[data-saved]').textContent = 'Saved locally. Prepare the viewer and catalog, then review activation to publish.';
    }),
    'plan-stage': () => void run(() => plan('stage', request('plan-stage', {}))),
    'plan-deploy': () => void run(() => plan('deploy', request('plan-deploy', {}))),
    'plan-rollback': () => reviewForm(rollback, 'rollback'),
  };
  for (const action of ['check-sources', 'check-inventory', 'index-status', 'refresh'] as const) {
    actions[action] = () => void run(async () => {
      cancel();
      showResult(await request(action, {}));
      if (action === 'refresh') await loadCase();
    });
  }
  for (const button of main.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    button.addEventListener('click', actions[button.dataset.action!]);
  }
  // Opaque stages lack allow-forms, so handle Enter without native submission.
  for (const [form, action] of [[install, 'install'], [rollback, 'rollback']] as const) {
    form.addEventListener('submit', event => event.preventDefault());
    form.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        reviewForm(form, action);
      }
    });
  }
  document.body.append(main);
  void run(status);
}
