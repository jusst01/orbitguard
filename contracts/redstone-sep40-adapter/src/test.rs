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
