const crypto = require('crypto');
const { queryShard, withShardTransaction } = require('../db');
const { getInventoryShard, getShardForCustomer } = require('../shardRouter');
const { replicateProductRow } = require('./productService');

// Fallback log in-memory agar riwayat tetap terlihat meski shard-1 sempat down
const recentMemorySagas = [];

function pushMemorySaga(entry) {
  recentMemorySagas.unshift(entry);
  if (recentMemorySagas.length > 100) {
    recentMemorySagas.pop();
  }
}

async function persistSagaLog(inventoryShard, sagaRecord) {
  pushMemorySaga(sagaRecord);
  try {
    await queryShard(
      inventoryShard,
      `INSERT INTO saga_logs
         (saga_id, order_id, customer_id, product_id, quantity, inventory_shard, order_shard, status, error_message, steps, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, NOW())
       ON CONFLICT (saga_id) DO UPDATE SET
         order_id = EXCLUDED.order_id,
         status = EXCLUDED.status,
         error_message = EXCLUDED.error_message,
         steps = EXCLUDED.steps,
         updated_at = NOW()`,
      [
        sagaRecord.sagaId,
        sagaRecord.orderId,
        sagaRecord.customerId,
        sagaRecord.productId,
        sagaRecord.quantity,
        sagaRecord.inventoryShard,
        sagaRecord.orderShard,
        sagaRecord.status,
        sagaRecord.errorMessage,
        JSON.stringify(sagaRecord.steps),
      ]
    );
  } catch (_) {
    // Jika shard penyimpan log sedang down, log tetap aman di memory ring buffer
  }
}

/**
 * Saga Orchestration untuk transaksi pembelian lintas shard:
 *   Step 1 (Inventory Shard, default shard-1): Potong stok produk secara atomik.
 *   Step 2 (Customer Order Shard, hash customer_id): Simpan orders + order_items.
 *   Compensation jika Step 2 gagal: Kembalikan stok pada Inventory Shard.
 *   Step 3 (Replika lain): Propagasi stok terbaru (best-effort / eventual consistency).
 */
async function createOrderSaga({ customerId, productId, quantity, forceFail = false }) {
  const sagaId = `SAGA-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const itemId = `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  const inventoryShard = getInventoryShard();
  const orderShard = getShardForCustomer(customerId);
  const crossShard = inventoryShard.name !== orderShard.name;

  const steps = [];
  let reservedProduct = null;

  const record = {
    sagaId,
    orderId: null,
    customerId,
    productId,
    quantity,
    inventoryShard: inventoryShard.name,
    orderShard: orderShard.name,
    crossShard,
    status: 'STARTED',
    errorMessage: null,
    steps,
    createdAt: new Date().toISOString(),
  };

  // --- STEP 1: Reserve Stock pada Inventory Shard (shard-1) ---
  try {
    reservedProduct = await withShardTransaction(inventoryShard, async (client) => {
      const checkRes = await client.query(
        'SELECT product_id, name, price::float, stock, version FROM products WHERE product_id = $1 FOR UPDATE',
        [productId]
      );
      if (checkRes.rows.length === 0) {
        const err = new Error(`Produk ${productId} tidak ditemukan di ${inventoryShard.name}`);
        err.statusCode = 404;
        throw err;
      }
      const existing = checkRes.rows[0];
      if (existing.stock < quantity) {
        const err = new Error(
          `Stok tidak cukup untuk "${existing.name}" (tersisa ${existing.stock}, diminta ${quantity})`
        );
        err.statusCode = 409;
        throw err;
      }

      const updRes = await client.query(
        `UPDATE products
         SET stock = stock - $1, version = version + 1, updated_at = NOW()
         WHERE product_id = $2
         RETURNING product_id, sku, name, category, price::float, stock, version`,
        [quantity, productId]
      );
      return { previousStock: existing.stock, updated: updRes.rows[0] };
    });

    steps.push({
      step: 1,
      action: 'RESERVE_STOCK',
      shard: inventoryShard.name,
      status: 'SUCCESS',
      detail: `Stok produk #${productId} (${reservedProduct.updated.name}) dipotong dari ${reservedProduct.previousStock} -> ${reservedProduct.updated.stock} (v${reservedProduct.updated.version})`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    steps.push({
      step: 1,
      action: 'RESERVE_STOCK',
      shard: inventoryShard.name,
      status: 'FAILED',
      detail: err.message,
      timestamp: new Date().toISOString(),
    });
    record.status = 'ABORTED';
    record.errorMessage = err.message;
    await persistSagaLog(inventoryShard, record);

    const outErr = new Error(err.message);
    outErr.statusCode = err.statusCode || 503;
    outErr.saga = record;
    throw outErr;
  }

  // --- STEP 2: Insert Order & Order Item pada Customer Shard ---
  const unitPrice = reservedProduct.updated.price;
  const totalAmount = Number((unitPrice * quantity).toFixed(2));
  let createdOrder = null;

  try {
    if (forceFail) {
      throw new Error('Simulasi kegagalan langkah 2 (forceFail=true) setelah stok terpotong');
    }

    createdOrder = await withShardTransaction(orderShard, async (client) => {
      const custCheck = await client.query(
        'SELECT customer_id, full_name FROM customers WHERE customer_id = $1',
        [customerId]
      );
      if (custCheck.rows.length === 0) {
        const err = new Error(
          `Customer #${customerId} tidak ditemukan di ${orderShard.name}`
        );
        err.statusCode = 404;
        throw err;
      }

      const ordRes = await client.query(
        `INSERT INTO orders
           (order_id, customer_id, product_id, quantity, unit_price, total_amount, status, saga_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'CONFIRMED', $7)
         RETURNING order_id, customer_id, product_id, quantity, unit_price::float, total_amount::float, status, saga_id, created_at`,
        [orderId, customerId, productId, quantity, unitPrice, totalAmount, sagaId]
      );

      await client.query(
        `INSERT INTO order_items
           (item_id, order_id, customer_id, product_id, product_name, quantity, unit_price, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [itemId, orderId, customerId, productId, reservedProduct.updated.name, quantity, unitPrice, totalAmount]
      );

      return { ...ordRes.rows[0], customer_name: custCheck.rows[0].full_name, product_name: reservedProduct.updated.name };
    });

    record.orderId = orderId;
    steps.push({
      step: 2,
      action: 'CREATE_ORDER',
      shard: orderShard.name,
      status: 'SUCCESS',
      detail: `Order ${orderId} untuk customer #${customerId} berhasil disimpan di ${orderShard.name} (total Rp ${totalAmount.toLocaleString('id-ID')})`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    steps.push({
      step: 2,
      action: 'CREATE_ORDER',
      shard: orderShard.name,
      status: 'FAILED',
      detail: err.message,
      timestamp: new Date().toISOString(),
    });

    // --- COMPENSATING TRANSACTION: Kembalikan stok pada Inventory Shard ---
    try {
      const compRes = await withShardTransaction(inventoryShard, async (client) => {
        const res = await client.query(
          `UPDATE products
           SET stock = stock + $1, version = version + 1, updated_at = NOW()
           WHERE product_id = $2
           RETURNING product_id, stock, version`,
          [quantity, productId]
        );
        return res.rows[0];
      });

      steps.push({
        step: 3,
        action: 'COMPENSATE_STOCK',
        shard: inventoryShard.name,
        status: 'SUCCESS',
        detail: `Kompensasi berhasil: stok produk #${productId} dikembalikan menjadi ${compRes.stock} (v${compRes.version})`,
        timestamp: new Date().toISOString(),
      });
      record.status = 'COMPENSATED';
    } catch (compErr) {
      steps.push({
        step: 3,
        action: 'COMPENSATE_STOCK',
        shard: inventoryShard.name,
        status: 'FAILED',
        detail: `KRITIS: gagal mengembalikan stok di ${inventoryShard.name} (${compErr.message}) — perlu rekonsiliasi manual`,
        timestamp: new Date().toISOString(),
      });
      record.status = 'COMPENSATION_FAILED';
    }

    record.errorMessage = err.message;
    await persistSagaLog(inventoryShard, record);

    const outErr = new Error(err.message);
    outErr.statusCode = err.statusCode || (forceFail ? 500 : 503);
    outErr.saga = record;
    throw outErr;
  }

  // --- STEP 3: Best-Effort Sinkronisasi Replika Products ke Shard Lain ---
  const syncReport = await replicateProductRow(reservedProduct.updated, inventoryShard.name);
  const pendingReplicas = syncReport.filter((r) => r.status !== 'SYNCED');

  steps.push({
    step: 3,
    action: 'SYNC_PRODUCT_REPLICAS',
    shard: syncReport.map((r) => r.shard).join(', ') || '(single-shard)',
    status: pendingReplicas.length === 0 ? 'SUCCESS' : 'PARTIAL',
    detail:
      syncReport.length === 0
        ? 'Mode 1 shard: tidak ada replika lain untuk disinkronkan'
        : pendingReplicas.length === 0
        ? `Replika ter-sinkron: ${syncReport.map((r) => `${r.shard}=v${r.version}`).join(', ')}`
        : `Sebagian replika tertunda (${pendingReplicas.map((r) => r.shard).join(', ')}). Gunakan /admin/reconcile-products saat node kembali online.`,
    timestamp: new Date().toISOString(),
  });

  record.status = pendingReplicas.length === 0 ? 'COMPLETED' : 'COMPLETED_WITH_REPLICA_LAG';
  await persistSagaLog(inventoryShard, record);

  return {
    meta: {
      strategy: 'saga-orchestration',
      crossShard,
      inventoryShard: inventoryShard.name,
      orderShard: orderShard.name,
      replicaSync: syncReport,
    },
    order: createdOrder,
    saga: record,
  };
}

async function listSagaLogs(limit = 30) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 30, 100));
  const inventoryShard = getInventoryShard();
  try {
    const res = await queryShard(
      inventoryShard,
      `SELECT saga_id AS "sagaId", order_id AS "orderId", customer_id AS "customerId",
              product_id AS "productId", quantity, inventory_shard AS "inventoryShard",
              order_shard AS "orderShard", status, error_message AS "errorMessage",
              steps, created_at AS "createdAt"
       FROM saga_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [safeLimit]
    );
    return {
      source: inventoryShard.name,
      data: res.rows,
    };
  } catch (_) {
    return {
      source: 'memory-fallback',
      data: recentMemorySagas.slice(0, safeLimit),
    };
  }
}

module.exports = {
  createOrderSaga,
  listSagaLogs,
};
