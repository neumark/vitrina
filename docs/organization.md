# Organizing files for discovery

Let the coding agent propose a shallow, meaningful hierarchy based on the content. Prefer descriptive names such as `workshops/2026-12-09-guard-retention.mp4`. Avoid unnecessary directory levels and names that differ only by case. These are Vitrina conventions, not a naming taxonomy mandated by OKF.

```text
index.md
workshops/
  index.md
  guard-retention.mp4
  guard-retention.mp4.md
  files.json                 optional subtree inventory
```

An OKF root index can begin with bundle metadata:

```markdown
---
okf_version: "0.3"
title: Workshop collection
description: Recordings and notes from our workshops.
---

# Workshops
- [Workshops](workshops/) - Recordings organized by topic.
```

A child `index.md` has no frontmatter. The viewer shows its first heading as the collection's name and a paragraph directly below that as its introduction:

```markdown
# Workshops
- [Guard retention](guard-retention.mp4.md) - Maintaining distance and recovering position.
```

A concept sidecar can describe its adjacent video:

```markdown
---
type: Video
title: Guard retention
description: Maintaining distance and recovering position.
resource: guard-retention.mp4
tags: [guard, movement]
---

## What to watch

Detailed notes belong here.
```

Vitrina supports both direct media links and concept links. Standard Markdown asset links and `resource` references resolve within the library bundle. Root-relative OKF links refer to the library root, even if its URL is nested under `/library/`. A navigation-only concept is not a media file. The same file discovered through multiple paths is deduplicated.

To keep multiple editions together in the SQLite viewer, add an instance-unique `x-vitrina.id` and list the additional `x-vitrina.editions` on a single indexed OKF concept. Keep `resource` as the default. Each edition uses the same relative or library-rooted link syntax and can have a `label`. See the [PDF/EPUB example](../specs/installation-and-viewer.md#objects-and-editions). Commit the reviewed sidecar before preparing a committed index.

Indexes are explicit navigation: when linking to a subdirectory, ensure its `index.md` exists. JSON manifests similarly require explicit child `includes`. Apache is different: it discovers uploaded files by requesting each included directory. Deep trees cost additional requests; use the SQLite release if the collection grows large.

Contributors upload by SFTP or WebDAV. Prefer an excluded temporary suffix while a file is uploading, then rename it after completion. Uploading media does not automatically update a committed OKF index. The agent should update those sources as part of the content workflow.

Before moving files, preview the path changes and update OKF links/resources, sidecar references and bookmarks where practical. Catalog refresh never reorganizes contributor files on its own. Never overwrite handwritten descriptions with generated content without an explicit content-editing request.
