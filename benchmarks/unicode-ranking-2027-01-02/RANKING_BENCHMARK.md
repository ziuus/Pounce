# Pounce pure ranking: Unicode change latency

**Question.** Does the Unicode-correct ranking change in [PR #4](https://github.com/ziuus/Pounce/pull/4) materially affect large plain-data queries? This is an existing-entrypoint comparison, not a new benchmark of the experimental browser preview.

## Method and identity

- Baseline: PR #4 base `df5a3bf18f9d40bd812af5296297093b77e7ff93`; core source Git blob `8e6c820268e642a13847d6030fbfd917734a68aa`.
- Current: `d03ca116b6afeb8c0029a6525b665e0b8f6211a5` (post-merge architecture docs only); core source Git blob `bac92c0c09876134376b7f6323a359f1843de0c6` matches the #4 merge. Package manifest unchanged. Actual compiled current ESM core bytes match the previous exact local build.
- Environment: shared Linux 6.18.64 x64, Intel Xeon Platinum 8573C (9 logical processors reported), Node 24.24.0 / V8 13.6.233.17, already-cached TypeScript 5.7.3. No dependency installation, network, browser, real targets or user data.
- Fixed seed `0x7e570a21`, 16 fictional label variants including decomposed/composed accents, Malayalam vowels and English. Four sizes (50, 250, 1,000, 5,000), six queries (English exact, prefix and fuzzy; canonical accent; Malayalam vowel; no match), a small hidden fraction and tied metadata. Identical fixtures/options between implementations.
- 24 cells; 12 warm-up pairs and 40 measured pairs per cell (576 warm-up and 1,920 measured calls). Counterbalanced AB/BA ordering (20 each per cell), deterministic shuffled cell order each round. One process; only the synchronous `rankTargets` call was timed with `hrtime.bigint`. Result verification happened outside timing. Nearest-rank observed percentiles, no claim of statistical significance or a fixed hardware SLA.
- The benchmark compared every returned ID, tier, usage count and original index against a hand-written finite-vocabulary expected-tier table and independent ordering comparator. Inputs and usage data remained unchanged. Four small known-case controls also passed, including the historically incorrect baseline Malayalam behavior and corrected current Unicode results. No full prior suite rerun.

## Measured results

Milliseconds; ranges span the six queries within each size, not pooled quantiles.

| Targets | Baseline p50 range | Current p50 range | Current p95 range |
| ---: | ---: | ---: | ---: |
| 50 | 0.043–0.062 | 0.062–0.080 | 0.097–1.359 |
| 250 | 0.195–0.299 | 0.284–0.370 | 1.104–2.677 |
| 1,000 | 0.848–1.718 | 1.241–2.088 | 3.601–4.262 |
| 5,000 | 6.368–10.801 | 10.099–12.064 | 13.511–17.618 |

At 5,000 targets (40 pairs per query):

| Query | Baseline/current results | Baseline p50/p95 | Current p50/p95 | Paired p50 change |
| --- | ---: | ---: | ---: | ---: |
| English exact | 605/605 | 7.360 / 10.972 | 10.543 / 13.550 | +3.127 |
| English prefix | 1198/1198 | 7.538 / 10.765 | 10.112 / 13.575 | +2.287 |
| English fuzzy | 1193/1193 | 8.159 / 12.489 | 11.299 / 17.618 | +3.234 |
| Canonical accent | 591/593 | 9.566 / 12.673 | 10.253 / 14.087 | +0.769 |
| Malayalam vowel | 898/596 | 10.801 / 14.998 | 12.064 / 16.154 | +1.280 |
| No match | 0/0 | 6.368 / 9.337 | 10.099 / 13.511 | +3.579 |

Current p50 was higher in 23/24 cells, and the paired median change was positive in 23/24. Correcting Unicode semantics also changes result membership/counts in the accent and Malayalam cases; those are not equal-output speed comparisons. The English and no-match controls retain equal expected outputs. Tail spikes on the shared host, especially in smaller lists, mean these observed p95 values should not be treated as guarantees.

**Release implication:** keep the Unicode correctness fix. On this host even the 1,000-target current p50 remained roughly 1.2–2.1 ms across these queries. At 5,000 items, the pure rank call reached about 10–12 ms p50 and 17.6 ms worst observed query p95; this could consume a substantial frame budget before UI work. An actual application with large lists may need to profile its own input/render path before choosing debouncing or indexing. This does not establish browser responsiveness, native extension behavior or performance on another machine. The experimental focus preview has its own smaller eligibility bound; it was not exercised.

## Reproduce

The harness `bench-ranking.mjs` verifies both exact source blobs and compiled JavaScript digests before importing the pure function. Supply the respective source as `baseline/src/index.ts` and `current/src/index.ts` with the unchanged package manifest (ESM). With the existing TypeScript 5.7.3 compiler, compile each from its directory using the project flags: ES2022, NodeNext module/resolution, rootDir ., dist output, declarations/maps, source maps, strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes, noImplicitOverride, skipLibCheck. The expected compiled JS SHA-256 hashes are in the harness. Execute the harness using Node from its containing directory; it writes a new `measurements.json` only if the destination is absent. Preserve prior raw data before repeating. This local record is not a package distribution, source commit or hosted release.

Raw 960 timed pairs and per-cell summaries: `measurements.json` (SHA-256 `9bc23a45b03c5024ec36ea33ed3ac23b6f548e79f0796fabd6bdf3500ecf66d3`).
Harness SHA-256: `6cbf5cc81e87b447e213fe0523f54b4c116e496a48222755f9b79e31fa6d62d9`.
