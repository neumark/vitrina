// Vitrina installation and administration UI ([VIT-45](../../tickets/VIT-45.md)).
import React, { useEffect, useState } from 'react';
import type { CompanionParams, CompanionResults } from './companion-types';

type Request = <K extends keyof CompanionParams>(operation: K, params: CompanionParams[K]) => Promise<CompanionResults[K]>;
type Action = 'install' | 'stage' | 'deploy' | 'rollback';
type Plan = {
  approval: string;
  plan: { files?: string[]; paths?: string[]; okfPaths?: string[]; entryPoint?: string; appId?: string };
};

export function Wizard({ request }: { request: Request }) {
  const [status, setStatus] = useState<CompanionResults['status']>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<unknown>();
  const [review, setReview] = useState<{ action: Action; response: Plan }>();

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await task(); }
    catch (error) { setError(error instanceof Error ? error.message : 'Vitrina operation failed'); }
    finally { setBusy(false); }
  }
  const load = () => run(async () => setStatus(await request('status', {})));
  useEffect(() => { void load(); }, []);

  function plan(action: Action, work: () => Promise<Plan>) {
    setReview(undefined);
    return run(async () => setReview({ action, response: await work() }));
  }
  function perform(action: 'check-sources' | 'check-inventory' | 'index-status' | 'refresh') {
    return run(async () => setResult(await request(action, {})));
  }
  function reviewForm(form: HTMLFormElement | null, action: 'install' | 'rollback') {
    if (busy || !form?.reportValidity()) return;
    const data = new FormData(form);
    const text = (field: string) => String(data.get(field) ?? '');
    if (action === 'rollback') {
      void plan(action, () => request('plan-rollback', { appId: text('appId') }));
    } else {
      void plan(action, () => request('plan-install', {
        name: text('name'), appPath: text('appPath'), libraryPath: text('libraryPath'),
        accent: text('accent'), viewerTag: text('viewerTag'), viewerSha256: text('viewerSha256'),
      }));
    }
  }
  function reviewOnEnter(event: React.KeyboardEvent<HTMLFormElement>, action: 'install' | 'rollback') {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    reviewForm(event.currentTarget, action);
  }

  return <main>
    <h1>{status?.mode === 'install' ? 'Install Vitrina' : 'Vitrina administration'}</h1>
    {error && <p role="alert">{error}</p>}
    {!status && <p>Start the pinned Vitrina CLI and allow the browser to connect to the local service. <button disabled={busy} onClick={() => void load()}>Retry connection</button></p>}
    {status && <p>Local project: <code>{status.root}</code></p>}
    {review && <section aria-label="Review plan">
      <h2>Review {review.action}</h2>
      {review.response.plan.entryPoint && <p>Live entry: <code>{review.response.plan.entryPoint}</code></p>}
      {review.response.plan.appId && <p>Release: <code>{review.response.plan.appId}</code></p>}
      <button type="button" disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>{' '}
      <button type="button" disabled={busy} onClick={() => void run(async () => {
        setReview(undefined);
        setResult(await request(review.action, { approval: review.response.approval }));
        setStatus(await request('status', {}));
      })}>Request {review.action}</button>
      <p>Review and approve the exact change in the Vitrina terminal to continue.</p>
      <ul>{[...(review.response.plan.files || []), ...(review.response.plan.paths || []), ...(review.response.plan.okfPaths || [])]
        .map((path, i) => <li key={i}><code>{path}</code></li>)}</ul>
    </section>}
    {status?.mode === 'install' && <form onSubmit={event => event.preventDefault()} onKeyDown={event => reviewOnEnter(event, 'install')}>
      <fieldset disabled={busy}>
        <legend>Configure the new library</legend>
        <p><label>Site name <input name="name" required maxLength={200} /></label></p>
        <p><label>App directory <input name="appPath" defaultValue="/vitrina/" required /></label></p>
        <p><label>Library directory <input name="libraryPath" defaultValue="/" required /></label></p>
        <p><label>Accent color (optional) <input name="accent" placeholder="#2459b8" /></label></p>
        <p><label>Viewer GitHub release tag <input name="viewerTag" placeholder="v1.0.0" required /></label></p>
        <p><label>Viewer archive SHA-256 <input name="viewerSha256" minLength={64} maxLength={64} required /></label></p>
        <button type="button" onClick={event => reviewForm(event.currentTarget.form, 'install')}>Review local setup</button>
      </fieldset>
    </form>}
    {status?.mode === 'admin' && <section>
      <h2>{status.name}</h2>
      <p>{status.credentialsConfigured ? 'Storage Box read credentials are configured.' : 'Enter Storage Box read credentials locally in the ignored .env file.'}</p>
      <p>Configure the write transport locally and commit reviewed OKF before preparing the catalog.</p>
      <p><button disabled={busy} onClick={() => void perform('check-sources')}>Check read access</button>{' '}
        <button disabled={busy} onClick={() => void perform('check-inventory')}>Check inventory transport</button>{' '}
        <button disabled={busy} onClick={() => void perform('index-status')}>Index freshness</button></p>
      <p><button disabled={busy} onClick={() => void perform('refresh')}>Prepare viewer and catalog</button>{' '}
        <button disabled={busy} onClick={() => void plan('stage', () => request('plan-stage', {}))}>Review staging</button>{' '}
        <button disabled={busy} onClick={() => void plan('deploy', () => request('plan-deploy', {}))}>Review activation</button></p>
      <form onSubmit={event => event.preventDefault()} onKeyDown={event => reviewOnEnter(event, 'rollback')}>
        <label>Retained app release ID <input name="appId" required pattern="[a-f0-9]{24}" /></label>{' '}
        <button disabled={busy} type="button" onClick={event => reviewForm(event.currentTarget.form, 'rollback')}>Review rollback</button>
      </form>
    </section>}
    {busy && <p role="status">Waiting for the local Vitrina process…</p>}
    {result !== undefined && <section><h2>Result</h2><pre>{JSON.stringify(result, null, 2)}</pre></section>}
  </main>;
}
