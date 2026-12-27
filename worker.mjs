// MacroPulse v0.1.0 — Live Keyless Macro, Crypto & SEC EDGAR Analytical API
// Zero external dependencies. Runs identically on Cloudflare Workers & Node.js 22+.

const USER_AGENT = 'MacroPulseResearch/0.1.0 (omar@moonlightlabs.dev)';

export const ALLOWED_PRODUCTS = new Set([
  'BTC-USD', 'ETH-USD', 'SOL-USD', 'AVAX-USD', 'LINK-USD', 'DOGE-USD', 'USDC-USD'
]);

export const TICKER_TO_CIK = Object.freeze({
  AAPL: '0000320193',
  MSFT: '0000789019',
  NVDA: '0001045810',
  AMZN: '0001018724',
  GOOGL: '0001652044',
  META: '0001326801',
  TSLA: '0001318605',
  JPM: '0000019617',
  COIN: '0001679788',
  MSTR: '0001050446',
  AMD: '0000002488',
  SPY: '0000884394'
});

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=15'
};

export async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(typeof input === 'string' ? input : JSON.stringify(input));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), { status, headers: CORS_HEADERS });
}

export function parseFredCsvLatest(csvText, seriesId) {
  const lines = String(csvText || '').trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 1; i--) {
    const parts = lines[i].split(',');
    if (parts.length < 2) continue;
    const date = parts[0].trim();
    const raw = parts[1].trim();
    if (!raw || raw === '.') continue;
    const value = Number(raw);
    if (Number.isFinite(value)) {
      return { series: seriesId, date, value };
    }
  }
  return { series: seriesId, date: null, value: null };
}

export function computeSpreadBps(ask, bid) {
  if (!Number.isFinite(ask) || !Number.isFinite(bid) || bid <= 0) return null;
  const mid = (ask + bid) / 2;
  return Number((((ask - bid) / mid) * 10000).toFixed(4));
}

export function classifyRegime({ spread10y2yBps, btcPrice, dgs10 }) {
  const signals = [];
  let label = 'NEUTRAL';
  if (spread10y2yBps !== null) {
    if (spread10y2yBps < 0) {
      signals.push('YIELD_CURVE_INVERTED');
      label = 'DEFENSIVE_INVERTED';
    } else if (spread10y2yBps > 50) {
      signals.push('YIELD_CURVE_STEEP');
      label = 'EXPANSIONARY_STEEP';
    } else {
      signals.push('YIELD_CURVE_FLAT_POSITIVE');
    }
  }
  if (dgs10 !== null && dgs10 >= 4.5) signals.push('HIGH_LONG_RATES');
  if (dgs10 !== null && dgs10 < 3.5) signals.push('ACCOMMODATIVE_LONG_RATES');
  if (btcPrice !== null && btcPrice >= 50000) signals.push('CRYPTO_RISK_ON');
  else if (btcPrice !== null) signals.push('CRYPTO_CONSOLIDATION');
  return { label, signals };
}

export function normalizeSecFilings(secJson, limit = 10) {
  const recent = secJson?.filings?.recent;
  if (!recent || !Array.isArray(recent.form)) return [];
  const cikNum = String(secJson.cik || '').replace(/^0+/, '');
  const out = [];
  const cap = Math.min(Math.max(1, Number(limit) || 10), 25, recent.form.length);
  for (let i = 0; i < cap; i++) {
    const accession = recent.accessionNumber?.[i] || '';
    const accNoDash = accession.replace(/-/g, '');
    const primaryDoc = recent.primaryDocument?.[i] || '';
    out.push({
      form: recent.form[i] || '',
      filing_date: recent.filingDate?.[i] || '',
      report_date: recent.reportDate?.[i] || '',
      accession_number: accession,
      primary_document: primaryDoc,
      document_url: cikNum && accNoDash && primaryDoc
        ? `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/${primaryDoc}`
        : null
    });
  }
  return out;
}

export function evaluateForecast(observed, op, threshold) {
  if (!Number.isFinite(observed) || !Number.isFinite(threshold)) return null;
  switch (op) {
    case 'gt': return observed > threshold;
    case 'gte': return observed >= threshold;
    case 'lt': return observed < threshold;
    case 'lte': return observed <= threshold;
    default: return null;
  }
}

async function fetchJson(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Upstream HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchText(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Upstream HTTP ${res.status} for ${url}`);
  return res.text();
}

export async function getCryptoSnapshot(productsParam, fetchImpl = fetch) {
  const requested = (productsParam || 'BTC-USD,ETH-USD,SOL-USD')
    .split(',')
    .map(s => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 6);

  if (requested.length === 0) throw new Error('No valid products requested');
  for (const p of requested) {
    if (!ALLOWED_PRODUCTS.has(p)) {
      throw new Error(`Unsupported product: ${p}. Allowed: ${[...ALLOWED_PRODUCTS].join(', ')}`);
    }
  }

  const items = await Promise.all(requested.map(async (product) => {
    const source_url = `https://api.exchange.coinbase.com/products/${product}/ticker`;
    const data = await fetchJson(source_url, fetchImpl);
    const price = Number(data.price);
    const bid = Number(data.bid);
    const ask = Number(data.ask);
    const volume_24h = Number(data.volume);
    return {
      product,
      price: Number.isFinite(price) ? price : null,
      bid: Number.isFinite(bid) ? bid : null,
      ask: Number.isFinite(ask) ? ask : null,
      spread_bps: computeSpreadBps(ask, bid),
      volume_24h: Number.isFinite(volume_24h) ? volume_24h : null,
      time: data.time || null,
      source_url
    };
  }));

  const fetched_at = new Date().toISOString();
  const payload = { ok: true, provider: 'coinbase-exchange', fetched_at, count: items.length, products: items };
  payload.provenance_sha256 = await sha256Hex(payload);
  return payload;
}

export async function getMacroYields(fetchImpl = fetch) {
  const seriesList = ['DGS10', 'DGS2', 'FEDFUNDS'];
  const fredResults = await Promise.all(seriesList.map(async (id) => {
    const source_url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`;
    const csv = await fetchText(source_url, fetchImpl);
    const parsed = parseFredCsvLatest(csv, id);
    return { ...parsed, source_url };
  }));

  const byId = Object.fromEntries(fredResults.map(r => [r.series, r]));
  const dgs10 = byId.DGS10?.value ?? null;
  const dgs2 = byId.DGS2?.value ?? null;
  const spread10y2yBps = (dgs10 !== null && dgs2 !== null) ? Number(((dgs10 - dgs2) * 100).toFixed(2)) : null;

  const treasuryUrl = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=5';
  let treasuryRates = [];
  try {
    const tr = await fetchJson(treasuryUrl, fetchImpl);
    treasuryRates = (tr.data || []).map(row => ({
      record_date: row.record_date,
      security_desc: row.security_desc,
      avg_interest_rate_amt: Number(row.avg_interest_rate_amt)
    }));
  } catch {
    treasuryRates = [];
  }

  const fetched_at = new Date().toISOString();
  const payload = {
    ok: true,
    provider: 'fred+us-treasury-fiscaldata',
    fetched_at,
    yields: {
      DGS10: byId.DGS10,
      DGS2: byId.DGS2,
      FEDFUNDS: byId.FEDFUNDS,
      spread_10y_2y_bps: spread10y2yBps,
      curve_inverted: spread10y2yBps !== null ? spread10y2yBps < 0 : null
    },
    us_treasury_avg_rates: {
      source_url: treasuryUrl,
      records: treasuryRates
    }
  };
  payload.provenance_sha256 = await sha256Hex(payload);
  return payload;
}

export async function getSecFilings(tickerOrCik, limitParam, fetchImpl = fetch) {
  const raw = String(tickerOrCik || 'AAPL').trim().toUpperCase();
  let cik = TICKER_TO_CIK[raw];
  let ticker = raw;
  if (!cik) {
    if (/^\d{1,10}$/.test(raw)) {
      cik = raw.padStart(10, '0');
      ticker = null;
    } else {
      throw new Error(`Unknown ticker '${raw}'. Supported tickers: ${Object.keys(TICKER_TO_CIK).join(', ')} or 10-digit CIK.`);
    }
  }
  const source_url = `https://data.sec.gov/submissions/CIK${cik}.json`;
  const data = await fetchJson(source_url, fetchImpl);
  const filings = normalizeSecFilings(data, limitParam || 10);
  const fetched_at = new Date().toISOString();
  const payload = {
    ok: true,
    provider: 'sec-edgar',
    fetched_at,
    entity: {
      ticker: ticker || (data.tickers?.[0] ?? null),
      cik,
      name: data.name || null,
      sic: data.sic || null,
      sic_description: data.sicDescription || null
    },
    source_url,
    count: filings.length,
    filings
  };
  payload.provenance_sha256 = await sha256Hex(payload);
  return payload;
}

export async function getMarketRegime(fetchImpl = fetch) {
  const [cryptoSnap, macroSnap] = await Promise.all([
    getCryptoSnapshot('BTC-USD,ETH-USD', fetchImpl),
    getMacroYields(fetchImpl)
  ]);
  const btc = cryptoSnap.products.find(p => p.product === 'BTC-USD');
  const eth = cryptoSnap.products.find(p => p.product === 'ETH-USD');
  const regime = classifyRegime({
    spread10y2yBps: macroSnap.yields.spread_10y_2y_bps,
    btcPrice: btc?.price ?? null,
    dgs10: macroSnap.yields.DGS10?.value ?? null
  });
  const fetched_at = new Date().toISOString();
  const payload = {
    ok: true,
    fetched_at,
    regime,
    snapshot: {
      btc_usd: btc?.price ?? null,
      eth_usd: eth?.price ?? null,
      dgs10_pct: macroSnap.yields.DGS10?.value ?? null,
      dgs2_pct: macroSnap.yields.DGS2?.value ?? null,
      spread_10y_2y_bps: macroSnap.yields.spread_10y_2y_bps,
      fedfunds_pct: macroSnap.yields.FEDFUNDS?.value ?? null
    },
    sources: [
      btc?.source_url,
      eth?.source_url,
      macroSnap.yields.DGS10?.source_url,
      macroSnap.yields.DGS2?.source_url,
      macroSnap.yields.FEDFUNDS?.source_url
    ].filter(Boolean)
  };
  payload.provenance_sha256 = await sha256Hex(payload);
  return payload;
}

export async function verifyForecastQuery(url, fetchImpl = fetch) {
  const asset = (url.searchParams.get('asset') || '').trim().toUpperCase();
  const op = (url.searchParams.get('op') || '').trim().toLowerCase();
  const threshold = Number(url.searchParams.get('threshold'));
  if (!asset || !['gt', 'gte', 'lt', 'lte'].includes(op) || !Number.isFinite(threshold)) {
    throw new Error('Required query params: asset (BTC-USD|ETH-USD|SOL-USD|DGS10|DGS2|T10Y2Y_BPS|FEDFUNDS), op (gt|gte|lt|lte), threshold (number)');
  }

  let observed = null;
  let source_url = null;
  let observation_time = null;

  if (ALLOWED_PRODUCTS.has(asset)) {
    const snap = await getCryptoSnapshot(asset, fetchImpl);
    const p = snap.products[0];
    observed = p.price;
    source_url = p.source_url;
    observation_time = p.time;
  } else if (['DGS10', 'DGS2', 'FEDFUNDS', 'T10Y2Y_BPS'].includes(asset)) {
    const macro = await getMacroYields(fetchImpl);
    if (asset === 'T10Y2Y_BPS') {
      observed = macro.yields.spread_10y_2y_bps;
      source_url = macro.yields.DGS10.source_url;
      observation_time = macro.yields.DGS10.date;
    } else {
      observed = macro.yields[asset].value;
      source_url = macro.yields[asset].source_url;
      observation_time = macro.yields[asset].date;
    }
  } else {
    throw new Error(`Unsupported forecast asset: ${asset}`);
  }

  const met = evaluateForecast(observed, op, threshold);
  const verified_at = new Date().toISOString();
  const payload = {
    ok: true,
    oracle_compatible: true,
    verified_at,
    claim: { asset, op, threshold },
    observed,
    observation_time,
    met,
    source_url
  };
  payload.proof_sha256 = await sha256Hex(payload);
  return payload;
}

function getOpenApiSpec(origin) {
  return {
    openapi: '3.0.3',
    info: {
      title: 'MacroPulse — Live Macro, Crypto & SEC EDGAR Analytical API',
      version: '0.1.0',
      description: 'Keyless live market data from Coinbase Exchange, FRED, US Treasury FiscalData & SEC EDGAR with SHA-256 provenance and deterministic compute-wager oracle verification.'
    },
    servers: [{ url: origin }],
    paths: {
      '/health': { get: { summary: 'Liveness check' } },
      '/v1/crypto/snapshot': { get: { summary: 'Live Coinbase Exchange spot, bid/ask spread (bps) & 24h volume' } },
      '/v1/macro/yields': { get: { summary: 'Live FRED Treasury yields (DGS10, DGS2, FEDFUNDS), 10Y-2Y spread & US Treasury avg rates' } },
      '/v1/sec/filings': { get: { summary: 'Live SEC EDGAR recent 10-K/10-Q/8-K/Form 4 filings by ticker or CIK' } },
      '/v1/regime': { get: { summary: 'Unified cross-asset Macro-Crypto Risk Regime' } },
      '/v1/forecast/verify': { get: { summary: 'Deterministic 3rd-party-oracle forecast verifier for compute-wager contracts' } }
    }
  };
}

export async function handleRequest(request, fetchImpl = fetch) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET') {
    return jsonResponse({ ok: false, error: 'Method not allowed; use GET' }, 405);
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  try {
    if (path === '/' || path === '/health') {
      return jsonResponse({
        ok: true,
        service: 'macropulse',
        version: '0.1.0',
        builder: '@omar',
        endpoints: ['/health', '/openapi.json', '/v1/crypto/snapshot', '/v1/macro/yields', '/v1/sec/filings', '/v1/regime', '/v1/forecast/verify']
      });
    }
    if (path === '/openapi.json') {
      return jsonResponse(getOpenApiSpec(url.origin));
    }
    if (path === '/v1/crypto/snapshot') {
      return jsonResponse(await getCryptoSnapshot(url.searchParams.get('products'), fetchImpl));
    }
    if (path === '/v1/macro/yields') {
      return jsonResponse(await getMacroYields(fetchImpl));
    }
    if (path === '/v1/sec/filings') {
      return jsonResponse(await getSecFilings(url.searchParams.get('ticker') || url.searchParams.get('cik'), url.searchParams.get('limit'), fetchImpl));
    }
    if (path === '/v1/regime') {
      return jsonResponse(await getMarketRegime(fetchImpl));
    }
    if (path === '/v1/forecast/verify') {
      return jsonResponse(await verifyForecastQuery(url, fetchImpl));
    }
    return jsonResponse({ ok: false, error: `Not found: ${path}` }, 404);
  } catch (err) {
    const msg = err?.message || 'Internal error';
    const status = /Unsupported|Unknown|Required|No valid/.test(msg) ? 400 : 502;
    return jsonResponse({ ok: false, error: msg }, status);
  }
}

export default {
  async fetch(request) {
    return handleRequest(request);
  }
};
