# Pounce

Core TypeScript library for deterministic keyboard-first target ranking and
numeric hints. The supported user-facing API is browser-independent plain data.
The repository also contains an experimental Chrome/Firefox keyboard-focus
preview. It is not a finished or browser-verified extension. The pure core API
remains the supported package interface.

The following evidence is in the reviewed source repository, not the npm archive:

- [Architecture and runtime boundaries](https://github.com/ziuus/Pounce/blob/245c52678b116e2558c3f13c9b9aa7505ee56278/docs/architecture.md) for the supported core, experimental preview, and distribution diagram.
- [Unicode ranking benchmark](https://github.com/ziuus/Pounce/blob/245c52678b116e2558c3f13c9b9aa7505ee56278/benchmarks/unicode-ranking-2027-01-02/RANKING_BENCHMARK.md) for measured pure-core latency and limitations.
- [Query-preparation optimization benchmark](https://github.com/ziuus/Pounce/blob/245c52678b116e2558c3f13c9b9aa7505ee56278/benchmarks/query-preparation-2027-01-02/RANKING_OPTIMIZATION.md) for the measured follow-up and raw results.

> Building this in the open — if it saves you time, a star helps others find it.
> Found a bug, or have an idea? [Open an issue](https://github.com/ziuus/Pounce/issues).
> New ranking heuristics and target-format ideas welcome.

## Requirements

- Node.js `22.23.3` (see `.nvmrc`)
- npm 10+

## Setup

```sh
npm ci
```

## Run

Build the library into `dist/`:

```sh
npm run build
```

Use the pure core API with plain target data:

```ts
import { searchTargets } from "pounce-core";

const results = searchTargets(
  [{ id: "settings", label: "Settings", primaryAction: true }],
  "set",
  { usageHistory: new Map([["settings", 3]]) },
);
// results[0].hint === "1"
```

## Experimental browser keyboard-focus preview

`npm run build` emits self-contained classic MV3 extension scripts in
`dist/extension/chrome` and `dist/extension/firefox`. The preview is designed
for a manually initiated, disposable browser-profile evaluation only; native
Chrome/Firefox installation, shortcut delivery, visual rendering, accessibility,
and site compatibility are not yet verified.

- Press the extension shortcut (default Alt+Shift+P) on a normal HTTP/HTTPS
  page to open or close the local search overlay. The reserved input-first
  shortcut, if assigned manually, opens the same focus-only search; it does
  not focus form fields.
- Search the first 200 eligible viewport targets and press Enter to focus the
  first result. Alternatively Tab to **Hint number**, enter the exact displayed
  number (including leading zero), then press Enter. Selection moves focus
  after key release; it does not invoke clicks, navigate, fill or submit forms.
  To activate a focused item, choose to do so separately using the site's
  normal controls.
- Escape closes the overlay and restores a previously eligible focused
  element. The refresh button explicitly rescans. Changed, removed or hidden
  targets are refused until refreshed; an outside pointer/focus change closes
  the overlay. It does not scan on page load or while closed.
- Only top-document visible, uncovered HTTP/HTTPS links and explicitly
  non-submitting `button[type=button]` outside forms are considered. Inputs,
  sensitive/editable controls, iframes, shadow-root contents, downloads,
  hidden/disabled/inert controls and unsupported targets are excluded.
  Opening is refused while an editable or unknown control is focused.

The extension still requests access to normal HTTP/HTTPS sites for its
content-script listener and includes an unused-by-preview history/storage
scaffold. The preview does not send page labels, queries or picks to the
background, storage, or any provider. Like any page-injected UI, sites may
observe keyboard/focus events or react to focus; this is **not** a security
boundary. Do not type private information into the search. It does not bypass
browser/site restrictions or guarantee that focusing a site control is free
of site-defined side effects.

A future native-browser release gate remains necessary. Tests run compiled
Chrome/Firefox bundles with synthetic DOM geometry, trusted-event and focus
fixtures; no actual page or extension installation occurs.

## Test

```sh
npm test
```

## Package / deploy

From a checkout with `npm ci` completed, create the distributable npm archive locally.
`npm pack` automatically rebuilds the package so the JavaScript and type
declarations are included even on a clean checkout:

```sh
npm pack
```

Install the archive into another project to use the documented API:

```sh
npm install /path/to/pounce-core-0.1.0.tgz
```

Use `npm run test:package` to create a temporary archive, install it into an
independent offline consumer, and test the actual Node ESM import, numeric
hints and strict TypeScript declarations. This does not publish anything.

Publishing requires npm authentication and an intentional release version:

```sh
npm version <version>
npm publish
```

The Docker image runs the same offline-capable test command:

```sh
docker build -t pounce .
docker run --rm pounce
```
