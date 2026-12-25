#![cfg(test)]

use super::*;
use soroban_sdk::{contract, contractimpl, testutils::Address as _, vec, Env, Symbol};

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
