# Dist-ECommerce — Aplikasi Web Database Terdistribusi

Tugas Mata Kuliah **Komputasi Paralel** — aplikasi web E-Commerce berbasis **3 shard PostgreSQL 16** yang dijalankan dengan **Docker Compose**, lengkap dengan **backend Node.js/Express**, **dashboard Web UI**, **replikasi katalog**, **scatter-gather & agregasi lintas shard**, **transaksi Saga dengan kompensasi**, **skenario uji kegagalan node**, serta **skrip benchmark `autocannon`** untuk perbandingan 1, 2, dan 3 shard.

## Struktur Proyek

```text
dist-ecommerce-sharding/
├── .env / .env.example          # Konfigurasi utama (ACTIVE_SHARDS, port, pool, timeout, seed)
├── docker-compose.yml           # 3 PostgreSQL shard + 1 Backend API/UI
├── db/
│   └── init.sql                 # Skema tabel & index (dipasang ke semua shard)
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── src/
│   │   ├── config.js            # Pembacaan env vars
│   │   ├── db.js                # Pool koneksi PostgreSQL per shard + transaksi
│   │   ├── shardRouter.js       # Modulo routing & Round-Robin replika
│   │   ├── seedData.js          # Generator dataset deterministik (PRNG)
│   │   ├── seed.js              # Seeder lintas shard
│   │   ├── services/            # Logika customers, products, analytics, saga
│   │   └── server.js            # Express REST API + penyaji Web UI
│   └── public/                  # Dashboard Web UI (tanpa build step)
├── benchmark/
│   ├── run-bench.ps1            # Benchmark otomatis (Windows PowerShell)
│   ├── run-bench.sh             # Benchmark otomatis (WSL / Linux / macOS)
│   └── summarize.js             # Agregasi hasil JSON -> CSV & Markdown
├── scripts/
│   ├── test-failure.ps1         # Simulasi kegagalan shard-2 (PowerShell)
│   └── test-failure.sh          # Simulasi kegagalan shard-2 (Bash)
└── docs/
    ├── TEMPLATE_LAPORAN.md      # Kerangka laporan PDF sesuai rubrik
    └── PANDUAN_PRESENTASI_YOUTUBE.md
```

## Prasyarat

- **Docker Desktop** (atau Docker Engine + Docker Compose v2)
- **Node.js 18+** (diperlukan di host untuk menjalankan `npx autocannon` dan `summarize.js`)

## Cara Menjalankan (Quick Start)

1. Ekstrak folder proyek dan buka terminal di dalam folder `dist-ecommerce-sharding`.
2. Pastikan file `.env` sudah ada (sudah disertakan siap pakai; salin ulang dari `.env.example` jika perlu).
3. Jalankan seluruh layanan dengan Docker Compose:

```bash
docker compose up -d --build
```

4. Cek status kontainer:

```bash
docker compose ps
```

5. Buka **Web Dashboard** di browser: `http://localhost:3000`
   Saat pertama kali dijalankan dengan `AUTO_SEED=true`, sistem otomatis mengisi **60 pelanggan** (termasuk `customer_id = 7` bernama *Budi Santoso*), **30 produk** (ter-replikasi ke semua shard), dan **180 pesanan** secara deterministik.

## Ringkasan Konfigurasi (`.env`)

| Variabel | Default | Fungsi |
|---|---|---|
| `ACTIVE_SHARDS` | `3` | Jumlah shard aktif (`1`, `2`, atau `3`) |
| `INVENTORY_SHARD_INDEX` | `0` | Indeks shard otoritatif stok (`0` = `shard-1`) |
| `PORT` | `3000` | Port HTTP backend & UI |
| `SHARD_1_HOST_PORT`..`3` | `5432`..`5434` | Port PostgreSQL yang diekspos ke host |
| `DB_POOL_MAX` | `20` | Ukuran maksimal pool koneksi per shard |
| `DB_CONNECT_TIMEOUT_MS` | `2000` | Timeout koneksi saat shard mati |
| `DB_QUERY_TIMEOUT_MS` | `3000` | Timeout eksekusi kueri |
| `SCATTER_GATHER_MODE` | `best-effort` | Default mode (`strict` = CP, `best-effort` = AP) |
| `SEED_CUSTOMERS` | `60` | Jumlah pelanggan awal saat seed |
| `SEED_ORDERS` | `180` | Jumlah pesanan awal saat seed |
| `ENABLE_REQUEST_LOG` | `false` | Set `true` saat debugging; `false` saat benchmark |

> Jika mengubah `.env`, terapkan ulang pada backend dengan: `docker compose up -d --no-deps backend`

## Daftar Endpoint Utama

- `GET /health` — status kesehatan shard aktif
- `GET /cluster/topology` — status semua node + aturan fragmentasi
- `GET /customers/7` — **single-shard query** (tambah `?includeOrders=true` untuk menyertakan riwayat order)
- `GET /customers` — **scatter-gather** (dukung `?mode=strict` atau `?mode=best-effort`)
- `POST /customers` — tambah pelanggan baru ke shard hasil hash
- `GET /products` — pembacaan **replikasi penuh** (*round-robin* + *failover*)
- `PUT /products/:id/stock` — ubah stok di primary lalu sinkronisasi ke replika
- `GET /orders` — daftar pesanan (`?customerId=7` untuk single-shard)
- `POST /orders` — transaksi **Saga lintas shard** (`{ customerId, productId, quantity, forceFail? }`)
- `GET /sagas` — riwayat audit eksekusi & kompensasi Saga
- `GET /analytics/summary` — **agregasi lintas shard** (dukung `?mode=strict` atau `?mode=best-effort`)
- `POST /admin/reseed` — reset & seed ulang dataset identik untuk `ACTIVE_SHARDS` saat ini
- `POST /admin/reconcile-products` — sinkronkan stok dari `shard-1` ke replika lain setelah node pulih

## Pengujian Kegagalan Node & CAP/PACELC

**Windows PowerShell:**
```powershell
powershell -ExecutionPolicy Bypass -File scripts/test-failure.ps1
```

**WSL / Linux / macOS:**
```bash
chmod +x scripts/test-failure.sh
./scripts/test-failure.sh
```

Atau jalankan manual:
```bash
docker compose stop shard-2
curl -i http://localhost:3000/customers/7
curl -i "http://localhost:3000/customers?mode=strict"
curl -i "http://localhost:3000/customers?mode=best-effort"
curl -i http://localhost:3000/products
docker compose start shard-2
curl -X POST http://localhost:3000/admin/reconcile-products
```

## Benchmark Autocannon (1, 2, dan 3 Shard)

### Cara Otomatis (Direkomendasikan)

Skrip akan mengubah `ACTIVE_SHARDS` ke `1`, `2`, dan `3`, melakukan *reseed* dataset yang sama persis, *warm-up*, menjalankan ketiga perintah `autocannon`, lalu menghasilkan tabel perbandingan di `benchmark/results/summary.md` dan `benchmark/results/summary.csv`.

**Windows PowerShell:**
```powershell
powershell -ExecutionPolicy Bypass -File benchmark/run-bench.ps1
```

**WSL / Linux / macOS:**
```bash
chmod +x benchmark/run-bench.sh
./benchmark/run-bench.sh
```

### Cara Manual (per konfigurasi shard)

```bash
npx autocannon -c 20 -d 15 http://localhost:3000/customers/7
npx autocannon -c 20 -d 15 http://localhost:3000/customers
npx autocannon -c 20 -d 15 http://localhost:3000/products
```

## Pemecahan Masalah Singkat

- **Port `5432` bentrok dengan PostgreSQL lokal:** ubah `SHARD_1_HOST_PORT=15432` (dan `15433`, `15434`) di `.env`, lalu jalankan ulang `docker compose up -d`.
- **Port `3000` sudah dipakai aplikasi lain:** ubah `PORT=3001` di `.env` (perhatikan URL benchmark harus disesuaikan jika port berubah).
- **Ingin menghapus seluruh volume data & mulai bersih:** `docker compose down -v && docker compose up -d --build`.
