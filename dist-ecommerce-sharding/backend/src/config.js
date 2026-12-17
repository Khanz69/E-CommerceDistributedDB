const path = require('path');
const dotenv = require('dotenv');

// Load root .env when running locally outside Docker
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

function parseIntEnv(key, fallback, min = null, max = null) {
  const raw = process.env[key];
  let val = raw !== undefined ? parseInt(raw, 10) : fallback;
  if (Number.isNaN(val)) val = fallback;
  if (min !== null && val < min) val = min;
  if (max !== null && val > max) val = max;
  return val;
}

function parseBoolEnv(key, fallback) {
  const raw = process.env[key];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

const allShards = [
  {
    index: 0,
    name: 'shard-1',
    host: process.env.SHARD_1_HOST || 'localhost',
    port: parseIntEnv('SHARD_1_PORT', parseIntEnv('SHARD_1_HOST_PORT', 5432)),
    database: process.env.POSTGRES_DB || 'ecommerce',
    user: process.env.POSTGRES_USER || 'postgres',
    password: process.env.POSTGRES_PASSWORD || 'postgres',
  },
  {
    index: 1,
    name: 'shard-2',
    host: process.env.SHARD_2_HOST || 'localhost',
    port: parseIntEnv('SHARD_2_PORT', parseIntEnv('SHARD_2_HOST_PORT', 5433)),
    database: process.env.POSTGRES_DB || 'ecommerce',
    user: process.env.POSTGRES_USER || 'postgres',
    password: process.env.POSTGRES_PASSWORD || 'postgres',
  },
  {
    index: 2,
    name: 'shard-3',
    host: process.env.SHARD_3_HOST || 'localhost',
    port: parseIntEnv('SHARD_3_PORT', parseIntEnv('SHARD_3_HOST_PORT', 5434)),
    database: process.env.POSTGRES_DB || 'ecommerce',
    user: process.env.POSTGRES_USER || 'postgres',
    password: process.env.POSTGRES_PASSWORD || 'postgres',
  },
];

const activeShardCount = parseIntEnv('ACTIVE_SHARDS', 3, 1, allShards.length);
const inventoryShardIndex = parseIntEnv(
  'INVENTORY_SHARD_INDEX',
  0,
  0,
  activeShardCount - 1
);

const scatterMode =
  (process.env.SCATTER_GATHER_MODE || 'best-effort').toLowerCase() === 'strict'
    ? 'strict'
    : 'best-effort';

module.exports = {
  port: parseIntEnv('PORT', 3000),
  allShards,
  activeShardCount,
  inventoryShardIndex,
  dbPoolMax: parseIntEnv('DB_POOL_MAX', 20, 2, 100),
  dbConnectTimeoutMs: parseIntEnv('DB_CONNECT_TIMEOUT_MS', 2000, 300, 15000),
  dbQueryTimeoutMs: parseIntEnv('DB_QUERY_TIMEOUT_MS', 3000, 500, 30000),
  scatterGatherMode: scatterMode,
  autoSeed: parseBoolEnv('AUTO_SEED', true),
  seedCustomers: parseIntEnv('SEED_CUSTOMERS', 60, 10, 10000),
  seedOrders: parseIntEnv('SEED_ORDERS', 180, 10, 50000),
  allowAdminEndpoints: parseBoolEnv('ALLOW_ADMIN_ENDPOINTS', true),
  enableRequestLog: parseBoolEnv('ENABLE_REQUEST_LOG', false),
};
