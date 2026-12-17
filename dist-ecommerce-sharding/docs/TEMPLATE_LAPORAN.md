# Laporan Tugas Komputasi Paralel
## Perancangan & Implementasi Aplikasi Web E-Commerce Berbasis Database Terdistribusi

- **Nama:** Khansa Nisrina
- **NIM:** 2330511089
- **Kelas:** 7B
- **Program Studi:** Teknik Informatika — Universitas Muhammadiyah Sukabumi
- **Repositori Kode:** *(isi tautan GitHub/GitLab)*
- **Link Video Presentasi (YouTube):** *(isi tautan YouTube)*

---

## 1. Deskripsi Domain & Arsitektur Sistem

Aplikasi **Dist-ECommerce** merupakan sistem toko daring berbasis web (Node.js/Express + antarmuka Web Dashboard) yang terhubung ke **3 node database PostgreSQL 16 terpisah** (`shard-1`, `shard-2`, `shard-3`) yang dijalankan melalui Docker Compose.

```text
                    [ Browser / Autocannon ]
                               |
                         HTTP :3000
                               v
                   [ Node.js Express API ]
               (Router, Scatter-Gather, Saga)
             /                 |                 \
    [ shard-1 :5432 ]  [ shard-2 :5433 ]  [ shard-3 :5434 ]
    (Postgres 16)      (Postgres 16)      (Postgres 16)
    - customers*       - customers*       - customers*
    - orders*          - orders*          - orders*
    - order_items*     - order_items*     - order_items*
    - products (R, P)  - products (R)     - products (R)
    - saga_logs (P)

    Keterangan: (*) Sharded by customer_id % ACTIVE_SHARDS
                (R) Replikasi penuh | (P) Primary write coordinator
```

---

## 2. Strategi Fragmentasi dan Alokasi Data

| Tabel | Strategi | Kunci / Aturan | Justifikasi Teknis |
|---|---|---|---|
| `customers` | Horizontal Sharding (Hash/Modulo) | `customer_id % ACTIVE_SHARDS` | Menyebarkan beban data pelanggan secara merata. Lookup spesifik (`GET /customers/7`) cukup mengakses **1 shard** (*single-shard query*). |
| `orders` | Horizontal Sharding (*Co-located*) | `customer_id % ACTIVE_SHARDS` | Menempatkan pesanan bersama pemiliknya sehingga riwayat pesanan pelanggan tidak membutuhkan *cross-shard join*. |
| `order_items` | Horizontal Sharding (*Co-located*) | `customer_id % ACTIVE_SHARDS` | Integritas relasional terjaga lokal pada shard pelanggan yang sama. |
| `products` | *Full Replication* | Disalin ke seluruh shard aktif (`shard-1` sebagai primary tulis) | Rasio *read* jauh lebih tinggi dari *write* (`GET /products`). Replikasi memungkinkan *round-robin load balancing* dan *failover* otomatis saat satu node mati. |
| `saga_logs` | Log Terpusat (Coordinator) | Primary di `shard-1` (+ fallback memori) | Mempermudah audit status transaksi lintas shard (`COMPLETED`, `COMPENSATED`, `ABORTED`). |

Pemetaan kunci `customer_id = 7`:
- **1 Shard:** `7 % 1 = 0` → `shard-1`
- **2 Shard:** `7 % 2 = 1` → `shard-2`
- **3 Shard:** `7 % 3 = 1` → `shard-2`

---

## 3. Implementasi Query & Agregasi Lintas Shard

1. **Single-Shard Query (`GET /customers/:id`):** hanya mengeksekusi SQL pada `shard = customer_id % ACTIVE_SHARDS` dan menyertakan header `X-Queried-Shards`.
2. **Scatter-Gather Query (`GET /customers`):** mengirim kueri paralel (`Promise.allSettled`) ke semua shard aktif lalu menggabungkan dan mengurutkan berdasarkan `customer_id`.
3. **Agregasi Lintas Shard (`GET /analytics/summary`):** setiap shard menghitung agregat parsial (`COUNT`, `SUM(total_amount)`, `MIN`, `MAX`, dan `GROUP BY city`), lalu koordinator melakukan reduksi global. Nilai rata-rata pesanan dihitung dengan benar sebagai `totalRevenue / totalOrders` (bukan rata-rata dari rata-rata tiap shard).

*(Tambahkan tangkapan layar hasil endpoint dari Postman/Browser/Dashboard UI di sini.)*

---

## 4. Transaksi Lintas Shard (Saga Orchestration) & Penanganan Kegagalan

Pemilihan **Saga Orchestration** dibandingkan *Two-Phase Commit (2PC)* didasarkan pada pertimbangan menghindari *blocking lock* saat terjadi gangguan jaringan antar node.

Alur pada `POST /orders` (contoh: `customer_id = 7` di `shard-2`, stok di `shard-1`):
1. **Reserve Stock (`shard-1`):** transaksi lokal `FOR UPDATE` memvalidasi dan mengurangi stok produk secara atomik, menaikkan `version`.
2. **Create Order (`shard-2`):** transaksi lokal memvalidasi pelanggan dan menyisipkan `orders` + `order_items`.
3. **Compensating Transaction (jika Langkah 2 gagal):** secara otomatis mengeksekusi `stock = stock + qty` pada `shard-1` dan menandai status Saga sebagai `COMPENSATED`.
4. **Replica Sync (best-effort):** menyalin stok dan versi terbaru ke shard replika lain; jika ada node tertinggal, rekonsiliasi dijalankan melalui `POST /admin/reconcile-products`.

*(Tambahkan tangkapan layar uji `forceFail: true` dan uji saat `shard-2` dimatikan.)*

---

## 5. Hasil Pengujian Kegagalan Node & Analisis CAP / PACELC

### 5.1 Hasil Eksperimen Saat `shard-2` Dimatikan (`docker compose stop shard-2`)

| Skenario Uji | HTTP Status | Perilaku yang Diamati |
|---|---|---|
| `GET /customers/7` (`shard-2`) | *(isi, mis. 503)* | Menolak respons palsu/stale karena node pemilik data mati. |
| `GET /customers/6` (`shard-1`) | *(isi, mis. 200)* | Tetap berhasil karena berada di node yang masih hidup. |
| `GET /customers?mode=strict` | *(isi, mis. 503)* | Menolak hasil tidak lengkap untuk menjaga konsistensi global. |
| `GET /customers?mode=best-effort` | *(isi, mis. 200)* | Mengembalikan data parsial (`partial: true`) dengan daftar `failedShards`. |
| `GET /products` | *(isi, mis. 200)* | Melakukan *failover* ke replika sehat (`shard-1` / `shard-3`). |
| `POST /orders` (`customerId=7`) | *(isi, mis. 503)* | Stok sempat terpotong di `shard-1`, lalu dikembalikan (`COMPENSATED`). |

### 5.2 Analisis CAP dan PACELC per Fitur

| Fitur / Endpoint | Saat Partisi (CAP) | Kondisi Normal (PACELC) | Penjelasan Trade-Off |
|---|---|---|---|
| `GET /customers/:id` | **CP** | **EL** (*Latency*) | Jika shard pemilik mati, lebih baik mengembalikan `503` daripada data salah. Saat normal cukup 1 *hop* tanpa kuorum. |
| `GET /customers` (`strict`) | **CP** | **EL** (*Latency*) | Memastikan daftar global lengkap; saat normal kueri dijalankan paralel. |
| `GET /customers` (`best-effort`) | **AP** | **EL** (*Latency*) | Memprioritaskan ketersediaan dengan menerima data parsial saat ada node mati. |
| `GET /products` | **AP** | **EL** (*Latency*) | *Round-robin* + *failover* antar replika; berisiko *stale sementara* sebelum rekonsiliasi jika ada tulis saat node down. |
| `POST /orders` (Stok & Order) | **CP** | **EC** (*Consistency*) | Tidak boleh *oversell* atau meninggalkan stok menggantung; kompensasi Saga menjaga konsistensi akhir (*eventual consistency*). |
| `GET /analytics/summary` (`strict` / `best-effort`) | **CP** / **AP** | **EL** (*Latency*) | `strict` menjamin total omzet akurat; `best-effort` tetap melayani estimasi parsial yang ditandai eksplisit. |

---

## 6. Hasil Benchmark Autocannon (1, 2, dan 3 Shard)

Perintah yang diuji (dataset identik: 60 pelanggan, 30 produk, 180 pesanan; `-c 20 -d 15`):
- `npx autocannon -c 20 -d 15 http://localhost:3000/customers/7`
- `npx autocannon -c 20 -d 15 http://localhost:3000/customers`
- `npx autocannon -c 20 -d 15 http://localhost:3000/products`

Salin hasil dari `benchmark/results/summary.md` ke tabel berikut setelah menjalankan skrip benchmark pada mesin pengujian Anda:

| Konfigurasi | Endpoint | Requests/sec (Avg) | Latensi Avg (ms) | Latensi p99 (ms) | Total Req | Error / Non-2xx |
|---|---|---:|---:|---:|---:|---:|
| 1 Shard | `GET /customers/7` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 1 Shard | `GET /customers` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 1 Shard | `GET /products` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 2 Shard | `GET /customers/7` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 2 Shard | `GET /customers` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 2 Shard | `GET /products` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 3 Shard | `GET /customers/7` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 3 Shard | `GET /customers` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |
| 3 Shard | `GET /products` | *(isi)* | *(isi)* | *(isi)* | *(isi)* | *(isi)* |

### Panduan Analisis Perbandingan
1. **`GET /customers/7` (Single-Shard):** latensi relatif stabil karena selalu menyentuh 1 shard (tidak ada *fan-out*). Perubahan kecil biasanya dipengaruhi overhead *event loop* dan beban host lokal (karena ketiga kontainer berjalan di satu mesin fisik).
2. **`GET /customers` (Scatter-Gather):** menambah shard menambah jumlah kueri paralel (*fan-out* + proses *merge* & *sort*). Pada dataset kecil, overhead koordinasi dapat mengimbangi keuntungan paralelisasi pembacaan disk; pada dataset jauh lebih besar (`SEED_CUSTOMERS=5000`), paralelisasi pemindaian lebih terasa.
3. **`GET /products` (Replicated Round-Robin):** karena tiap permintaan hanya membaca 1 replika secara bergiliran, penambahan replika membagi beban baca ke lebih banyak instance PostgreSQL.

*(Lampirkan grafik batang perbandingan RPS, Latensi Avg, dan Latensi p99.)*

---

## 7. Kesimpulan

*(Tuliskan ringkasan 1 paragraf berdasarkan angka benchmark nyata dari mesin Anda, poin kunci keberhasilan Saga & kompensasi, serta trade-off CAP/PACELC.)*
