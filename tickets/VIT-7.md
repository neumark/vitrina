---
id: VIT-7
title: VIT-7 — Document and verify agent-led installation
status: available
depends_on: [VIT-5, VIT-6]
---

**Depends on:** VIT-5, VIT-6.

### Why

Implement the accepted Vitrina specification.

### What to build

Write README, setup and naming runbooks, examples, MIT license, credentials rules and read-only diagnostics. Verify integration with local HTTP fixtures; record any live checks still needing an installation.

### Exit criteria

- [ ] npm test and npm run build pass
- [ ] node scripts/check-project.mjs validates examples, required docs and excluded secrets

## Status

_filed 2026-12-09._
