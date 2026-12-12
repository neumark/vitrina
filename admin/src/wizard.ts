import type { CompanionParams, CompanionResults } from './companion-types';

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
    <h1>Vitrina administration</h1>
    <p role="alert" hidden></p>
    <p data-connect>Start the pinned Vitrina CLI and allow the browser to connect to the local service.
      <button type="button" data-action="status">Retry connection</button>
    </p>
    <p data-root hidden>Local project: <code></code></p>
    <section aria-label="Review plan" hidden>
      <h2></h2><p data-destination></p>
      <button type="button" data-action="cancel">Cancel</button>
      <button type="button" data-action="apply"></button>
      <p>Review and approve the exact change in the Vitrina terminal to continue.</p>
      <ul></ul>
    </section>
    <form data-install hidden>
      <fieldset>
        <legend>Configure the new library</legend>
        <p><label>Site name <input name="name" required maxlength="200"></label></p>
        <p><label>App directory <input name="appPath" value="/vitrina/" required></label></p>
        <p><label>Library directory <input name="libraryPath" value="/" required></label></p>
        <p><label>Accent color (optional) <input name="accent" placeholder="#2459b8"></label></p>
        <p><label>Viewer GitHub release tag <input name="viewerTag" placeholder="v1.0.0" required></label></p>
        <p><label>Viewer archive SHA-256 <input name="viewerSha256" minlength="64" maxlength="64" required></label></p>
        <button type="button" data-action="plan-install">Review local setup</button>
      </fieldset>
    </form>
    <section data-admin hidden>
      <h2></h2>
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
    </section>
    <p role="status" hidden>Waiting for the local Vitrina process…</p>
    <section data-result hidden><h2>Result</h2><pre></pre></section>`;
  const query = <T extends HTMLElement = HTMLElement>(selector: string) => main.querySelector<T>(selector)!;
  const install = query<HTMLFormElement>('[data-install]');
  const rollback = query<HTMLFormElement>('[data-rollback]');
  const alert = query('[role=alert]');
  const review = query('[aria-label="Review plan"]');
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
    }
  }

  async function status() {
    const state = await request('status', {});
    query('h1').textContent = state.mode === 'install' ? 'Install Vitrina' : 'Vitrina administration';
    query('[data-connect]').hidden = true;
    query('[data-root]').hidden = false;
    query('[data-root] code').textContent = state.root;
    install.hidden = state.mode !== 'install';
    query('[data-admin]').hidden = state.mode !== 'admin';
    query('[data-admin] h2').textContent = state.name ?? '';
    query('[data-credentials]').textContent = state.credentialsConfigured
      ? 'Storage Box read credentials are configured.'
      : 'Enter Storage Box read credentials locally in the ignored .env file.';
  }

  function cancel() {
    planned = undefined;
    review.hidden = true;
  }

  async function plan(action: Action, work: Promise<Plan>) {
    cancel();
    const response = await work;
    const { entryPoint, appId, files, paths, okfPaths } = response.plan;
    planned = { action, response };
    query('[aria-label="Review plan"] h2').textContent = `Review ${action}`;
    query('[data-action=apply]').textContent = `Request ${action}`;
    query('[data-destination]').textContent = [entryPoint && `Live entry: ${entryPoint}`, appId && `Release: ${appId}`].filter(Boolean).join(' · ');
    const items = [...(files ?? []), ...(paths ?? []), ...(okfPaths ?? [])].map(path => {
      const item = document.createElement('li');
      item.textContent = path;
      return item;
    });
    query('[aria-label="Review plan"] ul').replaceChildren(...items);
    review.hidden = false;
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
      showResult(await request(action, { approval: response.approval }));
      await status();
    }),
    'plan-install': () => reviewForm(install, 'install'),
    'plan-stage': () => void run(() => plan('stage', request('plan-stage', {}))),
    'plan-deploy': () => void run(() => plan('deploy', request('plan-deploy', {}))),
    'plan-rollback': () => reviewForm(rollback, 'rollback'),
  };
  for (const action of ['check-sources', 'check-inventory', 'index-status', 'refresh'] as const) {
    actions[action] = () => void run(async () => showResult(await request(action, {})));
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
