const config = require('../config');
const { queryShard } = require('../db');
const { getActiveShards } = require('../shardRouter');

/**
 * Agregasi lintas shard (Scatter-Gather + Map-Reduce di lapisan koordinator).
 * Menghindari kesalahan klasik "rata-rata dari rata-rata" dengan menghitung
 * globalAverageOrderValue = totalRevenue / totalConfirmedOrders.
 */
async function getCrossShardSummary({ mode = null } = {}) {
  const started = Date.now();
  const activeShards = getActiveShards();
  const effectiveMode =
    mode === 'strict' || mode === 'best-effort' ? mode : config.scatterGatherMode;

  const tasks = activeShards.map(async (shard) => {
    const t0 = Date.now();
    const [orderAgg, customerAgg, cityAgg] = await Promise.all([
      queryShard(
        shard,
        `SELECT
           COUNT(*)::int AS order_count,
           COALESCE(SUM(total_amount), 0)::float AS total_revenue,
           COALESCE(SUM(quantity), 0)::int AS total_units,
           COALESCE(MIN(total_amount), 0)::float AS min_order,
           COALESCE(MAX(total_amount), 0)::float AS max_order
         FROM orders
         WHERE status = 'CONFIRMED'`
      ),
      queryShard(
        shard,
        `SELECT COUNT(*)::int AS customer_count FROM customers`
      ),
      queryShard(
        shard,
        `SELECT
           c.city,
           COUNT(o.order_id)::int AS order_count,
           COALESCE(SUM(o.total_amount), 0)::float AS revenue
         FROM customers c
         LEFT JOIN orders o ON o.customer_id = c.customer_id AND o.status = 'CONFIRMED'
         GROUP BY c.city`
      ),
    ]);

    return {
      shard: shard.name,
      latencyMs: Date.now() - t0,
      orderAgg: orderAgg.rows[0],
      customerCount: customerAgg.rows[0].customer_count,
      cityAgg: cityAgg.rows,
    };
  });

  const settled = await Promise.allSettled(tasks);

  let totalCustomers = 0;
  let totalOrders = 0;
  let totalUnits = 0;
  let totalRevenue = 0;
  let minOrder = null;
  let maxOrder = 0;

  const cityMap = new Map();
  const perShard = [];
  const queriedShards = [];
  const failedShards = [];

  settled.forEach((item, idx) => {
    const shardName = activeShards[idx].name;
    if (item.status === 'fulfilled') {
      const val = item.value;
      queriedShards.push(shardName);
      totalCustomers += val.customerCount;
      totalOrders += val.orderAgg.order_count;
      totalUnits += val.orderAgg.total_units;
      totalRevenue += val.orderAgg.total_revenue;

      if (val.orderAgg.order_count > 0) {
        if (minOrder === null || val.orderAgg.min_order < minOrder) {
          minOrder = val.orderAgg.min_order;
        }
        if (val.orderAgg.max_order > maxOrder) {
          maxOrder = val.orderAgg.max_order;
        }
      }

      for (const row of val.cityAgg) {
        const current = cityMap.get(row.city) || { city: row.city, orderCount: 0, revenue: 0 };
        current.orderCount += row.order_count;
        current.revenue += row.revenue;
        cityMap.set(row.city, current);
      }

      perShard.push({
        shard: shardName,
        status: 'UP',
        latencyMs: val.latencyMs,
        customers: val.customerCount,
        orders: val.orderAgg.order_count,
        unitsSold: val.orderAgg.total_units,
        revenue: val.orderAgg.total_revenue,
      });
    } else {
      failedShards.push({
        shard: shardName,
        error: item.reason?.message || 'Shard unreachable',
      });
      perShard.push({
        shard: shardName,
        status: 'DOWN',
        error: item.reason?.message || 'Shard unreachable',
      });
    }
  });

  if (effectiveMode === 'strict' && failedShards.length > 0) {
    const err = new Error(
      `Agregasi lintas shard mode strict dibatalkan karena ${failedShards.length} shard down`
    );
    err.statusCode = 503;
    err.details = {
      strategy: 'cross-shard-aggregation',
      mode: 'strict',
      capChoice: 'CP',
      queriedShards,
      failedShards,
      perShard,
    };
    throw err;
  }

  const revenueByCity = Array.from(cityMap.values()).sort((a, b) => b.revenue - a.revenue);
  const avgOrderValue = totalOrders > 0 ? Number((totalRevenue / totalOrders).toFixed(2)) : 0;

  return {
    meta: {
      strategy: 'cross-shard-aggregation',
      mode: effectiveMode,
      capChoice: effectiveMode === 'strict' ? 'CP' : 'AP',
      activeShards: activeShards.length,
      queriedShards,
      failedShards,
      partial: failedShards.length > 0,
      latencyMs: Date.now() - started,
    },
    data: {
      totalCustomers,
      totalOrders,
      totalUnits,
      totalRevenue,
      averageOrderValue: avgOrderValue,
      minOrderAmount: minOrder ?? 0,
      maxOrderAmount: maxOrder,
      perShard,
      revenueByCity,
    },
  };
}

module.exports = {
  getCrossShardSummary,
};
