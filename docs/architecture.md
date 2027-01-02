# Pounce architecture

Reviewed against the public source at [`c69b382`](https://github.com/ziuus/Pounce/tree/c69b3826d39caaecb822c2ecfdc536868cd1be29).
The supported package is a deterministic, browser-independent TypeScript library. The experimental browser preview is a separate consumer of the same library, not a supported automation interface.

![Pounce supported core, experimental preview, and build boundaries](architecture.svg)

## Runtime components

| Component | Responsibility |
| --- | --- |
| [`src/index.ts`](../src/index.ts) | Public plain-data API. Normalize labels/query, rank matches, assign numeric hints and return results. No DOM, persistent storage, provider, or network dependency. |
| [`SPEC.md`](../SPEC.md) | Ranking/data contract and hint rules. |
| [Experimental content preview](../extension/src/content.ts) | Local, manually initiated UI. Keeps eligible candidate descriptions and query state in memory, calls the pure core, displays results and limits selection to focus. |
| [Label helpers](../extension/src/labels.ts) | Local label and eligibility inputs shared by the experimental code. |
| [Background](../extension/src/background.ts) and [storage](../extension/src/storage.ts) | The background forwards a manual preview-open control signal; history storage remains separate. The preview does not send its labels, queries or picks to these storage paths. The broader [scanner](../extension/src/scanner.ts) is not used by the current content preview. |

### Supported core data flow

The caller supplies target labels and metadata, a query, and optionally a usage-count map. The core preserves the input objects; it returns new ranked wrappers. It normalizes text (including Unicode combining marks), compares match tiers, and resolves ties using primary action, usage, proximity and original order. Hint assignment is a separate deterministic step. The caller owns any persistence and any later interaction.

For a nonempty query, hidden targets are excluded. An empty query returns the caller's provided set in metadata order, including hidden targets; this is not an independent eligibility guarantee. The browser preview has its own more restrictive local eligibility checks before calling the core.

### Experimental preview boundary

The preview is intended for keyboard focus only. It is not a click, navigation, form-filling or submission interface. Page labels, search text and choices are not sent to the background history scaffold, stored by the preview, or sent to a provider. No live external pages are needed to use the supported core library.

Page-injected UI and browser focus are **not** a security boundary: a page can observe events or react to focus. The experimental browser package has broader page access and optional storage scaffolding; this is not a promise that every component is isolated. Do not put private information into preview searches. The user and browser remain responsible for any subsequent site interaction.

## Build and verification boundaries

[Package metadata](../package.json) declares the core ESM import and TypeScript declarations. TypeScript produces the core distribution; the [extension build](../scripts/copy-extension.mjs) separately bundles experimental Chrome and Firefox assets. The package archive carries both outputs, but only the plain-data core interface is supported.

[CI](../.github/workflows/ci.yml) covers type checking, build, synthetic fixtures and an independently installed offline npm archive smoke test. The [Unicode ranking change](https://github.com/ziuus/Pounce/pull/4) was verified against those local/package test paths and hosted Node 22 CI. Those results are source and fixture evidence, not release performance measurements.

Actual Chrome/Firefox installation, native keyboard/focus delivery, accessibility, rendered UI, Linux desktop compatibility and a distribution release remain separate acceptance gates. No real-browser acceptance or performance claim is made here.
