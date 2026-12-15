// One draft-07 descriptor shared by the wizard and the installed CLI.
const object = (required, optional = {}) => ({
  type: 'object', properties: { ...required, ...optional },
  required: Object.keys(required), additionalProperties: false,
});
const string = { type: 'string' };
const boolean = { type: 'boolean' };
const count = { type: 'integer', minimum: 0 };
const strings = { type: 'array', items: string };
const match = pattern => ({ type: 'string', pattern });
const pin = object({ tag: match('^v\\d+\\.\\d+\\.\\d+$'), sha256: match('^[a-f0-9]{64}$') });
const appId = match('^[a-f0-9]{24}$');
const empty = object({});
const approval = object({ approval: match('^[A-Za-z0-9_-]{32}$') });
const provenance = { okfCommit: match('^[a-f0-9]{40}$'), okfTree: match('^[a-f0-9]{40}$'), inventoryScannedAt: string };
const scaffold = { root: string, files: strings, viewer: pin, dryRun: boolean };
const release = { appId, dataId: string, activated: boolean };
const preview = plan => object({ approval: approval.properties.approval, plan });
const choice = object({ path: string, title: string, count, kinds: strings });

const methods = [
  ['status', 'Show instance status', 'Read basic information about the selected local project.', empty,
    object({ version: { const: 1 }, mode: { enum: ['install', 'admin'] }, root: string },
      { name: string, appPath: string, credentialsConfigured: boolean, dirtyOKF: boolean })],
  ['case-options', 'List display case collections', 'Read collection titles, paths and media counts from the prepared catalog.',
    object({ offset: count }), object({ selected: string, writable: boolean, indexed: boolean, total: count,
      collections: { type: 'array', items: choice } })],
  ['plan-case', 'Review display case', 'Preview the opening collection for the home page.',
    object({ path: string }), preview(object({ path: string, title: string }))],
  ['case', 'Save display case', 'Set the opening collection in local config.json.',
    approval, object({ path: string })],
  ['check-sources', 'Check read access', 'Read the inventory from the configured sources.', empty,
    object({ readAccess: boolean, files: count })],
  ['check-inventory', 'Check inventory transport', 'Scan the configured storage and compare it with committed OKF.', empty,
    object({ files: count, ...provenance, dirtyOKF: boolean })],
  ['index-status', 'Check index freshness', 'Compare the prepared index with committed OKF.', empty,
    object({ indexed: boolean }, { ...provenance, staleOKF: boolean, dirtyOKF: boolean })],
  ['refresh', 'Prepare viewer and catalog', 'Download the pinned viewer and build the local catalog in the staging directory.', empty,
    object({ release: string, items: count, catalogHash: string, fullText: boolean, ...provenance, dirtyOKF: boolean },
      { missingEditions: { type: 'array', items: object({ id: string, path: string }) } })],
  ['plan-install', 'Review local setup', 'Preview files for a new local project.',
    object({
      name: { type: 'string', minLength: 1, maxLength: 200 },
      appPath: match('^/(?:[A-Za-z0-9_-]+/)*$'), libraryPath: match('^/(?:[A-Za-z0-9_-]+/)*$'),
      viewerTag: pin.properties.tag, viewerSha256: pin.properties.sha256,
    }, { accent: match('^(?:#[A-Fa-f0-9]{6})?$') }),
    preview(object(scaffold))],
  ['install', 'Create local project', 'Create the reviewed project.', approval, object(scaffold)],
  ['plan-stage', 'Review staging', 'Preview immutable assets to stage on the configured storage.', empty,
    preview(object({ ...release, dryRun: boolean, paths: strings }))],
  ['stage', 'Stage a release', 'Write immutable release assets.', approval,
    object({ ...release, staged: strings })],
  ['plan-deploy', 'Review activation', 'Preview release assets, OKF updates and the live entry point.', empty,
    preview(object({ ...release, dryRun: boolean, paths: strings, okfPaths: strings, entryPoint: string }))],
  ['deploy', 'Activate a release', 'Publish the reviewed release and OKF.', approval,
    object({ ...release, previousAppId: { anyOf: [appId, { type: 'null' }] }, staged: strings, publishedOKF: strings, entryPoint: string })],
  ['plan-rollback', 'Review rollback', 'Verify a retained release and preview the entry point change.', object({ appId }),
    preview(object({ ...release, dryRun: boolean, entryPoint: string, checkedAssets: count }))],
  ['rollback', 'Roll back the entry point', 'Switch to a retained release.', approval,
    object({ ...release, entryPoint: string }, { alreadyActive: boolean })],
];

export const companionDescriptor = {
  schemaVersion: 1,
  methods: methods.map(([operation, title, description, paramsSchema, resultSchema]) =>
    ({ method: `vitrina.${operation}`, title, description, paramsSchema, resultSchema })),
};
