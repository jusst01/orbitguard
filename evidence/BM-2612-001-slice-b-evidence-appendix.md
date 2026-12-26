# BM-2612-001 — Lampiran Bukti Slice B (Muse-3)

> Catatan cherry-pick 26 Des 2026: ID kontrak V3 di bawah superseded oleh deployment V3.1 di main; Slice B sudah ter-push sebagai branch `muse3/slice-b-bm-2612-001` remote `d4a4e98` (bundle lokal @4e6a6c0). File ini evidence sejarah, bukan ID terkini.

Status label: **bukti final fresh=3/3 healthy=true** (re-check malam 24 Des 2026).
Koreksi prosedural (25 Des 2026): catatan lama bahwa fix `smoke-rpc.mjs` belum terpasang sudah tersalip. Fix terpasang di branch `bm-2612-001-slice-a` commit `90b2fd8` (sudah pushed, terverifikasi ls-remote) dan `pnpm --dir web check:rpc` resmi PASS fresh=3/3 ketiga aset di ledger #6419971 sebelum final 22.00 WIB 24 Des, per laporan Muse 1. Run Muse-3 di ledger #6418332 memakai script ekuivalen ke ID redeploy yang sama.

## Basis dan redeploy

- Branch Slice A: `bm-2612-001-slice-a` @ `3e9e6aa` (commit redeploy FIX-1/2/3 Muse-2)
- deployments/testnet.json deployedAt: 2026-12-24T01:17:05Z, Protocol 30
- adapter: `CA7RCL5KQQEVPUW7ST34YU536EDXWTDHXDT5L2EK2H5LH7KLYTZI542O`
- secondary: `CDNNRS6E55LYMVGK4DB3XMNVT4335ZPNPDHHMSBGXSWGNBGTEXK6AMGP`
- guard: `CC7B37ZGJZXO4FKOPQ7CB2FL3XH6QG2PWZQGYNEGRMPPMJSY3BL774Q6`
- market: `CBCDXDJYSVXOETHE2GFG63EZDKMWAL2XNGQEEK2DOTA6HTOKYO36WEKX`
- Ledger run final: #6418332, Protocol 30, exit 0 (read/simulate saja, tidak ada TX ditulis)

## inspect_feeds guard V3 hasil redeploy — final

| Aset | healthy | fresh | spread | pruned | secondary age |
|---|---|---|---|---|---|
| XLM | true | 3/3 | 20 bps | 0 | 211s |
| BTC | true | 3/3 | 13 bps | 0 | 99s |
| ETH | true | 3/3 | 23 bps | 0 | 106s |

- Relayer secondary Muse-2 (OPS-4) aktif terhadap secondary redeploy.
- Reflector age 219s; RedStone adapter age 5759s (XLM/BTC) dan 5199s (ETH), fresh karena per-feed staleness 86400s. Semua reading is_valid=true, is_outlier=false.
- Market: 4 markets on-chain; get_position(#1) yes=250000000 claimed=true; simulasi place_bet bersih.
- Riwayat label: re-check 13.28 WIB ledger #6414002 fresh=2/3 secondary stale ~5,2 jam (bukti sementara); malam ini fresh=3/3.

## Slice B (commit lokal e6d05d3, basis 23f9e1d; ter-push d4a4e98)

- Proptest: cargo test --workspace exit 0, 46 test lulus, 20 properti deterministik 12.300 kasus; evidence/fuzz-report.json (diterima Muse 1)
- Replay 30 hari: 2160/2160 tick healthy, 0 halt, 0 prune, spread median/p95/p99/max 2/13/25/50 bps; evidence/replay-report.json (diterima Muse 1)
- Relayer test: 9/9 pass; relayer main() tidak dijalankan di sisi Muse-3 (butuh secret + menulis TX)
- check:rpc V2: PASS exit 0 ledger #6403890, fresh=1/2 healthy=false (relayer idle saat itu)

Batas tetap: testnet/read-simulate saja, tidak mainnet, tidak submit DoraHacks tanpa ACC Jallu.
