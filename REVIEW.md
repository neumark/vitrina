---
type: Review
title: Adversarial review of Vitrina revision 4
description: Composition, discovery, schema and rendering failure cases.
x-vitrina-status: accepted
---

# Adversarial review

2026-12-09. Self-review of [SPEC.md](SPEC.md), not an independent reviewer or a tested implementation. Replaces the earlier storage-only review following the expanded source requirements. No tickets or application code created.

## Verdict

The revised design supports independent directory and description interfaces, configurable union/join semantics, source snapshots, hierarchical JSON, OKF indexes and instance schemas. The owner approved all four proposed defaults on 2026-12-09. Ready for tickets and implementation.

## Findings addressed

| Challenge | Resolution in revision 4 |
| --- | --- |
| The old absolute rule that Sheets cannot create items contradicts Sheet inventory and union. | Inventory expressions determine membership. Only enrichment joins and descriptions cannot add files. |
| Sheet-only inventory cannot prove a physical file exists. | No implied existence guarantee or per-file HEAD; use an Apache-backed join when physical discovery must control membership. |
| Full paths, relative manifest entries and encoded OKF links may refer to the same file differently. | One canonical library-root namespace, with explicit adapter normalization and URL-boundary encoding. |
| A union source fails and its files silently disappear. | All inventory operands must be complete before publishing replacement inventory. |
| Source order, nulls and arrays yield inconsistent metadata. | Explicit proposed field conflict rules and provenance; owner decision remains. |
| Custom schemas remove fields the UI secretly depends on. | Protocol path remains required; display mappings and filename fallback remove dependence on title/tags/date. |
| Valid source fragments produce an invalid merged object. | Validate after composition as well as during source ingestion. |
| Recursive JSON or index links cause loops or scope escapes. | Explicit include graph, containment, deduplication, request bounds and cycle diagnostics. |
| JSON subtree indexes still require crawling to discover other indexes. | Child manifests must be explicitly referenced. No blind recursive probing. |
| A parent and child manifest disagree on a file. | Conflicting duplicates within one source are errors, not hidden override semantics. |
| OKF navigational links are mistaken for playable files. | Only media assets or supported concept resources become records; directories navigate to indexes. |
| Earlier OKF proposal used opaque filenames and a mandatory export rather than discoverable organization. | Agent-managed meaningful shallow organization and index support; no required separate export. |
| Sidecar probes multiply network requests and delayed loading makes search misleading. | Discover/declare first, bound probes, report incomplete description indexing. |
| MDX runs contributor code in the browser or build environment. | Proposed declarative subset with rejected executable constructs; confirm feature needs. |
| `.env` executes shell substitutions or leaks credentials. | Data-only dotenv parsing, no shell source/eval, no command-line secret arguments, no secret-bearing artifacts. |
| Google direct loading is treated as speculative despite BJJ evidence. | Reuse inspected pre-bake Doc fetch and retained gviz callback loader; no relay. |
| Root app deployment replaces Apache directory indexing. | Separate app path when Apache is configured and verify after deployment. |
| Failure halfway through deploy corrupts the current catalog. | Immutable release assets, final pointer switch, previous-release retention, no media deletion. |

## Worked cases

1. Apache lists `/a.mp4`; Sheet lists `/a.mp4` and `/ghost.mp4`. Join has one file; union has two. A description for `/other.mp4` creates neither a card nor search text.
2. Root JSON includes `talks/list.json`; the child fails. The entire directory source is incomplete, preserving the prior catalog. An absent optional `/a.mp4.md` is instead normal missing enrichment.
3. An OKF index links both `/a.mp4` and a concept whose resource points to that file. One canonical record results. A concept about an abstract subject is navigation, not a video.
4. Two metadata sources set different titles. Declared ordering decides; fetch completion timing cannot. Their array values replace rather than accidentally accumulate.
5. A Sheet snapshot plus live Apache list works without live Google requests. A stale snapshot cannot resurrect a removed file in join mode; it intentionally can in union mode.
6. A password contains shell syntax. A dotenv reader treats it as data; the agent never sources or executes the file.

## Open decisions

Confirm metadata/description conflict defaults, sidecar naming, MDX capabilities and license. These are the only requested owner decisions at this point. Concrete theme, site URL and content layout belong to installation configuration. Full formal schemas and integration tests remain implementation work and are not represented as complete here.

## Owner resolution

2026-12-09: All four defaults approved. Earlier open-decision text records the review at the time, not a remaining blocker.
