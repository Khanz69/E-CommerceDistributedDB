const FIRST_NAMES = [
  'Adi', 'Budi', 'Citra', 'Dewi', 'Eko', 'Fajar', 'Gita', 'Hendra', 'Indah', 'Joko',
  'Kartika', 'Lukman', 'Maya', 'Nanda', 'Oki', 'Putri', 'Raka', 'Sari', 'Taufik', 'Wulan',
  'Yusuf', 'Zahra', 'Alya', 'Bagas', 'Dina', 'Farhan', 'Hana', 'Ilham', 'Laras', 'Rizky',
];

const LAST_NAMES = [
  'Santoso', 'Wijaya', 'Pratama', 'Kusuma', 'Saputra', 'Lestari', 'Hidayat', 'Nugroho',
  'Ramadhan', 'Permata', 'Setiawan', 'Rahmawati', 'Kurniawan', 'Utami', 'Maulana', 'Fauzi',
];

const CITIES = [
  'Jakarta', 'Bandung', 'Sukabumi', 'Surabaya', 'Yogyakarta',
  'Semarang', 'Medan', 'Makassar', 'Bogor', 'Malang',
];

const SEGMENTS = ['Regular', 'Silver', 'Gold', 'Platinum'];

const PRODUCTS_CATALOG = [
  { product_id: 1, sku: 'ELK-001', name: 'Mechanical Keyboard TKL', category: 'Elektronik', price: 650000, stock: 120 },
  { product_id: 2, sku: 'ELK-002', name: 'Wireless Gaming Mouse', category: 'Elektronik', price: 420000, stock: 150 },
  { product_id: 3, sku: 'ELK-003', name: 'Monitor IPS 24 Inch 144Hz', category: 'Elektronik', price: 1850000, stock: 60 },
  { product_id: 4, sku: 'ELK-004', name: 'USB-C Hub 7-in-1', category: 'Elektronik', price: 275000, stock: 180 },
  { product_id: 5, sku: 'ELK-005', name: 'Webcam Full HD 1080p', category: 'Elektronik', price: 390000, stock: 95 },
  { product_id: 6, sku: 'ELK-006', name: 'NVMe SSD 1TB Gen4', category: 'Elektronik', price: 1150000, stock: 80 },
  { product_id: 7, sku: 'AUD-001', name: 'TWS Noise Cancelling Earbuds', category: 'Audio', price: 349000, stock: 200 },
  { product_id: 8, sku: 'AUD-002', name: 'Studio Monitor Headphones', category: 'Audio', price: 980000, stock: 70 },
  { product_id: 9, sku: 'AUD-003', name: 'USB Condenser Microphone', category: 'Audio', price: 540000, stock: 85 },
  { product_id: 10, sku: 'AUD-004', name: 'Portable Bluetooth Speaker', category: 'Audio', price: 460000, stock: 110 },
  { product_id: 11, sku: 'AKS-001', name: 'Laptop Stand Aluminium', category: 'Aksesoris', price: 215000, stock: 160 },
  { product_id: 12, sku: 'AKS-002', name: 'Desk Mat XL Waterproof', category: 'Aksesoris', price: 125000, stock: 240 },
  { product_id: 13, sku: 'AKS-003', name: 'Charger GaN 65W Dual Port', category: 'Aksesoris', price: 320000, stock: 140 },
  { product_id: 14, sku: 'AKS-004', name: 'Kabel USB-C Braided 2m', category: 'Aksesoris', price: 85000, stock: 300 },
  { product_id: 15, sku: 'AKS-005', name: 'Tas Ransel Laptop 15.6 Inch', category: 'Aksesoris', price: 375000, stock: 100 },
  { product_id: 16, sku: 'GMG-001', name: 'Gamepad Wireless Dual Vibration', category: 'Gaming', price: 495000, stock: 105 },
  { product_id: 17, sku: 'GMG-002', name: 'Kursi Ergonomis Mesh', category: 'Gaming', price: 1650000, stock: 45 },
  { product_id: 18, sku: 'GMG-003', name: 'Headset Gaming Surround 7.1', category: 'Gaming', price: 590000, stock: 90 },
  { product_id: 19, sku: 'PKN-001', name: 'Jaket Windbreaker Outdoor', category: 'Pakaian', price: 295000, stock: 130 },
  { product_id: 20, sku: 'PKN-002', name: 'Kaos Katun Combed 30s', category: 'Pakaian', price: 95000, stock: 250 },
  { product_id: 21, sku: 'PKN-003', name: 'Sepatu Lari Breathable', category: 'Pakaian', price: 520000, stock: 75 },
  { product_id: 22, sku: 'RMH-001', name: 'Lampu Meja LED Warm/Cool', category: 'Rumah Tangga', price: 175000, stock: 145 },
  { product_id: 23, sku: 'RMH-002', name: 'Tumbler Stainless Vacuum 750ml', category: 'Rumah Tangga', price: 145000, stock: 190 },
  { product_id: 24, sku: 'RMH-003', name: 'Smart Plug Wi-Fi 16A', category: 'Rumah Tangga', price: 135000, stock: 170 },
  { product_id: 25, sku: 'BKU-001', name: 'Designing Data-Intensive Apps (ID)', category: 'Buku', price: 245000, stock: 85 },
  { product_id: 26, sku: 'BKU-002', name: 'Sistem Terdistribusi Modern', category: 'Buku', price: 165000, stock: 110 },
  { product_id: 27, sku: 'BKU-003', name: 'Algoritma & Struktur Data Praktis', category: 'Buku', price: 155000, stock: 120 },
  { product_id: 28, sku: 'NET-001', name: 'Router Wi-Fi 6 Dual Band', category: 'Jaringan', price: 780000, stock: 65 },
  { product_id: 29, sku: 'NET-002', name: 'Switch Gigabit 8 Port Metal', category: 'Jaringan', price: 340000, stock: 95 },
  { product_id: 30, sku: 'NET-003', name: 'Kabel LAN Cat6 10m', category: 'Jaringan', price: 75000, stock: 220 },
];

// Deterministic PRNG (Mulberry32) so 1, 2, 3 shard benchmarks always share exact same dataset
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateDataset(customerCount = 60, orderCount = 180) {
  const rng = createRng(20261217);
  const customers = [];

  for (let id = 1; id <= customerCount; id++) {
    const firstName = FIRST_NAMES[(id - 1) % FIRST_NAMES.length];
    const lastName = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
    const fullName = id === 7 ? 'Budi Santoso' : `${firstName} ${lastName}`;
    const city = id === 7 ? 'Bandung' : CITIES[Math.floor(rng() * CITIES.length)];
    const segment = id === 7 ? 'Gold' : SEGMENTS[Math.floor(rng() * SEGMENTS.length)];
    const slug = fullName.toLowerCase().replace(/[^a-z0-9]+/g, '.');
    customers.push({
      customer_id: id,
      full_name: fullName,
      email: `${slug}.${id}@example.id`,
      city,
      segment,
    });
  }

  const products = PRODUCTS_CATALOG.map((p) => ({ ...p, version: 1 }));
  const orders = [];
  const baseTime = Date.UTC(2026, 11, 1, 8, 0, 0);

  for (let i = 1; i <= orderCount; i++) {
    const customer = customers[(i - 1) % customerCount];
    const product = products[Math.floor(rng() * products.length)];
    const quantity = 1 + Math.floor(rng() * 3);
    const totalAmount = product.price * quantity;
    const createdAt = new Date(baseTime + i * 3600 * 1000).toISOString();
    const orderId = `ORD-SEED-${String(i).padStart(4, '0')}`;

    orders.push({
      order_id: orderId,
      item_id: `ITM-SEED-${String(i).padStart(4, '0')}`,
      customer_id: customer.customer_id,
      product_id: product.product_id,
      product_name: product.name,
      quantity,
      unit_price: product.price,
      total_amount: totalAmount,
      status: 'CONFIRMED',
      saga_id: `SAGA-SEED-${String(i).padStart(4, '0')}`,
      created_at: createdAt,
    });
  }

  return { customers, products, orders };
}

module.exports = {
  generateDataset,
};
