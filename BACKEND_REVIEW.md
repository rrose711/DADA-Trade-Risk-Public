# Original data-update implementation (review copy)

The `backend-original/` directory contains 47 byte-identical source/config files sourced from the private P4.1 archival course submission (commit 678d37fdc2c03408cf8f03702e503308843861c4). These are real project code, not pseudocode. The published website is independently built from the reviewed static derivative; it does not execute or deploy these scripts.

| Code | Responsibility |
|---|---|
| `pipeline/collect.cjs`, `pipeline/build.cjs`, `pipeline/core.cjs` | Authenticated WTO ePing API collection with pagination and retry; validation, source documents and event/revision deduplication |
| `p25/update-sources.cjs`, `p25/update-monthly.cjs`, `p28/sources.cjs` | PortWatch and GPR retrieval, certification, cadence and monthly coverage |
| `p28/run.cjs`, `stage.cjs`, `engine.cjs`, `store.cjs`, `review.cjs`, `verify.cjs` | Daily orchestration, staged data build, version retention, validation, rollback and review gating |
| `p28/run.ps1`, `schedule.ps1`, `p34/weekly/schedule.ps1` | Original optional Windows scheduled-task entry points. Do not install these on a review machine; they require a prepared authorized local checkout. |
| `p35/weekly/` and `p351-contract/` | Weekly publication, policy gating, verified manifest, receipt and application refresh |
| `model-lab/`, `p2/`, `p25/`, `p26/`, `p27/` | Environmental scoring, category scope, regulatory review and risk logic |

## Required inputs and limits

- Node.js 24+, Windows/PowerShell for the original scheduler, and a lawful WTO ePing API subscription issued to the operator by the [WTO API portal](https://apiportal.wto.org/). Set `WTO_API_KEY` only in your own local session or secrets store; do not commit it. `.env.example` documents the variable and contains no secret. The original PowerShell wrapper has an optional local encrypted credential-file lookup; no such file is shared.
- Source connectors use official [WTO ePing](https://data.wto.org/dataset/ext_eping), [IMF PortWatch Daily Ports Data](https://portwatch.imf.org/), and [Caldara & Iacoviello country GPR](https://www.matteoiacoviello.com/gpr_country.htm). See the root THIRD_PARTY_NOTICES for data rights, attribution and transformation details.
- The original updater depends on its authorized baseline corpus and private source-specific metadata, e.g. `market-check/wto20-20261219/coverage.json`, `market-check/selected.json`, `eping/WTOlab/members.json`, `p2/output/`, `p26/output/quality.json`, `pipeline/snapshots/`, `pipeline/raw/`, `data-20261216/gpr/raw.dta`, `p25/queue.json`, semantic review records, historical source files and original report captions. These are absent from the public review copy, not silently fabricated. The private course ZIP also deliberately excludes some development-workspace baseline inputs; full operational replay requires the separately maintained authorized original workspace. Do not fetch, reconstruct or republish the original source corpus without checking source rights and account terms.
- `backend-original/src/build.cjs` and related adapter/release code show the original build contract, not the current public build. Original assets and captions are not duplicated here; instead `npm run build` reproduces the reviewed public HTML with the clean sources in the root tree. This prevents accidentally publishing unreviewed source data. The original scheduler wiring includes an older `p40/release.cjs` route not bundled here.
- Original complete private course materials (including historical evidence, sample reports and more detailed source notes) can be reviewed by a teacher if the repository owner grants access to https://github.com/rrose711/DADA-Trade-Risk at the fixed commit above. There is no anonymous access to that private repository. No access is granted by this README.

## Verification

Run `npm test` from the public root: public presentation/model tests and synthetic backend checks execute without API credentials. Backend tests verify event deduplication, calendar partitioning and atomic version retention with integrity fallback / rejection of secret-like fields. Original data collection is not invoked, no scheduler task is installed, and no claim is made that a fresh public checkout can live-replay the original dataset. End-to-end original archival tests passed 37/37 separately; the public tests are a different limited suite.