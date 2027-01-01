# Pounce

Core TypeScript library for deterministic keyboard-first target ranking and
numeric hints. The supported user-facing API is browser-independent plain data.
The repository also has experimental Chrome/Firefox build scaffolds; the
content-script overlay/selection workflow is not implemented yet. Do not
install those broad-host-permission scaffolds as a finished extension.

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
