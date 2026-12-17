const path = require('path');
const express = require('express');
const cors = require('cors');
const config = require('./config');
const { pingShard, closeAllPools } = require('./db');
const { getActiveShards, getInventoryShard, getShardForCustomer } = require('./shardRouter');
const { seedAll } = require('./seed');
const { getCustomerById, getAllCustomers, createCustomer, getOrders } = require('./services/customerService');
const { getAllProducts, updateProductStock, reconcileProducts } = require('./services/productService');
const { getCrossShardSummary } = require('./services/analyticsService');
const { createOrderSaga, listSagaLogs } = require('./services/sagaService');

const app = express();

app.use(cors());
app.use(express.json());

// Static Web UI served at http://localhost:3000/
app.use(express.static(path.join(__dirname, '../public')));

if (config.enableRequestLog) {
  app.use((req, res, next) => {
    const t0 = Date.now();
    res.on('finish', () => {
      console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - t0}ms)`);
    });
    next();
  });
}

function setRoutingHeaders(res, meta = {}) {
  res.setHeader('X-Active-Shards', String(config.activeShardCount));
  if (meta.strategy) res.setHeader('X-Routing-Strategy', meta.strategy);
  if (meta.queriedShards) res.setHeader('X-Queried-Shards', meta.queriedShards.join(','));
  if (meta.servedByShard) res.setHeader('X-Served-By-Shard', meta.servedByShard);
  if (meta.latencyMs !== undefined) res.setHeader('X-Query-Latency-Ms', String(meta.latencyMs));
}

function requireAdmin(req, res, next) {
  if (!config.allowAdminEndpoints) {
    return res.status(403).json({ error: 'Admin endpoints dinonaktifkan (ALLOW_ADMIN_ENDPOINTS=false)' });
  }
  return next();
}

// ---------- Health & Topology ----------
app.get('/health', async (req, res) => {
  const active = getActiveShards();
  const statuses = await Promise.all(active.map((s) => pingShard(s)));
  const upCount = statuses.filter((s) => s.status === 'UP').length;

  const overall =
    upCount === active.length ? 'HEALTHY' : upCount > 0 ? 'DEGRADED' : 'DOWN';

  return res.status(upCount > 0 ? 200 : 503).json({
    status: overall,
    activeShards: active.length,
    inventoryShard: getInventoryShard().name,
    customer7Shard: getShardForCustomer(7).name,
    scatterGatherModeDefault: config.scatterGatherMode,
    upCount,
    shards: statuses,
    timestamp: new Date().toISOString(),
  });
});

app.get('/cluster/topology', async (req, res) => {
  const statuses = await Promise.all(config.allShards.map((s) => pingShard(s)));
  return res.json({
    activeShardCount: config.activeShardCount,
    inventoryShard: getInventoryShard().name,
    routingRule: 'customer_id % ACTIVE_SHARDS',
    fragmentation: {
      customers: `Horizontal Sharding (key: customer_id)`,
      orders: `Horizontal Sharding Co-located (key: customer_id)`,
      order_items: `Horizontal Sharding Co-located (key: customer_id)`,
      products: `Full Replication across active shards (primary write: ${getInventoryShard().name})`,
    },
    shards: statuses.map((st, idx) => ({
      ...st,
      active: idx < config.activeShardCount,
      isInventoryPrimary: idx === getInventoryShard().index,
    })),
  });
});

// ---------- Customers (Benchmark Endpoints) ----------
// 1. Single-Shard Query: GET /customers/:id (benchmark: /customers/7)
app.get('/customers/:id', async (req, res) => {
  const customerId = Number(req.params.id);
  if (!Number.isInteger(customerId) || customerId < 1) {
    return res.status(400).json({ error: 'customer_id harus berupa bilangan bulat positif' });
  }
  const includeOrders = req.query.includeOrders === 'true';

  try {
    const result = await getCustomerById(customerId, { includeOrders });
    setRoutingHeaders(res, result.meta);
    if (!result.data) {
      return res.status(404).json({
        meta: result.meta,
        error: `Customer #${customerId} tidak ditemukan di ${result.meta.queriedShards[0]}`,
      });
    }
    return res.json(result);
  } catch (err) {
    const target = getShardForCustomer(customerId);
    res.setHeader('X-Active-Shards', String(config.activeShardCount));
    res.setHeader('X-Routing-Strategy', 'single-shard');
    res.setHeader('X-Queried-Shards', target.name);
    return res.status(503).json({
      error: `Shard ${target.name} tidak tersedia (CP: menolak respons palsu/stale)`,
      detail: err.message,
      meta: {
        strategy: 'single-shard',
        capChoice: 'CP',
        targetShard: target.name,
      },
    });
  }
});

// 2. Scatter-Gather Query: GET /customers
app.get('/customers', async (req, res) => {
  const mode = req.query.mode || null;
  try {
    const result = await getAllCustomers({ mode });
    setRoutingHeaders(res, result.meta);
    return res.json(result);
  } catch (err) {
    res.setHeader('X-Active-Shards', String(config.activeShardCount));
    res.setHeader('X-Routing-Strategy', 'scatter-gather');
    return res.status(err.statusCode || 503).json({
      error: err.message,
      meta: err.details || null,
    });
  }
});

// Create Customer routed to hash shard
app.post('/customers', async (req, res) => {
  const customerId = Number(req.body.customerId);
  const fullName = String(req.body.fullName || '').trim();
  const email = String(req.body.email || '').trim();
  const city = String(req.body.city || '').trim();
  const segment = String(req.body.segment || 'Regular').trim();

  if (!Number.isInteger(customerId) || customerId < 1 || !fullName || !email || !city) {
    return res.status(400).json({
      error: 'Field wajib: customerId (int >= 1), fullName, email, city',
    });
  }

  try {
    const result = await createCustomer({ customerId, fullName, email, city, segment });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.code === '23505' ? 409 : 503).json({
      error: err.message,
    });
  }
});

// ---------- Products (Benchmark Endpoint - Replicated) ----------
// 3. Replicated Read with Round-Robin & Failover: GET /products
app.get('/products', async (req, res) => {
  try {
    const result = await getAllProducts();
    setRoutingHeaders(res, result.meta);
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 503).json({
      error: err.message,
      meta: err.details || null,
    });
  }
});

app.put('/products/:id/stock', async (req, res) => {
  const productId = Number(req.params.id);
  const stock = Number(req.body.stock);
  if (!Number.isInteger(productId) || productId < 1 || !Number.isInteger(stock) || stock < 0) {
    return res.status(400).json({ error: 'productId (>=1) dan stock (>=0) harus bilangan bulat' });
  }
  try {
    const result = await updateProductStock(productId, stock);
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 503).json({ error: err.message });
  }
});

// ---------- Orders & Cross-Shard Saga ----------
app.get('/orders', async (req, res) => {
  const customerId = req.query.customerId ? Number(req.query.customerId) : null;
  const mode = req.query.mode || null;
  const limit = req.query.limit ? Number(req.query.limit) : 50;
  try {
    const result = await getOrders({ customerId, mode, limit });
    setRoutingHeaders(res, result.meta);
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 503).json({ error: err.message, meta: err.details || null });
  }
});

app.post('/orders', async (req, res) => {
  const customerId = Number(req.body.customerId);
  const productId = Number(req.body.productId);
  const quantity = Number(req.body.quantity);
  const forceFail = Boolean(req.body.forceFail);

  if (
    !Number.isInteger(customerId) || customerId < 1 ||
    !Number.isInteger(productId) || productId < 1 ||
    !Number.isInteger(quantity) || quantity < 1
  ) {
    return res.status(400).json({
      error: 'Field wajib: customerId (>=1), productId (>=1), quantity (>=1)',
    });
  }

  try {
    const result = await createOrderSaga({ customerId, productId, quantity, forceFail });
    res.setHeader('X-Routing-Strategy', 'saga-orchestration');
    return res.status(201).json(result);
  } catch (err) {
    res.setHeader('X-Routing-Strategy', 'saga-orchestration');
    return res.status(err.statusCode || 503).json({
      error: err.message,
      saga: err.saga || null,
    });
  }
});

app.get('/sagas', async (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : 30;
  const result = await listSagaLogs(limit);
  return res.json(result);
});

// ---------- Cross-Shard Aggregation ----------
app.get('/analytics/summary', async (req, res) => {
  const mode = req.query.mode || null;
  try {
    const result = await getCrossShardSummary({ mode });
    setRoutingHeaders(res, result.meta);
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 503).json({
      error: err.message,
      meta: err.details || null,
    });
  }
});

// ---------- Admin Endpoints (untuk demo & benchmark) ----------
app.post('/admin/reseed', requireAdmin, async (req, res) => {
  const customerCount = req.body?.customers ? Number(req.body.customers) : config.seedCustomers;
  const orderCount = req.body?.orders ? Number(req.body.orders) : config.seedOrders;
  try {
    const summary = await seedAll({ customerCount, orderCount, onlyIfEmpty: false });
    return res.json(summary);
  } catch (err) {
    return res.status(503).json({ error: `Reseed gagal: ${err.message}` });
  }
});

app.post('/admin/reconcile-products', requireAdmin, async (req, res) => {
  try {
    const report = await reconcileProducts();
    return res.json(report);
  } catch (err) {
    return res.status(503).json({ error: `Rekonsiliasi gagal: ${err.message}` });
  }
});

// Fallback SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

async function bootstrap() {
  if (config.autoSeed) {
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const result = await seedAll({ onlyIfEmpty: true });
        if (result.skipped) {
          console.log(`[AutoSeed] ${result.reason}`);
        } else {
          console.log(
            `[AutoSeed] Berhasil seed ${result.totalCustomers} customers, ${result.totalProducts} products, ${result.totalOrders} orders ke ${result.activeShards} shard.`
          );
        }
        break;
      } catch (err) {
        console.warn(`[AutoSeed] Percobaan ${attempt}/5 gagal: ${err.message}`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  const server = app.listen(config.port, () => {
    console.log(
      `🚀 Dist-ECommerce backend aktif di http://localhost:${config.port} (ACTIVE_SHARDS=${config.activeShardCount}, inventory=${getInventoryShard().name})`
    );
  });

  const shutdown = async () => {
    console.log('Menutup server dan pool koneksi...');
    server.close(async () => {
      await closeAllPools();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap();
