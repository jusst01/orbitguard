#![cfg(test)]

use super::*;
use soroban_sdk::{contract, contractimpl, contracttype, testutils::Address as _, vec, Env, Symbol};

#[contract]
pub struct MockMultiFeed;

#[contractimpl]
impl MockMultiFeed {
    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePriceData {
        RedStonePriceData {
            price: U256::from_u128(&env, 12_000_000),
            package_timestamp: 1_797_494_200_000,
            write_timestamp: 1_797_494_201_000,
        }
    }
    pub fn read_price_history(env: Env, _feed_id: String, _count: u32) -> Vec<RedStonePriceData> {
        vec![
            &env,
            RedStonePriceData {
                price: U256::from_u128(&env, 11_000_000),
                package_timestamp: 1_797_490_600_000,
                write_timestamp: 1_797_490_601_000,
            },
            RedStonePriceData {
                price: U256::from_u128(&env, 12_000_000),
                package_timestamp: 1_797_494_200_000,
                write_timestamp: 1_797_494_201_000,
            },
        ]
    }
}

#[test]
fn sep40_lastprice_and_historical_floor() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let multi_id = env.register(MockMultiFeed, ());
    let adapter_id = env.register(RedStoneSep40AdapterContract, ());
    let client = RedStoneSep40AdapterContractClient::new(&env, &adapter_id);
    client.init(&admin, &multi_id);

    assert_eq!(client.decimals(), 8);
    assert_eq!(client.assets().len(), 3);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    assert_eq!(
        client.lastprice(&xlm),
        Some(PriceData {
            price: 12_000_000,
            timestamp: 1_797_494_200
        })
    );
    // Between the two records: floor to the older one.
    assert_eq!(
        client.price(&xlm, &1_797_492_000),
        Some(PriceData {
            price: 11_000_000,
            timestamp: 1_797_490_600
        })
    );
    // Before any record: none. Unsupported asset: none.
    assert_eq!(client.price(&xlm, &1_797_490_000), None);
    assert_eq!(
        client.lastprice(&Asset::Other(Symbol::new(&env, "DOGE"))),
        None
    );
}

#[contract]
pub struct MockMalformedNewest;
#[contractimpl]
impl MockMalformedNewest {
    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePriceData {
        RedStonePriceData { price: U256::from_u128(&env, 0), package_timestamp: 1_797_497_800_000, write_timestamp: 1_797_497_801_000 }
    }
    pub fn read_price_history(env: Env, _feed_id: String, _count: u32) -> Vec<RedStonePriceData> {
        vec![&env,
            RedStonePriceData { price: U256::from_u128(&env, 12_000_000), package_timestamp: 1_797_494_200_000, write_timestamp: 1_797_494_201_000 },
            RedStonePriceData { price: U256::from_u128(&env, 0), package_timestamp: 1_797_497_800_000, write_timestamp: 1_797_497_801_000 },
        ]
    }
}

#[test]
fn malformed_newest_record_falls_back_to_prior_valid() {
    // M1/LOW-1 regression
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let multi_id = env.register(MockMalformedNewest, ());
    let adapter_id = env.register(RedStoneSep40AdapterContract, ());
    let client = RedStoneSep40AdapterContractClient::new(&env, &adapter_id);
    client.init(&admin, &multi_id);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    let expected = Some(PriceData { price: 12_000_000, timestamp: 1_797_494_200 });
    assert_eq!(client.lastprice(&xlm), expected);
    assert_eq!(client.price(&xlm, &1_797_497_800), expected);
}

proptest::proptest! {
    #![proptest_config(proptest::test_runner::Config::with_cases(3000))]
    #[test]
    fn proptest_newest_valid_skips_malformed(prices in proptest::collection::vec(0u128..20_000_000u128, 1..10), target in 1_797_490_000u64..1_797_500_000u64) {
        let env = Env::default();
        let mut history: Vec<RedStonePriceData> = Vec::new(&env);
        for (i, p) in prices.iter().enumerate() {
            history.push_back(RedStonePriceData {
                price: U256::from_u128(&env, *p),
                package_timestamp: (1_797_490_600 + (i as u64) * 3_600) * 1_000,
                write_timestamp: 0,
            });
        }
        let r = RedStoneSep40AdapterContract::newest_valid(&env, &history, target);
        if let Some(pd) = r {
            proptest::prop_assert!(pd.price > 0);
            proptest::prop_assert!(pd.timestamp <= target);
        }
    }
}

// --- BM-2612-005 / Astra M1 regression: source history capped at 10 ---

#[contract]
pub struct MockCappedMultiFeed;

#[contracttype]
#[derive(Clone)]
enum MockKey {
    Records,
}

#[contractimpl]
impl MockCappedMultiFeed {
    pub fn push(env: Env, price: u128, timestamp_secs: u64) {
        let mut records: Vec<RedStonePriceData> = env
            .storage()
            .instance()
            .get(&MockKey::Records)
            .unwrap_or_else(|| Vec::new(&env));
        records.push_back(RedStonePriceData {
            price: U256::from_u128(&env, price),
            package_timestamp: timestamp_secs * 1_000,
            write_timestamp: timestamp_secs * 1_000 + 1_000,
        });
        env.storage().instance().set(&MockKey::Records, &records);
    }

    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePriceData {
        let records: Vec<RedStonePriceData> = env
            .storage()
            .instance()
            .get(&MockKey::Records)
            .unwrap_or_else(|| Vec::new(&env));
        records.last().unwrap()
    }

    /// Mimics the live RedStone MultiFeed: never returns more than 10
    /// records, however large `count` is (probed 2026-12-26).
    pub fn read_price_history(env: Env, _feed_id: String, count: u32) -> Vec<RedStonePriceData> {
        let records: Vec<RedStonePriceData> = env
            .storage()
            .instance()
            .get(&MockKey::Records)
            .unwrap_or_else(|| Vec::new(&env));
        let take = core::cmp::min(core::cmp::min(count, SOURCE_HISTORY_CAP), records.len());
        let mut out: Vec<RedStonePriceData> = Vec::new(&env);
        for i in (records.len() - take)..records.len() {
            out.push_back(records.get(i).unwrap());
        }
        out
    }
}

const M1_EXPIRY_TS: u64 = 1_797_600_000;
const M1_EXPIRY_PRICE: i128 = 10_000_000;

fn m1_setup(env: &Env) -> (MockCappedMultiFeedClient<'_>, RedStoneSep40AdapterContractClient<'_>) {
    env.mock_all_auths();
    let admin = Address::generate(env);
    let multi_id = env.register(MockCappedMultiFeed, ());
    let adapter_id = env.register(RedStoneSep40AdapterContract, ());
    let adapter = RedStoneSep40AdapterContractClient::new(env, &adapter_id);
    adapter.init(&admin, &multi_id);
    (MockCappedMultiFeedClient::new(env, &multi_id), adapter)
}

#[test]
fn m1_nine_updates_after_expiry_still_in_source_window() {
    // Astra boundary case 1: expiry + 9 newer records = 10, exactly the
    // source cap, so the expiry floor is still visible without checkpoints.
    let env = Env::default();
    let (mock, adapter) = m1_setup(&env);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    mock.push(&(M1_EXPIRY_PRICE as u128), &M1_EXPIRY_TS);
    for i in 1..=9u64 {
        mock.push(&(M1_EXPIRY_PRICE as u128 + i as u128), &(M1_EXPIRY_TS + i * 3_600));
    }
    assert_eq!(adapter.checkpoint_count(&xlm), 0);
    assert_eq!(
        adapter.price(&xlm, &M1_EXPIRY_TS),
        Some(PriceData { price: M1_EXPIRY_PRICE, timestamp: M1_EXPIRY_TS })
    );
}

#[test]
fn m1_ten_plus_updates_after_expiry_needs_checkpoint() {
    // Astra boundary case 2: expiry + 10 newer records evicts the expiry
    // sample from the 10-record source window. Without a checkpoint the
    // adapter floor is gone (the original M1); with a checkpoint captured
    // before eviction it survives arbitrarily many later updates.
    let env = Env::default();
    let (mock, adapter) = m1_setup(&env);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    mock.push(&(M1_EXPIRY_PRICE as u128), &M1_EXPIRY_TS);
    assert_eq!(
        adapter.checkpoint(&xlm),
        Some(PriceData { price: M1_EXPIRY_PRICE, timestamp: M1_EXPIRY_TS })
    );
    for i in 1..=25u64 {
        mock.push(&(M1_EXPIRY_PRICE as u128 + i as u128), &(M1_EXPIRY_TS + i * 3_600));
    }
    // Checkpointed adapter: expiry floor intact after 25 post-expiry updates.
    assert_eq!(
        adapter.price(&xlm, &M1_EXPIRY_TS),
        Some(PriceData { price: M1_EXPIRY_PRICE, timestamp: M1_EXPIRY_TS })
    );
    // Fresh adapter over the same source, no checkpoints: floor is gone,
    // proving the source cap (not the request count) is the binding limit.
    let admin2 = Address::generate(&env);
    let adapter2_id = env.register(RedStoneSep40AdapterContract, ());
    let adapter2 = RedStoneSep40AdapterContractClient::new(&env, &adapter2_id);
    adapter2.init(&admin2, &mock.address);
    assert_eq!(adapter2.price(&xlm, &M1_EXPIRY_TS), None);
}

#[test]
fn m1_checkpoint_cadence_preserves_early_floor() {
    // Hourly-cadence keeper: checkpoint after every distinct source record.
    // After 15 records the source window holds only the newest 10, yet the
    // floor at record 3 remains available from the checkpoint ring.
    let env = Env::default();
    let (mock, adapter) = m1_setup(&env);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    for i in 0..15u64 {
        mock.push(&(M1_EXPIRY_PRICE as u128 + i as u128), &(M1_EXPIRY_TS + i * 3_600));
        adapter.checkpoint(&xlm);
    }
    assert_eq!(adapter.checkpoint_count(&xlm), 15);
    assert_eq!(
        adapter.price(&xlm, &(M1_EXPIRY_TS + 2 * 3_600 + 60)),
        Some(PriceData { price: M1_EXPIRY_PRICE + 2, timestamp: M1_EXPIRY_TS + 2 * 3_600 })
    );
    assert_eq!(
        adapter.latest_checkpoint(&xlm),
        Some(PriceData { price: M1_EXPIRY_PRICE + 14, timestamp: M1_EXPIRY_TS + 14 * 3_600 })
    );
}

#[test]
fn m1_checkpoint_idempotent_first_seen_wins() {
    let env = Env::default();
    let (mock, adapter) = m1_setup(&env);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    mock.push(&(M1_EXPIRY_PRICE as u128), &M1_EXPIRY_TS);
    adapter.checkpoint(&xlm);
    adapter.checkpoint(&xlm);
    assert_eq!(adapter.checkpoint_count(&xlm), 1);
    // Same timestamp, different price: captured floor cannot be rewritten.
    mock.push(&99_000_000u128, &M1_EXPIRY_TS);
    assert_eq!(
        adapter.checkpoint(&xlm),
        Some(PriceData { price: M1_EXPIRY_PRICE, timestamp: M1_EXPIRY_TS })
    );
    assert_eq!(adapter.checkpoint_count(&xlm), 1);
    // Unsupported asset: no checkpoint, no count.
    let doge = Asset::Other(Symbol::new(&env, "DOGE"));
    assert_eq!(adapter.checkpoint(&doge), None);
    assert_eq!(adapter.checkpoint_count(&doge), 0);
}

proptest::proptest! {
    #![proptest_config(proptest::test_runner::Config::with_cases(2000))]
    #[test]
    fn proptest_append_checkpoint_ring_invariants(
        stamps in proptest::collection::vec(0u64..1_000_000u64, 0..64),
        cap in 1u32..32u32,
    ) {
        let env = Env::default();
        let mut ring: Vec<PriceData> = Vec::new(&env);
        for ts in stamps.iter() {
            RedStoneSep40AdapterContract::append_checkpoint(
                &mut ring,
                PriceData { price: 1, timestamp: *ts },
                cap,
            );
            proptest::prop_assert!(ring.len() <= cap);
            for i in 1..ring.len() {
                proptest::prop_assert!(
                    ring.get(i - 1).unwrap().timestamp < ring.get(i).unwrap().timestamp
                );
            }
        }
    }
}

#[test]
fn m1_checkpoint_merges_full_window_abc_scenario() {
    // Astra BM-2612-005 round-1 criterion: keeper checkpoints A; source then
    // publishes B before expiry and C after expiry before the next keeper
    // call. The next checkpoint must capture B from the history window even
    // though the head is already C, and price(expiry) must stay B after the
    // source window slides past B.
    let env = Env::default();
    let (mock, adapter) = m1_setup(&env);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    let expiry = M1_EXPIRY_TS + 7_200;
    mock.push(&10_000_000u128, &M1_EXPIRY_TS); // A
    adapter.checkpoint(&xlm);
    mock.push(&11_000_000u128, &(expiry - 1_800)); // B, pre-expiry
    mock.push(&12_000_000u128, &(expiry + 1_800)); // C, post-expiry head
    adapter.checkpoint(&xlm);
    assert_eq!(adapter.checkpoint_count(&xlm), 3);
    // Slide the 10-record source window far past B.
    for i in 1..=25u64 {
        mock.push(&(12_000_000u128 + i as u128), &(expiry + 1_800 + i * 3_600));
    }
    assert_eq!(
        adapter.price(&xlm, &expiry),
        Some(PriceData { price: 11_000_000, timestamp: expiry - 1_800 })
    );
}

proptest::proptest! {
    #![proptest_config(proptest::test_runner::Config::with_cases(2000))]
    #[test]
    fn proptest_merge_checkpoints_invariants(
        stamps in proptest::collection::vec(0u64..1_000_000u64, 0..64),
        cap in 1u32..32u32,
    ) {
        let env = Env::default();
        let mut ring: Vec<PriceData> = Vec::new(&env);
        // Merge in two arbitrary batches; invariants must hold after each.
        let mid = stamps.len() / 2;
        for batch in [&stamps[..mid], &stamps[mid..]] {
            let mut candidates: Vec<PriceData> = Vec::new(&env);
            for ts in batch.iter() {
                candidates.push_back(PriceData { price: 1, timestamp: *ts });
            }
            let before: Vec<PriceData> = ring.clone();
            RedStoneSep40AdapterContract::merge_checkpoints(&mut ring, &candidates, cap);
            proptest::prop_assert!(ring.len() <= cap);
            for i in 1..ring.len() {
                proptest::prop_assert!(
                    ring.get(i - 1).unwrap().timestamp < ring.get(i).unwrap().timestamp
                );
            }
            // First-seen wins: any pre-existing second still present keeps
            // its original price (all prices are 1 here, so check presence
            // is never duplicated instead).
            for i in 0..before.len() {
                let ts = before.get(i).unwrap().timestamp;
                let mut seen = 0;
                for j in 0..ring.len() {
                    if ring.get(j).unwrap().timestamp == ts { seen += 1; }
                }
                proptest::prop_assert!(seen <= 1);
            }
        }
    }
}

#[test]
fn m1_full_ring_merge_and_floor_cost_measured() {
    // Astra round-2 evidence gap: execution cost at full 512 ring.
    // Soroban default per-tx CPU budget is 100M instructions; assert the
    // merge + floor scan stay far below it and print measured values.
    let env = Env::default();
    let mut ring: Vec<PriceData> = Vec::new(&env);
    for i in 0..512u64 {
        ring.push_back(PriceData { price: 10_000_000 + i as i128, timestamp: M1_EXPIRY_TS + i * 1_800 });
    }
    let mut candidates: Vec<PriceData> = Vec::new(&env);
    for i in 0..65u64 {
        candidates.push_back(PriceData {
            price: 11_000_000 + i as i128,
            timestamp: M1_EXPIRY_TS + (512 + i) * 1_800,
        });
    }
    env.budget().reset_unlimited();
    let cpu0 = env.budget().cpu_instruction_cost();
    let mem0 = env.budget().memory_bytes_cost();
    let changed = RedStoneSep40AdapterContract::merge_checkpoints(&mut ring, &candidates, 512);
    let cpu_merge = env.budget().cpu_instruction_cost() - cpu0;
    let mem_merge = env.budget().memory_bytes_cost() - mem0;
    assert!(changed);
    assert_eq!(ring.len(), 512);
    let cpu1 = env.budget().cpu_instruction_cost();
    let mut best: Option<PriceData> = None;
    for i in 0..ring.len() {
        RedStoneSep40AdapterContract::consider(&mut best, ring.get(i).unwrap(), M1_EXPIRY_TS + 300 * 1_800);
    }
    let cpu_floor = env.budget().cpu_instruction_cost() - cpu1;
    assert!(best.is_some());
    extern crate std;
    std::println!(
        "M1_COST merge_full_ring cpu={} mem={} floor_scan_512 cpu={}",
        cpu_merge, mem_merge, cpu_floor
    );
    assert!(cpu_merge < 50_000_000, "merge cpu {} too high", cpu_merge);
    assert!(cpu_floor < 50_000_000, "floor cpu {} too high", cpu_floor);
}
