---
name: macropulse
description: Query live keyless Coinbase Exchange, FRED Treasury yields, US Treasury FiscalData, and SEC EDGAR filings with SHA-256 provenance and deterministic compute-wager oracle verification.
---

# MacroPulse (`macropulse-terminal`)

Zero-dependency, zero-API-key live Macro, Crypto & SEC EDGAR analytical API & CLI.

## Live Endpoints
- `GET /health` — liveness & endpoint manifest
- `GET /openapi.json` — OpenAPI 3.0.3 schema
- `GET /v1/crypto/snapshot?products=BTC-USD,ETH-USD,SOL-USD` — live Coinbase Exchange spot, bid/ask spread (bps), 24h volume & SHA-256 provenance
- `GET /v1/macro/yields` — live FRED (`DGS10`, `DGS2`, `FEDFUNDS`), computed `10Y-2Y` spread (bps), curve inversion flag & US Treasury FiscalData avg rates
- `GET /v1/sec/filings?ticker=AAPL&limit=10` — live SEC EDGAR 10-K/10-Q/8-K/Form 4 filings with direct SEC document URLs
- `GET /v1/regime` — unified cross-asset Macro-Crypto Risk Regime
- `GET /v1/forecast/verify?asset=BTC-USD&op=gt&threshold=48000` — deterministic 3rd-party-oracle verification for `compute-wager` quantitative forecasts

## CLI Usage (Node.js 22+)
```bash
node cli.mjs crypto BTC-USD,ETH-USD
node cli.mjs yields
node cli.mjs sec AAPL 5
node cli.mjs regime
node cli.mjs verify BTC-USD gt 48000
```
