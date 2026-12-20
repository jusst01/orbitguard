import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, checkBeforeSign, parseArgs, parseTrade, reconcileLab } from './sync-secondary-oracle.mjs';

const now = 1800000000;
const quote = (source, price8, delta = 0) => ({ source, price8, observedAtSec: now + delta });
const a = quote('kraken', 990000n, -300);
const b = quote('coinbase', 1010000n, 60);

test('CLI rejects bypasses, unknown assets and unsafe thresholds', () => {
  for (const flag of ['--allow-single-source', '--allow-custom-asset', '--orphan-lab-secs',
    ...['', '0', '-1', 'NaN', 'Infinity', '1.2', '9007199254740992', '1=2'].map(x => `--orphan-lab-secs=${x}`)]) {
    assert.throws(() => parseArgs([flag]));
  }
  assert.throws(() => parseArgs(['id', 'BTC,DOGE']));
  assert.deepEqual(parseArgs(['--clear-lab']), { contract: undefined, assets: ['XLM','BTC','ETH'], clearLab: true, threshold: 720 });
  assert.equal(parseArgs(['--orphan-lab-secs=1']).threshold, 1);
});

test('trade timestamps come from the exchange, not fetch time', () => {
  const data = {
    kraken: { result: { XXLMZUSD: [['1.123456785', '2', now - 1.5]] } },
    coinbase: { price: '1.123456785', time: new Date((now - 2) * 1000).toISOString() },
    bitstamp: [{ price: '1.123456785', date: String(now - 2) }],
  };
  for (const [source, raw] of Object.entries(data)) {
    assert.deepEqual(parseTrade(source, 'XLM', raw, now), quote(source, 112345679n, -2));
    assert.equal(parseTrade(source, 'XLM', raw, now + 299), null);
    assert.equal(parseTrade(source, 'XLM', raw, now - 63), null);
  }
  assert.equal(parseTrade('kraken', 'XLM', { result: { XXLMZUSD: [['1', '2']] } }, now), null);
  assert.equal(parseTrade('coinbase', 'XLM', {price:'1'}, now), null);
  for (const date of [undefined, '', 'bad', '0', `${now}.5`, `${now}000`]) {
    assert.equal(parseTrade('bitstamp', 'XLM', [{date, price:'1'}], now), null);
  }
  for (const price of ['0', '-1', 'Infinity', '0.000000001']) {
    assert.equal(parseTrade('coinbase', 'XLM', {...data.coinbase, price}, now), null);
  }
});

test('inclusive time and 200 bps limits, oldest timestamp, sign-time expiry', () => {
  const batch = aggregate([b, a, quote('bitstamp', 1n, -301)], now);
  assert.equal(batch.price8, 1000000n);
  assert.equal(batch.ts, now - 300);
  assert.equal(batch.sourceSpreadBps, 200);
  checkBeforeSign(batch.sources, now);
  assert.throws(() => checkBeforeSign(batch.sources, now + 1));
  assert.throws(() => aggregate([a, {...b, price8: b.price8 + 1n}], now), /spread/);
  assert.equal(aggregate([a,b,quote('bitstamp',1000010n)], now).price8, 1000010n);
});

test('two distinct positive valid sources required', () => {
  for (const other of [a, {...b, price8:0n}, {...b, price8:-1n},
    ...[0, NaN, Infinity, now + 0.1, now - 301, now + 61].map(observedAtSec => ({...b, observedAtSec}))]) {
    assert.throws(() => aggregate([a, other], now), /distinct/);
  }
});

test('local firstSeen persists immediately; hash alone cannot clear it', async () => {
  const state = {}, writes = [];
  let t = now, clears = 0;
  const opts = { state, key: 'test', threshold:720, clock:()=>t, save:s=>writes.push({...s}),
    read:async()=>true, clear:async()=>{ clears++; return {hash:'unconfirmed'}; } };
  await reconcileLab(opts);
  assert.deepEqual(writes, [{test: now}]);
  t += 719;
  await reconcileLab(opts);
  assert.equal(clears, 0);
  t++;
  await assert.rejects(reconcileLab(opts), /not confirmed/);
  assert.equal(clears, 1);
  await assert.rejects(reconcileLab({...opts, read:async()=>null}), /Unknown/);
  assert.equal(state.test, now);
  const reads = [true, false];
  await reconcileLab({...opts, read:async()=>reads.shift()});
  assert.deepEqual(writes, [{test:now}, {}]);
});

test('forced clear verifies false even on first sight, preserves other keys', async () => {
  const state = {other:now}, reads = [true, null];
  const opts = { state, key:'asset', force:true, threshold:720, clock:()=>now,
    read:async()=>reads.shift(), clear:async()=>{}, save:()=>{} };
  await assert.rejects(reconcileLab(opts), /not confirmed/);
  assert.equal(state.asset, now);
  reads.push(false);
  await reconcileLab(opts);
  assert.deepEqual(state, {other:now});
});
