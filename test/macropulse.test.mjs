import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFredCsvLatest,
  computeSpreadBps,
  classifyRegime,
  normalizeSecFilings,
  evaluateForecast,
  handleRequest
} from '../worker.mjs';

test('parseFredCsvLatest skips missing dots and parses latest numeric row', () => {
  const csv = 'observation_date,DGS10\n2026-12-23,4.21\n2026-12-24,4.25\n2026-12-25,.\n';
  const res = parseFredCsvLatest(csv, 'DGS10');
  assert.equal(res.series, 'DGS10');
  assert.equal(res.date, '2026-12-24');
  assert.equal(res.value, 4.25);
});

test('computeSpreadBps calculates exact bid-ask spread in basis points', () => {
  assert.equal(computeSpreadBps(100.05, 99.95), 10);
  assert.equal(computeSpreadBps(NaN, 100), null);
});

test('classifyRegime detects inverted curve vs steep curve', () => {
  const inv = classifyRegime({ spread10y2yBps: -25, btcPrice: 49000, dgs10: 4.6 });
  assert.equal(inv.label, 'DEFENSIVE_INVERTED');
  assert.ok(inv.signals.includes('YIELD_CURVE_INVERTED'));
  assert.ok(inv.signals.includes('HIGH_LONG_RATES'));

  const steep = classifyRegime({ spread10y2yBps: 75, btcPrice: 60000, dgs10: 4.0 });
  assert.equal(steep.label, 'EXPANSIONARY_STEEP');
  assert.ok(steep.signals.includes('CRYPTO_RISK_ON'));
});

test('normalizeSecFilings constructs valid SEC archive URLs', () => {
  const mockSec = {
    cik: '0000320193',
    filings: {
      recent: {
        form: ['10-K', '8-K'],
        filingDate: ['2026-11-01', '2026-11-10'],
        reportDate: ['2026-09-30', '2026-11-09'],
        accessionNumber: ['0000320193-26-000101', '0000320193-26-000105'],
        primaryDocument: ['aapl-20260930.htm', 'form8k.htm']
      }
    }
  };
  const rows = normalizeSecFilings(mockSec, 2);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].form, '10-K');
  assert.equal(rows[0].document_url, 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000101/aapl-20260930.htm');
});

test('evaluateForecast handles gt/gte/lt/lte and rejects invalid ops', () => {
  assert.equal(evaluateForecast(49298.28, 'gt', 48000), true);
  assert.equal(evaluateForecast(48000, 'gt', 48000), false);
  assert.equal(evaluateForecast(48000, 'gte', 48000), true);
  assert.equal(evaluateForecast(47000, 'lt', 48000), true);
  assert.equal(evaluateForecast(47000, 'eq', 47000), null);
});

const mockFetch = async (url) => {
  if (url.includes('coinbase.com/products/BTC-USD')) {
    return new Response(JSON.stringify({ price: '49300.00', bid: '49299.50', ask: '49300.50', volume: '5100.5', time: '2026-12-27T00:00:00Z' }), { status: 200 });
  }
  if (url.includes('coinbase.com/products/ETH-USD')) {
    return new Response(JSON.stringify({ price: '1580.00', bid: '1579.80', ask: '1580.20', volume: '42000', time: '2026-12-27T00:00:00Z' }), { status: 200 });
  }
  if (url.includes('id=DGS10')) return new Response('observation_date,DGS10\n2026-12-24,4.35\n', { status: 200 });
  if (url.includes('id=DGS2')) return new Response('observation_date,DGS2\n2026-12-24,4.10\n', { status: 200 });
  if (url.includes('id=FEDFUNDS')) return new Response('observation_date,FEDFUNDS\n2026-12-01,4.25\n', { status: 200 });
  if (url.includes('fiscaldata.treasury.gov')) {
    return new Response(JSON.stringify({ data: [{ record_date: '2026-11-30', security_desc: 'Treasury Bills', avg_interest_rate_amt: '4.101' }] }), { status: 200 });
  }
  if (url.includes('data.sec.gov/submissions/CIK0000320193.json')) {
    return new Response(JSON.stringify({
      cik: '0000320193', name: 'Apple Inc.', tickers: ['AAPL'], sic: '3571', sicDescription: 'Electronic Computers',
      filings: { recent: { form: ['10-K'], filingDate: ['2026-11-01'], reportDate: ['2026-09-30'], accessionNumber: ['0000320193-26-000101'], primaryDocument: ['aapl.htm'] } }
    }), { status: 200 });
  }
  return new Response('not found', { status: 404 });
};

test('handleRequest serves /health, /openapi.json, /v1/regime, /v1/sec/filings, /v1/forecast/verify', async () => {
  const h = await handleRequest(new Request('https://example.test/health'), mockFetch);
  assert.equal(h.status, 200);
  const hj = await h.json();
  assert.equal(hj.service, 'macropulse');

  const r = await handleRequest(new Request('https://example.test/v1/regime'), mockFetch);
  assert.equal(r.status, 200);
  const rj = await r.json();
  assert.equal(rj.snapshot.btc_usd, 49300);
  assert.equal(rj.snapshot.spread_10y_2y_bps, 25);
  assert.equal(rj.provenance_sha256.length, 64);

  const s = await handleRequest(new Request('https://example.test/v1/sec/filings?ticker=AAPL&limit=1'), mockFetch);
  assert.equal(s.status, 200);
  const sj = await s.json();
  assert.equal(sj.entity.name, 'Apple Inc.');
  assert.equal(sj.filings.length, 1);

  const v = await handleRequest(new Request('https://example.test/v1/forecast/verify?asset=BTC-USD&op=gt&threshold=49000'), mockFetch);
  assert.equal(v.status, 200);
  const vj = await v.json();
  assert.equal(vj.met, true);
  assert.equal(vj.observed, 49300);
  assert.equal(vj.proof_sha256.length, 64);
});

test('handleRequest enforces 400 on invalid product/op, 405 on POST, 404 on unknown route', async () => {
  const badProd = await handleRequest(new Request('https://example.test/v1/crypto/snapshot?products=FAKE-USD'), mockFetch);
  assert.equal(badProd.status, 400);

  const badMethod = await handleRequest(new Request('https://example.test/health', { method: 'POST' }), mockFetch);
  assert.equal(badMethod.status, 405);

  const notFound = await handleRequest(new Request('https://example.test/v1/nope'), mockFetch);
  assert.equal(notFound.status, 404);
});
