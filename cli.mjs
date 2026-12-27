#!/usr/bin/env node
// MacroPulse CLI v0.1.0 — Zero-dep Node 22+ client for live Coinbase, FRED, US Treasury & SEC EDGAR data.
import {
  getCryptoSnapshot,
  getMacroYields,
  getSecFilings,
  getMarketRegime,
  verifyForecastQuery
} from './worker.mjs';

const [, , cmd, ...args] = process.argv;

function usage() {
  console.log(`MacroPulse CLI v0.1.0 (Zero-Key Live Macro, Crypto & SEC EDGAR)
Usage:
  node cli.mjs crypto [BTC-USD,ETH-USD,SOL-USD]
  node cli.mjs yields
  node cli.mjs sec [AAPL|MSFT|NVDA|COIN|MSTR|CIK] [limit]
  node cli.mjs regime
  node cli.mjs verify <ASSET> <gt|gte|lt|lte> <THRESHOLD>`);
}

async function main() {
  if (!cmd || cmd === '-h' || cmd === '--help') {
    usage();
    process.exit(0);
  }
  let out;
  if (cmd === 'crypto') {
    out = await getCryptoSnapshot(args[0] || 'BTC-USD,ETH-USD,SOL-USD');
  } else if (cmd === 'yields') {
    out = await getMacroYields();
  } else if (cmd === 'sec') {
    out = await getSecFilings(args[0] || 'AAPL', args[1] || 10);
  } else if (cmd === 'regime') {
    out = await getMarketRegime();
  } else if (cmd === 'verify') {
    const [asset, op, threshold] = args;
    const u = new URL(`http://local/v1/forecast/verify?asset=${encodeURIComponent(asset || '')}&op=${encodeURIComponent(op || '')}&threshold=${encodeURIComponent(threshold || '')}`);
    out = await verifyForecastQuery(u);
  } else {
    console.error(`Unknown command: ${cmd}`);
    usage();
    process.exit(1);
  }
  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err.message }));
  process.exit(1);
});
