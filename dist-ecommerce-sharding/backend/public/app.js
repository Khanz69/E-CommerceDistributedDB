const $ = (id) => document.getElementById(id);
const fmtRp = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

function showMeta(el, text, variant = '') {
  el.textContent = text;
  el.className = 'meta-box show' + (variant ? ' ' + variant : '');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  let body = null;
  try {
    body = await res.json();
  } catch (_) {
    body = null;
  }
  return { ok: res.ok, status: res.status, headers: res.headers, body };
}

// Tabs
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $('tab-' + btn.dataset.tab).classList.add('active');
  });
});

async function loadCluster() {
  const { ok, body } = await apiFetch('/cluster/topology');
  if (!ok || !body) {
    $('clusterBadge').textContent = 'Cluster Error';
    $('clusterBadge').className = 'pill pill-down';
    return;
  }

  const activeShards = body.shards.filter((s) => s.active);
  const upActive = activeShards.filter((s) => s.status === 'UP').length;
  const badge = $('clusterBadge');
  badge.textContent = `${upActive}/${activeShards.length} Shard Aktif UP`;
  badge.className =
    upActive === activeShards.length
      ? 'pill pill-up'
      : upActive > 0
      ? 'pill pill-warn'
      : 'pill pill-down';

  $('topologyNote').textContent = `Rule: ${body.routingRule} • Primary Inventory: ${body.inventoryShard}`;

  $('shardGrid').innerHTML = body.shards
    .map((s) => {
      const statusCls = s.status === 'UP' ? 'pill-up' : 'pill-down';
      const roleTags = [];
      if (s.active) roleTags.push('Active');
      else roleTags.push('Inactive');
      if (s.isInventoryPrimary) roleTags.push('Inventory Primary');
      return `
        <div class="shard-card ${s.active ? '' : 'inactive'}">
          <div class="shard-title">
            <span>${s.shard}</span>
            <span class="pill ${statusCls}">${s.status} (${s.latencyMs}ms)</span>
          </div>
          <div class="muted small">${s.host}</div>
          <div class="muted small">${roleTags.join(' • ')}</div>
          ${s.error ? `<div class="small" style="color:#b42318;margin-top:4px;">${s.error}</div>` : ''}
        </div>`;
    })
    .join('');
}

async function lookupCustomer() {
  const id = Number($('lookupId').value);
  const { ok, status, body } = await apiFetch(`/customers/${id}?includeOrders=true`);
  if (!ok) {
    showMeta(
      $('lookupMeta'),
      `HTTP ${status} • Target shard: ${body?.meta?.targetShard || body?.meta?.queriedShards?.join(',') || '-'} • ${body?.error || 'Gagal'}`,
      'error'
    );
    $('lookupResult').textContent = JSON.stringify(body, null, 2);
    return;
  }
  showMeta(
    $('lookupMeta'),
    `Strategy: ${body.meta.strategy} • Shard dikueri: ${body.meta.queriedShards.join(', ')} • Latensi: ${body.meta.latencyMs} ms`
  );
  $('lookupResult').textContent = JSON.stringify(body.data, null, 2);
}

async function loadCustomers() {
  const mode = $('custScatterMode').value;
  const { ok, status, body } = await apiFetch(`/customers?mode=${mode}`);
  const tbody = $('custTableBody');

  if (!ok) {
    showMeta($('custMeta'), `HTTP ${status} (${body?.meta?.capChoice || 'CP'}) — ${body?.error}`, 'error');
    tbody.innerHTML = '<tr><td colspan="6" class="muted center">Scatter-gather ditolak karena mode strict.</td></tr>';
    return;
  }

  const m = body.meta;
  const warn = m.partial ? 'warn' : '';
  const failText = m.failedShards?.length
    ? ` | Gagal: ${m.failedShards.map((f) => f.shard).join(', ')}`
    : '';
  showMeta(
    $('custMeta'),
    `Mode: ${m.mode} (${m.capChoice}) • Total: ${m.totalCount} • Shard UP: ${m.queriedShards.join(', ')}${failText} • Latensi: ${m.latencyMs} ms`,
    warn
  );

  tbody.innerHTML = body.data
    .map(
      (c) => `
      <tr>
        <td>${c.customer_id}</td>
        <td>${c.full_name}</td>
        <td>${c.email}</td>
        <td>${c.city}</td>
        <td>${c.segment}</td>
        <td><span class="pill pill-shard">${c._shard}</span></td>
      </tr>`
    )
    .join('');
}

async function loadProducts() {
  const { ok, status, body } = await apiFetch('/products');
  const tbody = $('prodTableBody');
  if (!ok) {
    showMeta($('prodMeta'), `HTTP ${status} — ${body?.error}`, 'error');
    return;
  }
  const m = body.meta;
  const failTxt = m.failedAttempts?.length
    ? ` | Failover dari: ${m.failedAttempts.map((f) => f.shard).join(', ')}`
    : '';
  showMeta(
    $('prodMeta'),
    `Strategy: ${m.strategy} (${m.capChoice}) • Dilayani oleh: ${m.servedByShard}${failTxt} • Latensi: ${m.latencyMs} ms`,
    m.failedAttempts?.length ? 'warn' : ''
  );
  tbody.innerHTML = body.data
    .map(
      (p) => `
      <tr>
        <td>${p.product_id}</td>
        <td><code>${p.sku}</code></td>
        <td>${p.name}</td>
        <td>${p.category}</td>
        <td>${fmtRp(p.price)}</td>
        <td>${p.stock}</td>
        <td>v${p.version}</td>
      </tr>`
    )
    .join('');
}

async function loadAnalytics() {
  const mode = $('aggMode').value;
  const { ok, status, body } = await apiFetch(`/analytics/summary?mode=${mode}`);
  if (!ok) {
    showMeta($('aggMeta'), `HTTP ${status} (${body?.meta?.capChoice || 'CP'}) — ${body?.error}`, 'error');
    $('kpiGrid').innerHTML = '';
    $('aggShardBody').innerHTML = '';
    $('aggCityBody').innerHTML = '';
    return;
  }

  const m = body.meta;
  const d = body.data;
  showMeta(
    $('aggMeta'),
    `Mode: ${m.mode} (${m.capChoice}) • Shard: ${m.queriedShards.join(', ')}${m.partial ? ' (PARSIAL!)' : ''} • Latensi: ${m.latencyMs} ms`,
    m.partial ? 'warn' : ''
  );

  $('kpiGrid').innerHTML = `
    <div class="kpi"><div class="kpi-label">Total Pelanggan</div><div class="kpi-val">${d.totalCustomers}</div></div>
    <div class="kpi"><div class="kpi-label">Total Order</div><div class="kpi-val">${d.totalOrders}</div></div>
    <div class="kpi"><div class="kpi-label">Total Omzet Global</div><div class="kpi-val">${fmtRp(d.totalRevenue)}</div></div>
    <div class="kpi"><div class="kpi-label">Rata-rata Nilai Order</div><div class="kpi-val">${fmtRp(d.averageOrderValue)}</div></div>
    <div class="kpi"><div class="kpi-label">Total Unit Terjual</div><div class="kpi-val">${d.totalUnits}</div></div>
  `;

  $('aggShardBody').innerHTML = d.perShard
    .map(
      (s) => `
      <tr>
        <td>${s.shard}</td>
        <td><span class="pill ${s.status === 'UP' ? 'pill-up' : 'pill-down'}">${s.status}</span></td>
        <td>${s.customers ?? '-'}</td>
        <td>${s.orders ?? '-'}</td>
        <td>${s.unitsSold ?? '-'}</td>
        <td>${s.revenue !== undefined ? fmtRp(s.revenue) : '-'}</td>
      </tr>`
    )
    .join('');

  $('aggCityBody').innerHTML = d.revenueByCity
    .map(
      (c) => `
      <tr>
        <td>${c.city}</td>
        <td>${c.orderCount}</td>
        <td>${fmtRp(c.revenue)}</td>
      </tr>`
    )
    .join('');
}

async function loadSagas() {
  const { ok, body } = await apiFetch('/sagas?limit=25');
  const tbody = $('sagaLogBody');
  if (!ok || !body?.data?.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="muted center">Belum ada transaksi Saga tercatat.</td></tr>';
    return;
  }
  tbody.innerHTML = body.data
    .map((s) => {
      const cls =
        s.status === 'COMPLETED'
          ? 'pill-up'
          : s.status.includes('LAG') || s.status === 'COMPENSATED'
          ? 'pill-warn'
          : 'pill-down';
      return `
        <tr>
          <td><code>${s.sagaId}</code></td>
          <td><span class="pill ${cls}">${s.status}</span></td>
          <td>#${s.customerId} → ${s.orderShard}</td>
          <td>Prod #${s.productId} (x${s.quantity})</td>
          <td>${s.inventoryShard}</td>
          <td class="small">${s.errorMessage || 'OK'}</td>
        </tr>`;
    })
    .join('');
}

$('btnRefreshAll').addEventListener('click', loadCluster);
$('btnReconcile').addEventListener('click', async () => {
  const { ok, body } = await apiFetch('/admin/reconcile-products', { method: 'POST' });
  alert(ok ? 'Rekonsiliasi selesai:\n' + JSON.stringify(body, null, 2) : 'Gagal: ' + body?.error);
  loadProducts();
});
$('btnLookupCustomer').addEventListener('click', lookupCustomer);
$('btnLoadCustomers').addEventListener('click', loadCustomers);
$('btnLoadProducts').addEventListener('click', loadProducts);
$('btnLoadAnalytics').addEventListener('click', loadAnalytics);
$('btnLoadSagas').addEventListener('click', loadSagas);

$('formCreateCustomer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    customerId: Number($('newCustId').value),
    fullName: $('newCustName').value,
    email: $('newCustEmail').value,
    city: $('newCustCity').value,
    segment: $('newCustSegment').value,
  };
  const { ok, status, body } = await apiFetch('/customers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!ok) {
    showMeta($('createCustResult'), `HTTP ${status} — ${body?.error}`, 'error');
    return;
  }
  showMeta(
    $('createCustResult'),
    `Berhasil disimpan di ${body.meta.targetShard} (${body.meta.routingFormula})`
  );
  $('newCustId').value = payload.customerId + 1;
});

$('formCreateOrder').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    customerId: Number($('orderCustId').value),
    productId: Number($('orderProdId').value),
    quantity: Number($('orderQty').value),
    forceFail: $('orderForceFail').checked,
  };
  const { ok, status, body } = await apiFetch('/orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  if (!ok) {
    const sagaStatus = body?.saga?.status || 'FAILED';
    showMeta(
      $('sagaMeta'),
      `HTTP ${status} • Status Saga: ${sagaStatus} • ${body?.error}`,
      sagaStatus === 'COMPENSATED' ? 'warn' : 'error'
    );
  } else {
    const cross = body.meta.crossShard ? 'Lintas Shard' : 'Same Shard';
    showMeta(
      $('sagaMeta'),
      `HTTP ${status} • ${body.saga.status} (${cross}: ${body.meta.inventoryShard} → ${body.meta.orderShard})`,
      body.saga.status === 'COMPLETED' ? '' : 'warn'
    );
  }
  $('sagaResult').textContent = JSON.stringify(body, null, 2);
  loadSagas();
});

// Init
loadCluster();
lookupCustomer();
