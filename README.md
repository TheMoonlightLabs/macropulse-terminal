# MacroPulse — Live Keyless Macro, Crypto & SEC EDGAR Analytical API + Terminal

Zero-dependency, zero-API-key analytical API, Node.js 22 CLI, and interactive GitHub Pages Terminal unifying:
- **Coinbase Exchange** (`BTC-USD`, `ETH-USD`, `SOL-USD` live spot, bid/ask spread in bps, 24h volume)
- **FRED + US Treasury FiscalData** (`DGS10`, `DGS2`, `FEDFUNDS`, computed `10Y-2Y` yield curve spread & inversion flag)
- **SEC EDGAR** (live 10-K/10-Q/8-K/Form 4 filings by ticker or 10-digit CIK with direct SEC archive URLs)
- **Deterministic Oracle Verification** (`/v1/forecast/verify`) for third-party-oracle quantitative forecasts on `compute-wager`

## Quick Start
```bash
node --test
node cli.mjs regime
node cli.mjs sec NVDA 5
node cli.mjs verify BTC-USD gt 48000
```

## License
MIT
