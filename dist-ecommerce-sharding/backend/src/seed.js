const config = require('./config');
const { withShardTransaction, queryShard, closeAllPools } = require('./db');
const { getActiveShards, getShardForCustomer } = require('./shardRouter');
const { generateDataset } = require('./seedData');

function parseCliShardOverride() {
  const arg = process.argv.find((a) => a.startsWith('--shards='));
  if (!arg) return null;
  const val = parseInt(arg.split('=')[1], 10);
  if (Number.isNaN(val) || val < 1 || val > config.allShards.length) return null;
  return val;
}

async function seedAll({ shardCount = null, customerCount = null, orderCount = null, onlyIfEmpty = false } = {}) {
  const activeShards = getActiveShards(shardCount);
  const totalCustomers = customerCount || config.seedCustomers;
  const totalOrders = orderCount || config.seedOrders;

  if (onlyIfEmpty) {
    let existingTotal = 0;
    for (const shard of activeShards) {
      const res = await queryShard(shard, 'SELECT COUNT(*)::int AS cnt FROM customers');
      existingTotal += res.rows[0].cnt;
    }
    if (existingTotal > 0) {
      return {
        skipped: true,
        reason: `Database sudah terisi (${existingTotal} pelanggan di ${activeShards.length} shard aktif).`,
      };
    }
  }

  const { customers, products, orders } = generateDataset(totalCustomers, totalOrders);

  // Kelompokkan customers & orders (co-located) berdasarkan customer_id % activeShards.length
  const bucketMap = new Map();
  for (const shard of activeShards) {
    bucketMap.set(shard.name, { shard, customers: [], orders: [] });
  }

  for (const customer of customers) {
    const target = getShardForCustomer(customer.customer_id, activeShards.length);
    bucketMap.get(target.name).customers.push(customer);
  }

  for (const order of orders) {
    const target = getShardForCustomer(order.customer_id, activeShards.length);
    bucketMap.get(target.name).orders.push(order);
  }

  const summary = [];

  for (const { shard, customers: shardCustomers, orders: shardOrders } of bucketMap.values()) {
    await withShardTransaction(shard, async (client) => {
      await client.query('TRUNCATE TABLE order_items, orders, customers, saga_logs, products RESTART IDENTITY CASCADE');

      // 1. Replikasi penuh tabel products ke setiap shard aktif
      for (const p of products) {
        await client.query(
          `INSERT INTO products (product_id, sku, name, category, price, stock, version)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [p.product_id, p.sku, p.name, p.category, p.price, p.stock, p.version]
        );
      }

      // 2. Fragmentasi horizontal customers pada shard target
      for (const c of shardCustomers) {
        await client.query(
          `INSERT INTO customers (customer_id, full_name, email, city, segment)
           VALUES ($1, $2, $3, $4, $5)`,
          [c.customer_id, c.full_name, c.email, c.city, c.segment]
        );
      }

      // 3. Co-located orders & order_items pada shard yang sama dengan customer
      for (const o of shardOrders) {
        await client.query(
          `INSERT INTO orders (order_id, customer_id, product_id, quantity, unit_price, total_amount, status, saga_id, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [o.order_id, o.customer_id, o.product_id, o.quantity, o.unit_price, o.total_amount, o.status, o.saga_id, o.created_at]
        );
        await client.query(
          `INSERT INTO order_items (item_id, order_id, customer_id, product_id, product_name, quantity, unit_price, subtotal)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [o.item_id, o.order_id, o.customer_id, o.product_id, o.product_name, o.quantity, o.unit_price, o.total_amount]
        );
      }
    });

    summary.push({
      shard: shard.name,
      replicatedProducts: products.length,
      customers: shardCustomers.length,
      orders: shardOrders.length,
    });
  }

  return {
    skipped: false,
    activeShards: activeShards.length,
    totalCustomers: customers.length,
    totalProducts: products.length,
    totalOrders: orders.length,
    customer7Shard: getShardForCustomer(7, activeShards.length).name,
    distribution: summary,
  };
}

if (require.main === module) {
  const override = parseCliShardOverride();
  seedAll({ shardCount: override, onlyIfEmpty: false })
    .then((res) => {
      console.log('Seed berhasil:');
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('Seed gagal:', err.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeAllPools();
    });
}

module.exports = {
  seedAll,
};
