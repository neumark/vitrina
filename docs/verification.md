# Verification record

The implementation is tested with isolated synthetic fixtures; no BJJ data or credentials are required.

`npm test` covers canonical paths, schemas, union/join semantics, all directory adapters, rich descriptions, sanitization, safe MDX, credential parsing and origin scoping, source snapshots, interrupted bakes, viewer rendering, mode parity and the compiled browser bundle booting in a DOM fixture.

`npm run build` bundles the browser app with the native browser DOMParser. `npm run check` validates examples, schemas, required documentation and the absence of credential variable names in the browser artifact.

## Development environment limits (2026-12-09)

- npm registry DNS was unavailable. Tests/builds used ignored local symlinks to installed packages at the exact versions declared in package.json. A clean network installation has not been verified here.
- Chromium launch was denied by the macOS sandbox (`MachPortRendezvousServer`, permission denied). The sandbox also denied listening on a local HTTP socket. Therefore real-browser and local HTTP-server checks could not run here. The DOM fixture check is not a substitute for native browser playback or layout QA.
- No new live Storage Box installation or public Google sources were configured. The owner's confirmed BJJ behavior informed source transport; production checks remain installation-specific.

Run `npm run test:browser` in an environment permitting Chromium and localhost sockets. It serves the built demo, checks loading/search/item navigation at desktop and mobile widths, captures a screenshot under `.vitrina/`, and reports page errors. Real media playback/seek and authenticated Storage Box/public Google checks still belong to the setup runbook.
