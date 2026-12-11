---
id: VIT-34
title: VIT-34 — Extract document text and propose evidence-backed metadata
status: available
depends_on: [VIT-32]
---

**Depends on:** VIT-32.

### Why

The current OpenCode harness rejects binary Office attachments, and an unavailable converter must not trigger a surprising or unsafe system install.

### What to build

Add bounded local text extraction for UTF-8/CSV/Markdown, text PDFs and approved Office/OpenDocument formats; label image-only PDFs and offer local OCR. Generate extractive summaries and candidate tags tied to evidence spans, and provide an explicit reviewed dependency-install plan for missing converters without implicit sudo, cloud services, macro execution or shell pipelines. Follow specs/agent-skills.md.

### Exit criteria

- [ ] Synthetic text PDF, image-only PDF, DOCX/ODT, malformed archive and hostile external-reference tests verify bounded extraction, no macro/network execution and honest failure.
- [ ] Missing-tool tests show a specific install plan, perform no installation without approval, and fail noninteractive runs with actionable instructions.
- [ ] Summary/tag tests cite extracted text and never invent a date, person or content for an unreadable document.

## Status

_filed 2026-12-11._
