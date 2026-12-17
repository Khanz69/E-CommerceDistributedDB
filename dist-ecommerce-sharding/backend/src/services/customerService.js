const config = require('../config');
const { queryShard } = require('../db');
const { getActiveShards, getShardForCustomer } = require('../shardRouter');

async function getCustomerById(customerId, { includeOrders = false } = {}) {
  const started = Date.now();
  const targetShard = getShardForCustomer(customerId);

  const custRes = await queryShard(
    targetShard,
    `SELECT customer_id, full_name, email, city, segment, created_at
     FROM customers
     WHERE customer_id = $1`,
    [customerId]
  );

  let orders = undefined;
  if (includeOrders && custRes.rows.length > 0) {
    const orderRes = await queryShard(
      targetShard,
      `SELECT o.order_id, o.product_id, oi.product_name, o.quantity, o.unit_price::float,
              o.total_amount::float, o.status, o.saga_id, o.created_at
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.order_id
       WHERE o.customer_id = $1
       ORDER BY o.created_at DESC
       LIMIT 20`,
      [customerId]
    );
    orders = orderRes.rows;
  }

  return {
    meta: {
      strategy: 'single-shard',
      activeShards: config.activeShardCount,
      queriedShards: [targetShard.name],
      latencyMs: Date.now() - started,
    },
    data: custRes.rows.length > 0 ? { ...custRes.rows[0], ...(includeOrders ? { orders } : {}) } : null,
  };
}

async function getAllCustomers({ mode = null } = {}) {
  const started = Date.now();
  const activeShards = getActiveShards();
  const effectiveMode =
    mode === 'strict' || mode === 'best-effort' ? mode : config.scatterGatherMode;

  const tasks = activeShards.map(async (shard) => {
    const t0 = Date.now();
    const res = await queryShard(
      shard,
      `SELECT customer_id, full_name, email, city, segment, created_at
       FROM customers
       ORDER BY customer_id ASC`
    );
    return {
      shard: shard.name,
      latencyMs: Date.now() - t0,
      rows: res.rows.map((row) => ({ ...row, _shard: shard.name })),
    };
  });

  const settled = await Promise.allSettled(tasks);
  const rows = [];
  const queriedShards = [];
  const failedShards = [];
  const shardStats = [];

  settled.forEach((item, idx) => {
    const shardName = activeShards[idx].name;
    if (item.status === 'fulfilled') {
      queriedShards.push(shardName);
      rows.push(...item.value.rows);
      shardStats.push({
        shard: shardName,
        status: 'UP',
        count: item.value.rows.length,
        latencyMs: item.value.latencyMs,
      });
    } else {
      failedShards.push({
        shard: shardName,
        error: item.reason?.message || 'Shard unreachable',
      });
      shardStats.push({
        shard: shardName,
        status: 'DOWN',
        count: 0,
        error: item.reason?.message || 'Shard unreachable',
      });
    }
  });

  if (effectiveMode === 'strict' && failedShards.length > 0) {
    const err = new Error(
      `Scatter-gather mode strict gagal karena ${failedShards.length} shard tidak tersedia`
    );
    err.statusCode = 503;
    err.details = {
      strategy: 'scatter-gather',
      mode: 'strict',
      capChoice: 'CP',
      queriedShards,
      failedShards,
      shardStats,
    };
    throw err;
  }

  rows.sort((a, b) => a.customer_id - b.customer_id);

  return {
    meta: {
      strategy: 'scatter-gather',
      mode: effectiveMode,
      capChoice: effectiveMode === 'strict' ? 'CP' : 'AP',
      activeShards: activeShards.length,
      queriedShards,
      failedShards,
      partial: failedShards.length > 0,
      totalCount: rows.length,
      shardStats,
      latencyMs: Date.now() - started,
    },
    data: rows,
  };
}

async function createCustomer({ customerId, fullName, email, city, segment = 'Regular' }) {
  const targetShard = getShardForCustomer(customerId);
  const res = await queryShard(
    targetShard,
    `INSERT INTO customers (customer_id, full_name, email, city, segment)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING customer_id, full_name, email, city, segment, created_at`,
    [customerId, fullName, email, city, segment]
  );

  return {
    meta: {
      strategy: 'single-shard-write',
      targetShard: targetShard.name,
      routingFormula: `${customerId} % ${config.activeShardCount}`,
    },
    data: res.rows[0],
  };
}

async function getOrders({ customerId = null, mode = null, limit = 50 } = {}) {
  const started = Date.now();
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));

  if (customerId !== null && !Number.isNaN(customerId)) {
    const targetShard = getShardForCustomer(customerId);
    const res = await queryShard(
      targetShard,
      `SELECT o.order_id, o.customer_id, o.product_id, oi.product_name, o.quantity,
              o.unit_price::float, o.total_amount::float, o.status, o.saga_id, o.created_at
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.order_id
       WHERE o.customer_id = $1
       ORDER BY o.created_at DESC
       LIMIT $2`,
      [customerId, safeLimit]
    );
    return {
      meta: {
        strategy: 'single-shard',
        queriedShards: [targetShard.name],
        failedShards: [],
        partial: false,
        latencyMs: Date.now() - started,
      },
      data: res.rows.map((r) => ({ ...r, _shard: targetShard.name })),
    };
  }

  const activeShards = getActiveShards();
  const effectiveMode =
    mode === 'strict' || mode === 'best-effort' ? mode : config.scatterGatherMode;

  const settled = await Promise.allSettled(
    activeShards.map(async (shard) => {
      const res = await queryShard(
        shard,
        `SELECT o.order_id, o.customer_id, o.product_id, oi.product_name, o.quantity,
                o.unit_price::float, o.total_amount::float, o.status, o.saga_id, o.created_at
         FROM orders o
         LEFT JOIN order_items oi ON oi.order_id = o.order_id
         ORDER BY o.created_at DESC
         LIMIT $1`,
        [safeLimit]
      );
      return res.rows.map((r) => ({ ...r, _shard: shard.name }));
    })
  );

  const rows = [];
  const queriedShards = [];
  const failedShards = [];

  settled.forEach((item, idx) => {
    const shardName = activeShards[idx].name;
    if (item.status === 'fulfilled') {
      queriedShards.push(shardName);
      rows.push(...item.value);
    } else {
      failedShards.push({ shard: shardName, error: item.reason?.message || 'Shard unreachable' });
    }
  });

  if (effectiveMode === 'strict' && failedShards.length > 0) {
    const err = new Error('Scatter-gather orders gagal (mode strict)');
    err.statusCode = 503;
    err.details = { queriedShards, failedShards };
    throw err;
  }

  rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  return {
    meta: {
      strategy: 'scatter-gather',
      mode: effectiveMode,
      queriedShards,
      failedShards,
      partial: failedShards.length > 0,
      latencyMs: Date.now() - started,
    },
    data: rows.slice(0, safeLimit),
  };
}

module.exports = {
  getCustomerById,
  getAllCustomers,
  createCustomer,
  getOrders,
};
