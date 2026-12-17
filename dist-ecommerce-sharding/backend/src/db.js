const { Pool } = require('pg');
const config = require('./config');

const pools = new Map();

function getPool(shard) {
  if (!pools.has(shard.name)) {
    const pool = new Pool({
      host: shard.host,
      port: shard.port,
      database: shard.database,
      user: shard.user,
      password: shard.password,
      max: config.dbPoolMax,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: config.dbConnectTimeoutMs,
      query_timeout: config.dbQueryTimeoutMs,
    });

    // Prevent unhandled error crashes when a shard container is stopped
    pool.on('error', (err) => {
      if (config.enableRequestLog) {
        console.error(`[DB Pool Error] ${shard.name}: ${err.message}`);
      }
    });

    pools.set(shard.name, pool);
  }
  return pools.get(shard.name);
}

async function queryShard(shard, sql, params = []) {
  const pool = getPool(shard);
  return pool.query(sql, params);
}

async function withShardTransaction(shard, fn) {
  const pool = getPool(shard);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // ignore rollback error when socket dropped
    }
    throw err;
  } finally {
    client.release();
  }
}

async function pingShard(shard) {
  const started = Date.now();
  try {
    await queryShard(shard, 'SELECT 1 AS ok');
    return {
      shard: shard.name,
      host: `${shard.host}:${shard.port}`,
      status: 'UP',
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      shard: shard.name,
      host: `${shard.host}:${shard.port}`,
      status: 'DOWN',
      latencyMs: Date.now() - started,
      error: err.message,
    };
  }
}

async function closeAllPools() {
  for (const pool of pools.values()) {
    await pool.end().catch(() => {});
  }
  pools.clear();
}

module.exports = {
  getPool,
  queryShard,
  withShardTransaction,
  pingShard,
  closeAllPools,
};
