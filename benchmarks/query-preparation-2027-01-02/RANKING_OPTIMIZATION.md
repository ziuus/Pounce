# Pounce query preparation: local optimization candidate

## Change and correctness

The prior measured Unicode regression came from PR #4. The current supported pure ranking path repeatedly normalized the already-normalized query, tokenized and compacted it, and prepared fuzzy query units for each target. It also re-tokenized the same normalized label for compact matching.

This one-file candidate prepares the same query once per rank call and reuses the exact existing label tokens. The normalization sequence, Unicode token and character expressions, match tiers, tie order, hidden-target rules, hint assignment, public API and dependency manifests remain unchanged. No caching across calls, indexing, browser code or on-disk state was added.

- Reference: exact current main `d03ca116b6afeb8c0029a6525b665e0b8f6211a5`, core blob `bac92c0c09876134376b7f6323a359f1843de0c6`. Compiled JS identical to the prior benchmark.
- Candidate: local uncommitted core blob `96db90514501e4ad9895cc926fe9ab88687de27d`; file SHA-256 `d5c893bb70fe4a088f9670801668c3ec906c36d3d866c2bb7f05401df9d8ba73`.
- Same cached TypeScript 5.7.3 and strict source flags. Both implementations passed all 19 existing pure-core tests (38/38 combined). Test source blob unchanged `bc02902d03a04223777349e0cdad21fc44b45d65`.
- The previously defined independent finite-vocabulary oracle was used with the **corrected** expected tiers for both sides; every timed result matched ID, tier, usage and order, with identical result counts and unmutated inputs. Additional equivalence controls included empty, punctuation-only, isolated marks, decomposed accents, contextual case, Malayalam and supplementary Unicode queries. No new component or browser tests.

## Two fresh-process comparisons

Same shared Linux x64 Xeon 8573C host / Node 24.24.0, original 24 cells, exact fixed seeds and fixture generation, six queries × four sizes. Each run: 12 warm-up pairs and 40 counterbalanced pairs per cell, timings around the pure `rankTargets` call, verification outside timing. Thus two runs contain 1,920 measured pairs (3,840 timed calls) and 1,152 warm-up calls. Nearest-rank observed percentiles; shared-host variability, not a CPU or UI latency guarantee.

Milliseconds, ranges across the six queries per size.

| Targets | Run 1 reference p50 | Run 1 candidate p50 | Run 2 reference p50 | Run 2 candidate p50 |
|---:|---:|---:|---:|---:|
| 50 | 0.054–0.070 | 0.031–0.035 | 0.056–0.071 | 0.032–0.037 |
| 250 | 0.275–0.337 | 0.137–0.175 | 0.280–0.366 | 0.143–0.172 |
| 1,000 | 1.161–2.025 | 0.565–0.705 | 1.291–2.185 | 0.566–0.738 |
| 5,000 | 7.979–10.972 | 3.875–5.149 | 9.281–11.867 | 4.338–5.700 |

For 5,000 targets, per-query p50 was reduced 42.5–59.6% in run 1 and 40.3–58.7% in run 2. The corresponding p95 ranges fell from 10.371–13.597 to 6.946–7.668 ms, and from 14.477–17.556 to 7.846–10.061 ms, with all six queries improved in both runs. Paired median changes ranged from -6.106 to -3.416 ms in the first run and -7.270 to -4.073 ms in the second. Across all sizes, p50 and paired median improved in 48/48 cells; p95 improved in 45/48. All six 50-target p95s improved in both processes. Three noisy tail exceptions occurred in other sizes: 250-target fuzzy/no-match in run 1 and 1,000-target no-match in run 2. This is not a guarantee that every execution will be faster.

**Recommendation:** the minimal candidate meets the observed acceptance gate for the pure core: identical independently checked output, no meaningful measured small-list regression, repeatable 5,000-target median and tail improvement. Keep the Unicode correctness change; this candidate is not a native browser or release authorization, and browser rendering, extension packaging and physical hardware remain untested.

## Reproducibility and raw records

The prior Unicode benchmark receipt remains unchanged (SHA-256 `9bc23a45b03c5024ec36ea33ed3ac23b6f548e79f0796fabd6bdf3500ecf66d3`). This harness validates both exact source blobs and compiled JS digests before import. The source folders are `reference/src/index.ts` and `candidate/src/index.ts`, with the identical unchanged package manifest and unchanged core tests. Compile with cached TypeScript 5.7.3, project ES2022/NodeNext/strict flags and declarations/maps into each `dist` folder, as in the original benchmark. No dependencies were fetched. Execute the harness from its containing directory with a new allowed output name `measurements-run1.json` or `measurements-run2.json`; it refuses overwrites.

- Harness `bench-ranking-opt.mjs`: SHA-256 `dc1f7bc92c68dc078eeb26d6eb453eb996231b3eb67981b70a849d2f899ec854`.
- Raw run 1 `measurements-run1.json`: SHA-256 `3a6ec3853f9a33337a4ff019ba20408aff079172f585e38bd8caf80effaa0743`.
- Raw run 2 `measurements-run2.json`: SHA-256 `a930b797b0dc1b77171afc82d1aa11f6ebc58ec853d5c6178e94b797df791303`.
- All 48 cell summaries, paired percentiles, result counts and 1,920 raw timed pairs independently recomputed/checked.
