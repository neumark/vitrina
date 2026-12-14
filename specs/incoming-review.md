# Adversarial review — revision 7 draft, 2026-12-14

Design review against the current repository and failure scenarios, before
ticketing. These are acceptance gates, not claims of implemented behavior.

| Counterexample | Required change or verification |
| --- | --- |
| Deleting the Sheet UI leaves GViz script injection, snapshots and public config validation in `src/sources.mjs` and `src/core.mjs`. The demo still relies on JSON descriptions. | Remove executable adapters across runtime and build. Test old configs offline, packaged output and the replacement demo. Preserve internal JSON used by `src/indexer.mjs`. |
| `buildIndex` can use working-tree bytes. A cron run could label unrelated edits as published. | Enforce commit binding at publication, isolate job changes and stop on divergent Git or release state. |
| `web/app.tsx` can fall through to legacy discovery. Broken WASM might quietly produce incomplete search or stale suggestions. | Exercise missing pointer, corruption, worker death, empty results and recovery. No fallback search, even on a bookmarked query. |
| Comparing DirList with the visible page duplicates page-two files and editions grouped in another folder. A delayed response may populate the wrong route. | Query all-path membership in bounded worker batches. Test nested paths, cross-folder editions, navigation, refresh races and zero search requests to Apache. |
| A folder absent from SQLite can contain only a queue. Fetching all nested payloads on every visit would recreate a crawler. | Keep new folders reachable. Budget directory and batch-summary reads separately; distinguish missing, incomplete, forbidden and empty. |
| An existing collection named `incoming` becomes invisible. A storage scan may also index submitted WAVs before processing. | Require migration preflight and prune before recursion in every inventory transport; never auto-move prior files. |
| A successful PUT does not prove MKCOL, MOVE, listing, browser authentication reuse on writes, quota behavior or overwrite rejection. | Gate enabling on same-origin capability checks and an opt-in disposable live round trip. `scripts/browser-upload-poc.mjs` proved only a small browser PUT with independent readback and cleanup. |
| A user closes the browser halfway, loses the final response or retries after a timeout. Writing a manifest directly can expose partial JSON. | Publish ready by no-clobber MOVE last; reconcile by ID and content. Never process partial or implicitly resubmit uncertain batches. |
| A malicious manifest specifies `../../`, active HTML, a fake status or an enormous conversion job. A writable WebDAV account is not a queue-only role. | Treat all remote bytes as untrusted. Enforce containment and quotas twice, require safe serving and trusted writers, keep authority in a protected operator ledger. |
| Two jobs claim the same input, different files convert to the same output, or activation fails after media transfer. The directory overlay can expose final bytes early. | Serialize publication, persist receipts, pause collisions and verify recovery at each boundary. Distinguish an unindexed final path from a completed batch. |
| Automatic transcription could bypass VIT-36 review. A failed cleanup could lose the sole original or cause publication twice. | Keep transcript approval, preserve originals independently, reconcile the verified release before cleanup and make cleanup retryable on its own. |

Disposition: incorporate these constraints in the amendment before filing.
The deployment-specific permissions, safe content serving and WebDAV behavior
remain verification gates; do not infer them from the single-file experiment.
