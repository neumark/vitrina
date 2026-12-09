---
id: VIT-7
title: VIT-7 — Document and verify agent-led installation
status: done
depends_on: [VIT-5, VIT-6]
assignee: Peter Neumark
updated: 2026-12-09
---

**Depends on:** VIT-5, VIT-6.

### Why

Implement the accepted Vitrina specification.

### What to build

Write README, setup and naming runbooks, examples, MIT license, credentials rules and read-only diagnostics. Verify integration with local HTTP fixtures; record any live checks still needing an installation.

### Exit criteria

- [x] npm test and npm run build pass
- [x] node scripts/check-project.mjs validates examples, required docs and excluded secrets

## Status

_filed 2026-12-09._

_2026-12-09: claimed by Peter Neumark._

_2026-12-09: 22 tests, static build, config CLI check and project artifact checks pass. Compiled browser bundle boots in a DOM fixture. Registry DNS, local HTTP listening and Chromium launch are restricted here; clean installation, real browser and live installation checks remain documented in docs/verification.md. No remote deployment performed._
