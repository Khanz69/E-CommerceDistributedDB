#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."

echo "=== [1] Baseline Health Check (3 shard UP) ==="
curl -s http://localhost:3000/health | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.status, d.shards.map(s=>s.shard+':'+s.status));"

echo -e "\n=== [2] Uji Saga Normal (customer 7 -> shard-2, stock -> shard-1) ==="
curl -s -X POST http://localhost:3000/orders -H "Content-Type: application/json" \
  -d '{"customerId":7,"productId":1,"quantity":1}' | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('status:', d.saga?.status, 'crossShard:', d.meta?.crossShard);"

echo -e "\n=== [3] Uji Saga forceFail=true (Kompensasi Stok) ==="
curl -s -X POST http://localhost:3000/orders -H "Content-Type: application/json" \
  -d '{"customerId":7,"productId":1,"quantity":2,"forceFail":true}' | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('status:', d.saga?.status, 'steps:', d.saga?.steps.map(s=>s.action+':'+s.status));"

echo -e "\n=== [4] Mematikan shard-2 (simulasi node failure / partition) ==="
docker compose stop shard-2
sleep 2

echo "--- GET /customers/7 (target shard-2 -> harap 503 CP) ---"
curl -s -o /dev/null -w "HTTP %{http_code}\n" http://localhost:3000/customers/7

echo "--- GET /customers/6 (target shard-1 -> harap 200) ---"
curl -s -o /dev/null -w "HTTP %{http_code}\n" http://localhost:3000/customers/6

echo "--- GET /customers?mode=strict (harap 503 CP) ---"
curl -s -o /dev/null -w "HTTP %{http_code}\n" "http://localhost:3000/customers?mode=strict"

echo "--- GET /customers?mode=best-effort (harap 200 AP parsial) ---"
curl -s "http://localhost:3000/customers?mode=best-effort" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('HTTP 200 | total:', d.meta.totalCount, '| partial:', d.meta.partial, '| failed:', d.meta.failedShards.map(f=>f.shard));"

echo "--- GET /products (replicated failover -> harap 200 AP) ---"
curl -s http://localhost:3000/products | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('HTTP 200 | servedBy:', d.meta.servedByShard, '| failoverFrom:', d.meta.failedAttempts.map(f=>f.shard));"

echo "--- POST /orders untuk customer 7 saat shard-2 mati (harap Saga COMPENSATED) ---"
curl -s -X POST http://localhost:3000/orders -H "Content-Type: application/json" \
  -d '{"customerId":7,"productId":1,"quantity":1}' | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('saga:', d.saga?.status, '| err:', d.error);"

echo -e "\n=== [5] Menyalakan kembali shard-2 & rekonsiliasi replika produk ==="
docker compose start shard-2
sleep 5
curl -s -X POST http://localhost:3000/admin/reconcile-products
echo ""
echo "=== Selesai! ==="
