---
id: VIT-12
title: VIT-12 — Implement React TypeScript Vitrina UI
status: done
depends_on: [VIT-8]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-8.

### Why

The upstream application currently manipulates DOM with JavaScript string templates instead of React and TypeScript.

### What to build

Move browser application/components to React TSX and type core app interfaces, preserving routing, accessible refresh, safe descriptions, fallback catalog and bounded result rendering. Keep this UI solely upstream.

### Exit criteria

- [x] upstream typecheck, unit and browser tests pass with a hostile sidecar fixture
- [x] upstream build emits a working browser bundle and instance consumes it without copying components

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream browser entry now uses React TSX with typed item/catalog presentation, pagination, refresh fallback, routes and render-boundary sanitization. npm test/build/check and Playwright browser checks pass, including hostile description content and failed refresh. The family instance still has its copied browser source; consumption through its pinned dependency remains before closing this ticket._

_2026-12-10: Family instance now pins upstream commit b2af407 and builds the React/TypeScript browser bundle without copied components. Clean exported instance npm ci/test/build/check pass; upstream Playwright smoke tests passed. No live family browser deployment was attempted._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
