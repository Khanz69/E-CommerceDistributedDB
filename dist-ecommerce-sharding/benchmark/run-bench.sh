#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p benchmark/results

set_env_value() {
  local key="$1"
  local value="$2"
  if grep -q "^${key}=" .env; then
    sed -i.bak "s|^${key}=.*|${key}=${value}|" .env && rm -f .env.bak
  else
    echo "${key}=${value}" >> .env
  fi
}

wait_healthy() {
  echo "Menunggu backend siap di http://localhost:3000/health ..."
  for i in $(seq 1 30); do
    if curl -sf http://localhost:3000/health >/dev/null; then
      return 0
    fi
    sleep 1
  done
  echo "Backend tidak merespons tepat waktu."
  exit 1
}

# Simpan konfigurasi awal
ORIG_ACTIVE=$(grep "^ACTIVE_SHARDS=" .env | cut -d= -f2 || echo "3")
ORIG_LOG=$(grep "^ENABLE_REQUEST_LOG=" .env | cut -d= -f2 || echo "false")

# Matikan request log agar benchmark bersih
set_env_value "ENABLE_REQUEST_LOG" "false"

for N in 1 2 3; do
  echo ""
  echo "=========================================="
  echo " BENCHMARK KONFIGURASI: ${N} SHARD"
  echo "=========================================="
  set_env_value "ACTIVE_SHARDS" "${N}"
  docker compose up -d --no-deps backend
  wait_healthy

  echo "Reseed dataset identik untuk ${N} shard..."
  curl -sf -X POST http://localhost:3000/admin/reseed -H "Content-Type: application/json" -d '{}' >/dev/null

  echo "Warm-up singkat..."
  npx --yes autocannon -c 5 -d 3 http://localhost:3000/customers/7 >/dev/null 2>&1 || true

  echo "[${N} shard] Running: GET /customers/7"
  npx --yes autocannon -c 20 -d 15 --json http://localhost:3000/customers/7 > "benchmark/results/s${N}_customers_7.json"

  echo "[${N} shard] Running: GET /customers"
  npx --yes autocannon -c 20 -d 15 --json http://localhost:3000/customers > "benchmark/results/s${N}_customers.json"

  echo "[${N} shard] Running: GET /products"
  npx --yes autocannon -c 20 -d 15 --json http://localhost:3000/products > "benchmark/results/s${N}_products.json"
done

echo ""
echo "Merangkum hasil benchmark..."
node benchmark/summarize.js

# Kembalikan konfigurasi awal
set_env_value "ACTIVE_SHARDS" "${ORIG_ACTIVE}"
set_env_value "ENABLE_REQUEST_LOG" "${ORIG_LOG}"
docker compose up -d --no-deps backend
wait_healthy
curl -sf -X POST http://localhost:3000/admin/reseed -H "Content-Type: application/json" -d '{}' >/dev/null
echo "Selesai! Cluster dikembalikan ke ACTIVE_SHARDS=${ORIG_ACTIVE}."
