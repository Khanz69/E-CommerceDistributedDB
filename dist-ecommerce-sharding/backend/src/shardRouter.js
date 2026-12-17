const config = require('./config');

let productRoundRobinCursor = 0;

function getActiveShards(countOverride = null) {
  const count = countOverride || config.activeShardCount;
  const bounded = Math.max(1, Math.min(count, config.allShards.length));
  return config.allShards.slice(0, bounded);
}

/**
 * Hash/Modulo routing deterministik berbasis customer_id:
 *   shardIndex = Math.abs(customerId) % ACTIVE_SHARDS
 * Contoh untuk customer_id = 7:
 *   ACTIVE_SHARDS = 1 -> index 0 (shard-1)
 *   ACTIVE_SHARDS = 2 -> index 1 (shard-2)
 *   ACTIVE_SHARDS = 3 -> index 1 (shard-2)
 */
function getShardIndexForCustomer(customerId, countOverride = null) {
  const activeCount = getActiveShards(countOverride).length;
  const id = Number(customerId);
  if (!Number.isInteger(id) || id < 0) {
    throw new Error(`customer_id tidak valid: ${customerId}`);
  }
  return Math.abs(id) % activeCount;
}

function getShardForCustomer(customerId, countOverride = null) {
  const active = getActiveShards(countOverride);
  const idx = getShardIndexForCustomer(customerId, active.length);
  return active[idx];
}

function getInventoryShard() {
  const active = getActiveShards();
  const idx = Math.min(config.inventoryShardIndex, active.length - 1);
  return active[idx];
}

/**
 * Menghasilkan urutan shard untuk pembacaan tabel ter-replikasi (products)
 * menggunakan Round-Robin agar beban baca terbagi rata ke semua shard aktif.
 */
function getProductReadOrder() {
  const active = getActiveShards();
  const start = productRoundRobinCursor % active.length;
  productRoundRobinCursor = (productRoundRobinCursor + 1) % 1000000;
  const ordered = [];
  for (let i = 0; i < active.length; i++) {
    ordered.push(active[(start + i) % active.length]);
  }
  return ordered;
}

module.exports = {
  getActiveShards,
  getShardIndexForCustomer,
  getShardForCustomer,
  getInventoryShard,
  getProductReadOrder,
};
