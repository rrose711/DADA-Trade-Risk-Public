# DADA · P4.1 public source review

This is a separate, explicitly scoped frontend and risk-model source release. The private archival course submission remains fixed at commit 678d37fdc2c03408cf8f03702e503308843861c4. This public source includes the original data-update implementation for code review, not the private operational data or credentials required to run it. It does not contain private archive copies, raw API responses, original data attachments, generated sample PDFs, or operational credentials. The public site does not run the live data collection/update backend.

## Reproduce

Node.js 24+, no external packages required:
```
npm run build
npm test
```
Open generated `index.html` in a modern browser. Built-in inputs are simulated; clicking the report creates printable HTML locally.

- `src/core/engine.js`: model and risk interval evaluation
- `src/ui/`: map, interaction, layout
- `src/report/`: report model, charts, printable report
- `data/public-snapshot.json`: reviewed static public derivative; source period 2026-11 / WTO through 2026-12-27, batch 20261228033003503-3056
- `data/public-context.json`: public SHA-256 and prior derived score comparison only
- `tests/`: selected public data, numerical regression and reproducible build checks
- [Data attribution and third-party notices](THIRD_PARTY_NOTICES.txt), [AI use disclosure](AI_USAGE.md)

The public derivative omits unused port totals and WTO source scope text; titles are paraphrased. All retained numerical model fields match the private source snapshot. No claim of deployed automatic updates.

## Live demonstration and original updater code

- Public interaction: https://rrose711.github.io/dada/
- [Original data-update implementation and reproduction limits](BACKEND_REVIEW.md). Review all actual official-source collectors, scheduler, staged publication and failure-retention code in `backend-original/`. The full upstream corpus is not redistributed; the public website uses a fixed audited data snapshot.
