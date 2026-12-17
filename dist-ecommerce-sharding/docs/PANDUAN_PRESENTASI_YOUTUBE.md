# Panduan Rekaman Video Presentasi YouTube (Durasi ± 8–10 Menit)

Pastikan audio jelas, layar beresolusi minimal 1080p, dan status visibilitas YouTube diatur ke **Unlisted** atau **Public** agar dosen/asisten dapat membuka tautan.

### Struktur Demo & Alur Bicara
1. **Pembukaan & Topologi (0:00–1:30)**
   - Sebutkan nama, NIM, domain aplikasi (**Dist-ECommerce**).
   - Jalankan `docker compose ps` dan buka Dashboard `http://localhost:3000` untuk menunjukkan 3 shard PostgreSQL aktif (`shard-1`, `shard-2`, `shard-3`).
   - Jelaskan strategi fragmentasi: `customers`, `orders`, `order_items` di-shard (`customer_id % ACTIVE_SHARDS`), sedangkan `products` direplikasi penuh.
2. **Demo Single-Shard vs Scatter-Gather & Agregasi (1:30–3:30)**
   - Di tab **Pelanggan**, klik cari ID `7` (`shard-2`) → tunjukkan `X-Queried-Shards: shard-2` (`single-shard`).
   - Klik **Muat Scatter-Gather** → tunjukkan data datang dari 3 shard paralel.
   - Di tab **Katalog Produk**, klik muat 3× berturut-turut → tunjukkan `servedByShard` berputar (`shard-1` → `shard-2` → `shard-3`).
   - Di tab **Agregasi Lintas Shard**, tampilkan omzet global, rata-rata global, dan distribusi per kota.
3. **Demo Transaksi Lintas Shard (Saga) & Kompensasi (3:30–5:30)**
   - Di tab **Transaksi Saga**, buat order normal (`customerId=7`, `productId=1`, `quantity=1`) → tunjukkan `COMPLETED` lintas shard (`shard-1 → shard-2`).
   - Centang `forceFail: true` lalu kirim lagi → tunjukkan status `COMPENSATED` dan stok kembali utuh!
4. **Demo Uji Kegagalan Node & CAP/PACELC (5:30–7:30)**
   - Jalankan `docker compose stop shard-2` (atau skrip `scripts/test-failure.ps1` / `.sh`).
   - Tunjukkan:
     - `GET /customers/7` gagal `503` (CP).
     - `GET /customers/6` tetap `200`.
     - `GET /customers?mode=strict` gagal `503` vs `mode=best-effort` tetap `200` parsial (AP).
     - `GET /products` tetap `200` melalui *failover* (AP/EL).
     - `POST /orders` untuk customer `7` gagal dan melakukan kompensasi stok di `shard-1`.
   - Nyalakan kembali `docker compose start shard-2` dan tekan **Rekonsiliasi Produk**.
5. **Hasil Benchmark Autocannon 1, 2, dan 3 Shard & Penutup (7:30–9:30)**
   - Tampilkan tabel perbandingan `summary.md` (RPS, Latensi Avg, Latensi p99) beserta grafik.
   - Jelaskan alasan perbedaan angka pada `/customers/7`, `/customers`, dan `/products`.
   - Tutup dengan tautan repositori dan ringkasan kesimpulan.
