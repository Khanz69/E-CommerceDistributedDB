const fs = require('fs');
const path = require('path');

const RESULTS_DIR = path.join(__dirname, 'results');
const SHARD_COUNTS = [1, 2, 3];
const SCENARIOS = [
  { key: 'customers_7', label: 'GET /customers/7 (Single-Shard)' },
  { key: 'customers', label: 'GET /customers (Scatter-Gather)' },
  { key: 'products', label: 'GET /products (Replicated)' },
];

function readJsonClean(filePath) {
  let raw = fs.readFileSync(filePath, 'utf8');
  // Strip UTF-8 BOM if written by PowerShell
  raw = raw.replace(/^\uFEFF/, '');
  const idx = raw.indexOf('{');
  if (idx === -1) {
    throw new Error(`Tidak ditemukan JSON valid di ${filePath}`);
  }
  return JSON.parse(raw.slice(idx));
}

const rows = [];
for (const shards of SHARD_COUNTS) {
  for (const sc of SCENARIOS) {
    const file = path.join(RESULTS_DIR, `s${shards}_${sc.key}.json`);
    if (!fs.existsSync(file)) continue;
    const data = readJsonClean(file);
    rows.push({
      shards,
      endpoint: sc.label,
      key: sc.key,
      rpsAvg: data.requests?.average ?? 0,
      rpsTotal: data.requests?.total ?? 0,
      latencyAvgMs: data.latency?.average ?? 0,
      latencyP99Ms: data.latency?.p99 ?? 0,
      errors: (data.errors ?? 0) + (data.non2xx ?? 0),
    });
  }
}

if (rows.length === 0) {
  console.error('Belum ada file hasil JSON di benchmark/results/. Jalankan run-bench terlebih dahulu.');
  process.exit(1);
}

// Write CSV
const csvHeader = 'shards,endpoint,requests_per_sec,total_requests,latency_avg_ms,latency_p99_ms,errors';
const csvLines = [csvHeader];
for (const r of rows) {
  csvLines.push(
    `${r.shards},"${r.endpoint}",${r.rpsAvg},${r.rpsTotal},${r.latencyAvgMs},${r.latencyP99Ms},${r.errors}`
  );
}
fs.writeFileSync(path.join(RESULTS_DIR, 'summary.csv'), csvLines.join('\n') + '\n', 'utf8');

// Write Markdown Table
const mdLines = [
  '# Ringkasan Benchmark Autocannon (`-c 20 -d 15`)',
  '',
  '| Konfigurasi | Endpoint | Requests/sec (Avg) | Latensi Avg (ms) | Latensi p99 (ms) | Total Req | Error/Non-2xx |',
  '|---|---|---:|---:|---:|---:|---:|',
];
for (const r of rows) {
  mdLines.push(
    `| ${r.shards} Shard | \`${r.endpoint}\` | ${Number(r.rpsAvg).toFixed(2)} | ${Number(r.latencyAvgMs).toFixed(2)} | ${Number(r.latencyP99Ms).toFixed(2)} | ${r.rpsTotal} | ${r.errors} |`
  );
}

fs.writeFileSync(path.join(RESULTS_DIR, 'summary.md'), mdLines.join('\n') + '\n', 'utf8');
console.log(mdLines.join('\n'));
console.log('\nTersimpan ke benchmark/results/summary.csv dan benchmark/results/summary.md');
