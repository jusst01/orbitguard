import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { aggregate, checkBeforeSign, ed25519PrivateKeyFromSeedHex, parseArgs, parseTrade, reconcileLab } from './sync-secondary-oracle.mjs';

// BM-2612-001 Slice B note: ML-DSA-44 (CAP-87) signing tests are intentionally
// absent — as of basis 23f9e1d there is no PQ support in scripts/ or
// contracts/secondary-oracle (no submit_pq_signed_price / set_pq_signer).
// Add ML-DSA-44 sign/verify + bad-context/nonce tests when Slice A lands it;
// do not fabricate PQ coverage against code that does not exist yet.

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

test('Ed25519 signing: RFC 8032 vector, determinism, tamper and wrong-key rejection', () => {
  // RFC 8032 TEST 1: seed -> public key, empty-message signature.
  const seedHex = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
  const priv = ed25519PrivateKeyFromSeedHex(seedHex);
  const pub = crypto.createPublicKey(priv);
  const pubRaw = pub.export({ format: 'jwk' }).x;
  assert.equal(Buffer.from(pubRaw, 'base64url').toString('hex'),
    'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');

  const payload = Buffer.from('bellmark-secondary-oracle:XLM:11234567:1800000000:42');
  const sig = crypto.sign(null, payload, priv);
  assert.equal(sig.length, 64);
  assert.equal(crypto.verify(null, payload, pub, sig), true);
  // Ed25519 is deterministic: same seed + payload -> identical signature.
  assert.deepEqual(crypto.sign(null, payload, ed25519PrivateKeyFromSeedHex(seedHex)), sig);
  // Any payload tamper (price, timestamp or nonce analog) fails verification.
  for (const tampered of [
    'bellmark-secondary-oracle:XLM:11234568:1800000000:42',
    'bellmark-secondary-oracle:XLM:11234567:1800000001:42',
    'bellmark-secondary-oracle:XLM:11234567:1800000000:43',
    'bellmark-secondary-oracle:BTC:11234567:1800000000:42',
  ]) {
    assert.equal(crypto.verify(null, Buffer.from(tampered), pub, sig), false);
  }
  // A different signer seed cannot produce a signature this pubkey accepts.
  const otherPriv = ed25519PrivateKeyFromSeedHex('00'.repeat(31) + '01');
  const otherSig = crypto.sign(null, payload, otherPriv);
  assert.equal(crypto.verify(null, payload, pub, otherSig), false);
  assert.equal(crypto.verify(null, payload, crypto.createPublicKey(otherPriv), otherSig), true);
  // Corrupted signature bytes are rejected, not silently accepted.
  const badSig = Buffer.from(sig); badSig[0] ^= 0xff;
  assert.equal(crypto.verify(null, payload, pub, badSig), false);
});

test('lab reconciliation: uncertain clear response verified by re-read; inactive cleans state', async () => {
  // clear() throws (TX response uncertain) but on-chain re-read says false:
  // reconciliation succeeds and local firstSeen is removed.
  const state = { k: now };
  const reads = [true, false];
  await reconcileLab({ state, key: 'k', force: true, threshold: 720, clock: () => now,
    save: () => {},
    read: async () => reads.shift(),
    clear: async () => { throw new Error('sendTransaction timeout'); } });
  assert.deepEqual(state, {});

  // Already inactive with a stale local entry: no clear call, state cleaned.
  const state2 = { k: now - 10000, other: now };
  let clears = 0;
  const action = await reconcileLab({ state: state2, key: 'k', threshold: 720, clock: () => now,
    save: () => {}, read: async () => false, clear: async () => { clears++; } });
  assert.equal(action, 'is_lab_overridden=false');
  assert.equal(clears, 0);
  assert.deepEqual(state2, { other: now });
});

test('lab reconciliation: threshold boundary and non-boolean status', async () => {
  // age == threshold clears (only age < threshold waits).
  const state = { k: now };
  let clears = 0;
  const reads = [true, false];
  await reconcileLab({ state, key: 'k', threshold: 720, clock: () => now + 720,
    save: () => {}, read: async () => reads.shift(), clear: async () => { clears++; } });
  assert.equal(clears, 1);
  assert.deepEqual(state, {});

  // Non-boolean lab status is unknown: throws and leaves state untouched.
  for (const bogus of [undefined, null, 'true', 1, 0]) {
    const s = { k: now };
    await assert.rejects(reconcileLab({ state: s, key: 'k', threshold: 720, clock: () => now,
      save: () => { throw new Error('must not save'); },
      read: async () => bogus, clear: async () => {} }), /Unknown/);
    assert.deepEqual(s, { k: now });
  }
});
