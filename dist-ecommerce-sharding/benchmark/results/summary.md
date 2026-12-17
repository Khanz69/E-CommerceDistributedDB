# Ringkasan Benchmark Autocannon (`-c 20 -d 15`)

| Konfigurasi | Endpoint | Requests/sec (Avg) | Latensi Avg (ms) | Latensi p99 (ms) | Total Req | Error/Non-2xx |
|---|---|---:|---:|---:|---:|---:|
| 1 Shard | `GET /customers/7 (Single-Shard)` | 1014.80 | 19.20 | 36.00 | 15222 | 0 |
| 1 Shard | `GET /customers (Scatter-Gather)` | 573.21 | 34.43 | 52.00 | 8598 | 0 |
| 1 Shard | `GET /products (Replicated)` | 698.60 | 28.12 | 82.00 | 10479 | 0 |
| 2 Shard | `GET /customers/7 (Single-Shard)` | 1020.40 | 19.08 | 33.00 | 15306 | 0 |
| 2 Shard | `GET /customers (Scatter-Gather)` | 450.14 | 43.93 | 78.00 | 6752 | 0 |
| 2 Shard | `GET /products (Replicated)` | 759.20 | 25.85 | 40.00 | 11388 | 0 |
| 3 Shard | `GET /customers/7 (Single-Shard)` | 985.94 | 19.78 | 34.00 | 14789 | 0 |
| 3 Shard | `GET /customers (Scatter-Gather)` | 391.00 | 50.70 | 90.00 | 5865 | 0 |
| 3 Shard | `GET /products (Replicated)` | 737.27 | 26.63 | 45.00 | 11059 | 0 |
