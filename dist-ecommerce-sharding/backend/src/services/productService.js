const config = require('../config');
const { queryShard } = require('../db');
const {
  getActiveShards,
  getInventoryShard,
  getProductReadOrder,
} = require('../shardRouter');

/**
 * Pembacaan katalog ter-replikasi dengan Round-Robin + Failover otomatis.
 * Saat 1 shard mati, permintaan otomatis berpindah ke replika sehat berikutnya (AP/EL).
 */
async function getAllProducts() {
  const started = Date.now();
  const candidates = getProductReadOrder();
  const failedShards = [];

  for (const shard of candidates) {
    try {
      const res = await queryShard(
        shard,
        `SELECT product_id, sku, name, category, price::float, stock, version, updated_at
         FROM products
         ORDER BY product_id ASC`
      );
      return {
        meta: {
          strategy: 'replicated-round-robin',
          capChoice: 'AP/EL',
          activeShards: config.activeShardCount,
          servedByShard: shard.name,
          queriedShards: [shard.name],
          failedAttempts: failedShards,
          count: res.rows.length,
          latencyMs: Date.now() - started,
        },
        data: res.rows,
      };
    } catch (err) {
      failedShards.push({ shard: shard.name, error: err.message });
    }
  }

  const err = new Error('Semua replika produk sedang tidak dapat dijangkau');
  err.statusCode = 503;
  err.details = { failedShards };
  throw err;
}

/**
 * Memperbarui stok pada shard otoritatif (shard-1), lalu mereplikasi nilai baru
 * ke replika lain secara best-effort (demonstrasi eventual consistency & PACELC).
 */
async function updateProductStock(productId, newStock) {
  const primary = getInventoryShard();
  const updateRes = await queryShard(
    primary,
    `UPDATE products
     SET stock = $1, version = version + 1, updated_at = NOW()
     WHERE product_id = $2
     RETURNING product_id, sku, name, category, price::float, stock, version, updated_at`,
    [newStock, productId]
  );

  if (updateRes.rows.length === 0) {
    const err = new Error(`Produk ${productId} tidak ditemukan di ${primary.name}`);
    err.statusCode = 404;
    throw err;
  }

  const product = updateRes.rows[0];
  const syncReport = await replicateProductRow(product, primary.name);

  return {
    meta: {
      strategy: 'primary-write-with-replica-sync',
      primaryShard: primary.name,
      syncReport,
    },
    data: product,
  };
}

async function replicateProductRow(productRow, skipShardName = null) {
  const active = getActiveShards();
  const targets = active.filter((s) => s.name !== skipShardName);
  const report = [];

  await Promise.all(
    targets.map(async (shard) => {
      try {
        await queryShard(
          shard,
          `UPDATE products
           SET stock = $1, version = $2, updated_at = NOW()
           WHERE product_id = $3 AND version < $2`,
          [productRow.stock, productRow.version, productRow.product_id]
        );
        report.push({ shard: shard.name, status: 'SYNCED', version: productRow.version });
      } catch (err) {
        report.push({ shard: shard.name, status: 'PENDING_RETRY', error: err.message });
      }
    })
  );

  return report;
}

/**
 * Rekonsiliasi replika: menyalin snapshot stok & versi terbaru dari shard otoritatif
 * ke seluruh shard aktif yang kembali online setelah sempat mati.
 */
async function reconcileProducts() {
  const primary = getInventoryShard();
  const active = getActiveShards();
  const source = await queryShard(
    primary,
    `SELECT product_id, stock, version
     FROM products
     ORDER BY product_id ASC`
  );

  const targets = active.filter((s) => s.name !== primary.name);
  const results = [];

  for (const shard of targets) {
    let updatedRows = 0;
    try {
      for (const row of source.rows) {
        const r = await queryShard(
          shard,
          `UPDATE products
           SET stock = $1, version = $2, updated_at = NOW()
           WHERE product_id = $3 AND (version < $2 OR stock <> $1)`,
          [row.stock, row.version, row.product_id]
        );
        updatedRows += r.rowCount;
      }
      results.push({ shard: shard.name, status: 'RECONCILED', updatedRows });
    } catch (err) {
      results.push({ shard: shard.name, status: 'FAILED', error: err.message });
    }
  }

  return {
    primaryShard: primary.name,
    checkedProducts: source.rows.length,
    results,
  };
}

module.exports = {
  getAllProducts,
  updateProductStock,
  replicateProductRow,
  reconcileProducts,
};
