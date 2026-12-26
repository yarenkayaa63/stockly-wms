/**
 * Stockly WMS - Ürün Yönetimi Modülü
 */
(function () {
  'use strict';

  const {
    escapeHtml,
    formatNumber,
    formatCurrency,
    getStockBadge,
    getQueryParam,
    exportCsv,
    toast,
    confirm,
    refreshSidebarBadge
  } = StocklyUI;

  const state = {
    query: '',
    category: '',
    status: '',
    warehouseId: '',
    sortKey: 'sku',
    sortDir: 'asc'
  };

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }

  function populateDropdowns() {
    const categories = StocklyDB.getCategories();
    const warehouses = StocklyDB.getWarehouses();

    const filterCat = document.getElementById('filter-product-cat');
    if (filterCat) {
      const current = filterCat.value;
      filterCat.innerHTML =
        '<option value="">Tüm Kategoriler</option>' +
        categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      filterCat.value = current;
    }

    const filterWh = document.getElementById('filter-product-wh');
    if (filterWh) {
      const current = filterWh.value;
      filterWh.innerHTML =
        '<option value="">Tüm Depolar</option>' +
        warehouses
          .map((w) => `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)} (${escapeHtml(w.code)})</option>`)
          .join('');
      filterWh.value = current;
    }

    const formCat = document.getElementById('prd-category');
    if (formCat) {
      formCat.innerHTML =
        categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('') +
        '<option value="__custom__">+ Yeni Kategori Tanımla...</option>';
    }

    const formUnit = document.getElementById('prd-unit');
    if (formUnit) {
      formUnit.innerHTML = StocklyDB.UNITS.map(
        (u) => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`
      ).join('');
    }
  }

  function renderKpis(products) {
    const el = document.getElementById('products-kpis');
    if (!el) return;

    const totalCount = products.length;
    const criticalCount = products.filter((p) => p.stockStatus === 'critical').length;
    const outCount = products.filter((p) => p.stockStatus === 'out').length;
    const totalValue = products.reduce((s, p) => s + p.totalValue, 0);

    el.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Kayıtlı Ürün Kartı</span></div>
        <div class="kpi-value">${formatNumber(totalCount)}</div>
        <div class="kpi-sub">Benzersiz SKU tanımı</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Kritik Seviyedeki Ürünler</span></div>
        <div class="kpi-value" style="color:var(--warning-text);">${formatNumber(criticalCount)}</div>
        <div class="kpi-sub">Min. stok altına inenler</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Stoku Tükenenler</span></div>
        <div class="kpi-value" style="color:var(--danger-text);">${formatNumber(outCount)}</div>
        <div class="kpi-sub">Acil mal kabul bekleyen</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Toplam Envanter Değeri</span></div>
        <div class="kpi-value">${formatCurrency(totalValue)}</div>
        <div class="kpi-sub">Tüm depolar toplamı</div>
      </div>
    `;
  }

  function getFilteredProducts() {
    const all = StocklyDB.getProducts();
    const q = state.query.trim().toLowerCase();

    return all.filter((p) => {
      if (q) {
        const hay = `${p.sku} ${p.barcode || ''} ${p.name} ${p.description || ''} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (state.category && p.category !== state.category) return false;
      if (state.status === 'normal' && p.stockStatus !== 'normal') return false;
      if (state.status === 'critical' && p.stockStatus !== 'critical') return false;
      if (state.status === 'out' && p.stockStatus !== 'out') return false;
      if (state.status === 'critical_all' && p.stockStatus === 'normal') return false;
      if (state.warehouseId) {
        const whQty = p.warehouseStockMap[state.warehouseId] || 0;
        if (whQty <= 0) return false;
      }
      return true;
    });
  }

  function sortProducts(list) {
    const dir = state.sortDir === 'desc' ? -1 : 1;
    const key = state.sortKey;
    return list.slice().sort((a, b) => {
      let va = a[key];
      let vb = b[key];
      if (key === 'totalStock' && state.warehouseId) {
        va = a.warehouseStockMap[state.warehouseId] || 0;
        vb = b.warehouseStockMap[state.warehouseId] || 0;
      }
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * dir;
      }
      return String(va || '').localeCompare(String(vb || ''), 'tr') * dir;
    });
  }

  function renderTable() {
    const allProducts = StocklyDB.getProducts();
    renderKpis(allProducts);

    const filtered = sortProducts(getFilteredProducts());
    const tbody = document.getElementById('products-table-body');
    const countEl = document.getElementById('products-count-label');
    const stockColHeader = document.getElementById('th-stock-col');

    if (stockColHeader) {
      if (state.warehouseId) {
        const wh = StocklyDB.getWarehouseById(state.warehouseId);
        stockColHeader.textContent = wh ? `${wh.code} Stoğu` : 'Depo Stoğu';
      } else {
        stockColHeader.textContent = 'Toplam Stok';
      }
    }

    if (countEl) {
      countEl.textContent = `${filtered.length} / ${allProducts.length} ürün listeleniyor`;
    }

    if (!tbody) return;

    if (!filtered.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8">
            <div class="empty-state">
              <p class="empty-state-title">Kriterlere uygun ürün bulunamadı</p>
              <span class="small">Arama terimini değiştirin veya filtreleri temizleyin.</span>
            </div>
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((p) => {
        const shownQty = state.warehouseId
          ? p.warehouseStockMap[state.warehouseId] || 0
          : p.totalStock;
        const whCount = Object.keys(p.warehouseStockMap).length;

        return `
          <tr>
            <td>
              <div class="mono fw-700">${escapeHtml(p.sku)}</div>
              <div class="mono muted">${escapeHtml(p.barcode || 'Barkodsuz')}</div>
            </td>
            <td>
              <div class="fw-600">${escapeHtml(p.name)}</div>
              <div class="small muted">${escapeHtml(p.description || '-')}</div>
            </td>
            <td><span class="badge badge-neutral">${escapeHtml(p.category)}</span></td>
            <td class="text-right">${formatCurrency(p.unitPrice)}</td>
            <td class="text-right">
              <div class="fw-700">${formatNumber(shownQty)} ${escapeHtml(p.unit)}</div>
              ${
                !state.warehouseId
                  ? `<div class="small muted">${whCount} depoda</div>`
                  : `<div class="small muted">Genel: ${formatNumber(p.totalStock)}</div>`
              }
            </td>
            <td class="text-right muted">${formatNumber(p.minStock)} ${escapeHtml(p.unit)}</td>
            <td>${getStockBadge(p)}</td>
            <td class="text-right">
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="detail" data-id="${escapeHtml(p.id)}">Dağılım</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${escapeHtml(p.id)}">Düzenle</button>
                <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="${escapeHtml(p.id)}">Sil</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function openCreateModal() {
    populateDropdowns();
    document.getElementById('product-modal-title').textContent = 'Yeni Ürün Kartı Oluştur';
    document.getElementById('prd-id').value = '';
    document.getElementById('prd-sku').value = '';
    document.getElementById('prd-barcode').value = '';
    document.getElementById('prd-name').value = '';
    document.getElementById('prd-category').selectedIndex = 0;
    document.getElementById('prd-custom-cat-wrap').style.display = 'none';
    document.getElementById('prd-custom-cat').value = '';
    document.getElementById('prd-unit').value = 'Adet';
    document.getElementById('prd-price').value = '0';
    document.getElementById('prd-min-stock').value = '10';
    document.getElementById('prd-desc').value = '';
    openModal('product-form-modal');
  }

  function openEditModal(productId) {
    const product = StocklyDB.getProductById(productId);
    if (!product) {
      toast('Ürün bulunamadı.', 'error');
      return;
    }
    populateDropdowns();
    document.getElementById('product-modal-title').textContent = `Ürün Düzenle — ${product.sku}`;
    document.getElementById('prd-id').value = product.id;
    document.getElementById('prd-sku').value = product.sku;
    document.getElementById('prd-barcode').value = product.barcode || '';
    document.getElementById('prd-name').value = product.name;
    document.getElementById('prd-category').value = product.category;
    document.getElementById('prd-custom-cat-wrap').style.display = 'none';
    document.getElementById('prd-custom-cat').value = '';
    document.getElementById('prd-unit').value = product.unit;
    document.getElementById('prd-price').value = product.unitPrice;
    document.getElementById('prd-min-stock').value = product.minStock;
    document.getElementById('prd-desc').value = product.description || '';
    openModal('product-form-modal');
  }

  function buildBarcodeSvg(code) {
    const text = String(code || 'STOCKLY');
    const bars = [];
    let x = 6;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      for (let b = 0; b < 4; b++) {
        const w = ((ch >> b) & 1) ? 2.5 : 1.3;
        bars.push(`<rect x="${x.toFixed(1)}" y="4" width="${w}" height="32" fill="#1e2420"/>`);
        x += w + 1.6;
      }
    }
    const width = Math.max(140, Math.ceil(x + 6));
    return `<svg viewBox="0 0 ${width} 40" width="${width}" height="40" aria-hidden="true">${bars.join('')}</svg>`;
  }

  function openDetailModal(productId) {
    const product = StocklyDB.getProductById(productId);
    if (!product) return;

    const breakdown = StocklyDB.getInventoryBreakdown({ productId });
    document.getElementById('detail-modal-title').textContent = `${product.sku} — ${product.name}`;
    document.getElementById('detail-inbound-link').href = `operations.html?type=inbound&productId=${encodeURIComponent(product.id)}`;

    const body = document.getElementById('product-detail-body');
    const breakdownHtml = breakdown.length
      ? `
        <div class="table-responsive mt-12">
          <table class="data-table">
            <thead>
              <tr>
                <th>Depo</th>
                <th>Lokasyon / Raf</th>
                <th class="text-right">Miktar</th>
                <th class="text-right">Stok Değeri</th>
                <th class="text-right">Hızlı İşlem</th>
              </tr>
            </thead>
            <tbody>
              ${breakdown
                .map(
                  (row) => `
                  <tr>
                    <td>
                      <div class="fw-600">${escapeHtml(row.warehouseName)}</div>
                      <div class="mono muted">${escapeHtml(row.warehouseCode)}</div>
                    </td>
                    <td><span class="badge badge-neutral mono">${escapeHtml(row.locationCode)}</span></td>
                    <td class="text-right fw-700">${formatNumber(row.quantity)} ${escapeHtml(row.unit)}</td>
                    <td class="text-right">${formatCurrency(row.totalValue)}</td>
                    <td class="text-right">
                      <div class="table-actions">
                        <a href="operations.html?type=outbound&productId=${encodeURIComponent(product.id)}&warehouseId=${encodeURIComponent(row.warehouseId)}&locationId=${encodeURIComponent(row.locationId)}" class="btn btn-secondary btn-sm">Çıkış</a>
                        <a href="operations.html?type=transfer&productId=${encodeURIComponent(product.id)}&warehouseId=${encodeURIComponent(row.warehouseId)}&locationId=${encodeURIComponent(row.locationId)}" class="btn btn-secondary btn-sm">Transfer</a>
                      </div>
                    </td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      : '<div class="empty-state" style="padding:20px;">Bu ürün için hiçbir depoda aktif stok bulunmuyor.</div>';

    body.innerHTML = `
      <div class="wh-metrics" style="grid-template-columns: repeat(4, 1fr); margin-bottom:14px;">
        <div>
          <div class="wh-metric-label">Toplam Stok</div>
          <div class="wh-metric-val">${formatNumber(product.totalStock)} ${escapeHtml(product.unit)}</div>
        </div>
        <div>
          <div class="wh-metric-label">Minimum Stok</div>
          <div class="wh-metric-val">${formatNumber(product.minStock)} ${escapeHtml(product.unit)}</div>
        </div>
        <div>
          <div class="wh-metric-label">Birim Fiyat</div>
          <div class="wh-metric-val">${formatCurrency(product.unitPrice)}</div>
        </div>
        <div>
          <div class="wh-metric-label">Toplam Değer</div>
          <div class="wh-metric-val">${formatCurrency(product.totalValue)}</div>
        </div>
      </div>
      <div class="small muted">
        <strong>Barkod:</strong> <span class="mono">${escapeHtml(product.barcode || '-')}</span> •
        <strong>Kategori:</strong> ${escapeHtml(product.category)} •
        <strong>Durum:</strong> ${getStockBadge(product)}
      </div>
      ${product.description ? `<p class="small" style="margin:8px 0 0; color:var(--text-secondary);">${escapeHtml(product.description)}</p>` : ''}
      <div style="margin-top:12px; padding:10px 14px; border:1px dashed var(--border-strong); border-radius:var(--radius-sm); display:flex; align-items:center; justify-content:space-between; gap:12px; background:#fafbf9;">
        <div>
          <div class="small muted">Raf & Barkod Etiketi</div>
          <div class="mono fw-700">${escapeHtml(product.sku)}</div>
          <div class="mono small muted">${escapeHtml(product.barcode || 'Barkod tanımlı değil')}</div>
        </div>
        <div style="text-align:center;">
          ${buildBarcodeSvg(product.barcode || product.sku)}
        </div>
      </div>
      <div class="divider"></div>
      <h4 style="margin:0 0 8px; font-size:13.5px;">Depo ve Lokasyon Bazlı Stok Dağılımı</h4>
      ${breakdownHtml}
    `;

    openModal('product-detail-modal');
  }

  async function handleDeleteProduct(productId) {
    const product = StocklyDB.getProductById(productId);
    if (!product) return;

    if (product.totalStock > 0) {
      toast(
        `"${product.name}" ürününde ${formatNumber(product.totalStock)} ${product.unit} aktif stok bulunduğu için silinemez.`,
        'error',
        4500
      );
      return;
    }

    const ok = await confirm(
      'Ürünü Sil',
      `"${product.sku} - ${product.name}" ürün kartını silmek istediğinizden emin misiniz?`,
      'Ürünü Sil',
      true
    );
    if (!ok) return;

    try {
      StocklyDB.deleteProduct(productId);
      toast('Ürün kartı silindi.', 'success');
      renderTable();
      refreshSidebarBadge();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function generateEan13() {
    const base = '869' + String(Math.floor(100000000 + Math.random() * 899999999));
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(base[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return base + String(check);
  }

  function exportFilteredProducts() {
    const filtered = getFilteredProducts();
    if (!filtered.length) {
      toast('Dışa aktarılacak ürün bulunamadı.', 'warning');
      return;
    }
    const warehouses = StocklyDB.getWarehouses();
    const headers = ['SKU', 'Barkod', 'Ürün Adı', 'Kategori', 'Birim', 'Birim Fiyat (TL)', 'Toplam Stok', 'Min. Stok', 'Toplam Değer (TL)', 'Durum', 'Depo Dağılımı'];
    const rows = filtered.map((p) => {
      const dist = Object.entries(p.warehouseStockMap)
        .map(([wId, qty]) => {
          const w = warehouses.find((wh) => wh.id === wId);
          return `${w ? w.code : wId}: ${qty}`;
        })
        .join(' | ');
      return [
        p.sku,
        p.barcode || '',
        p.name,
        p.category,
        p.unit,
        p.unitPrice,
        p.totalStock,
        p.minStock,
        p.totalValue,
        p.stockStatus === 'out' ? 'Tükendi' : p.stockStatus === 'critical' ? 'Kritik' : 'Normal',
        dist
      ];
    });
    exportCsv(`stockly-urun-listesi-${StocklyUtils.formatLocalDateKey(new Date())}.csv`, headers, rows);
    toast('Ürün listesi CSV olarak indirildi.', 'success');
  }

  function bindEvents() {
    document.getElementById('btn-new-product').addEventListener('click', openCreateModal);
    document.getElementById('btn-export-products').addEventListener('click', exportFilteredProducts);
    document.getElementById('btn-print-label').addEventListener('click', () => window.print());

    const thead = document.getElementById('products-thead');
    if (thead) {
      thead.addEventListener('click', (e) => {
        const th = e.target.closest('th[data-sort]');
        if (!th) return;
        const key = th.getAttribute('data-sort');
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = key;
          state.sortDir = 'asc';
        }
        renderTable();
      });
    }

    document.getElementById('btn-gen-barcode').addEventListener('click', () => {
      document.getElementById('prd-barcode').value = generateEan13();
    });

    document.getElementById('prd-category').addEventListener('change', (e) => {
      const wrap = document.getElementById('prd-custom-cat-wrap');
      const customInput = document.getElementById('prd-custom-cat');
      if (e.target.value === '__custom__') {
        wrap.style.display = 'flex';
        customInput.required = true;
      } else {
        wrap.style.display = 'none';
        customInput.required = false;
      }
    });

    document.getElementById('product-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('prd-id').value;
      const catSelect = document.getElementById('prd-category').value;
      const category =
        catSelect === '__custom__'
          ? document.getElementById('prd-custom-cat').value.trim()
          : catSelect;

      const payload = {
        sku: document.getElementById('prd-sku').value,
        barcode: document.getElementById('prd-barcode').value,
        name: document.getElementById('prd-name').value,
        category,
        unit: document.getElementById('prd-unit').value,
        unitPrice: document.getElementById('prd-price').value,
        minStock: document.getElementById('prd-min-stock').value,
        description: document.getElementById('prd-desc').value
      };

      try {
        if (id) {
          StocklyDB.updateProduct(id, payload);
          toast('Ürün kartı güncellendi.', 'success');
        } else {
          StocklyDB.createProduct(payload);
          toast('Yeni ürün kartı oluşturuldu.', 'success');
        }
        closeModal('product-form-modal');
        populateDropdowns();
        renderTable();
        refreshSidebarBadge();
      } catch (err) {
        toast(err.message, 'error', 4800);
      }
    });

    // Tablo aksiyonları
    document.getElementById('products-table-body').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');
      if (action === 'detail') openDetailModal(id);
      else if (action === 'edit') openEditModal(id);
      else if (action === 'delete') handleDeleteProduct(id);
    });

    // Filtreler
    const qInput = document.getElementById('filter-product-q');
    const catInput = document.getElementById('filter-product-cat');
    const statusInput = document.getElementById('filter-product-status');
    const whInput = document.getElementById('filter-product-wh');

    qInput.addEventListener('input', () => {
      state.query = qInput.value;
      renderTable();
    });
    catInput.addEventListener('change', () => {
      state.category = catInput.value;
      renderTable();
    });
    statusInput.addEventListener('change', () => {
      state.status = statusInput.value;
      renderTable();
    });
    whInput.addEventListener('change', () => {
      state.warehouseId = whInput.value;
      renderTable();
    });

    document.getElementById('btn-clear-product-filters').addEventListener('click', () => {
      state.query = '';
      state.category = '';
      state.status = '';
      state.warehouseId = '';
      qInput.value = '';
      catInput.value = '';
      statusInput.value = '';
      whInput.value = '';
      renderTable();
    });

    // Modal kapatma
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeModal(btn.getAttribute('data-close-modal'));
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('open');
      });
    });
  }

  function applyUrlParams() {
    const q = getQueryParam('q');
    const status = getQueryParam('status');
    if (q) {
      state.query = q;
      document.getElementById('filter-product-q').value = q;
    }
    if (status) {
      state.status = status === 'critical' ? 'critical_all' : status;
      document.getElementById('filter-product-status').value = state.status;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    StocklyUI.initShell({
      activeNav: 'products',
      title: 'Ürün Yönetimi',
      subtitle: 'SKU, barkod, kategori, birim ve minimum stok tanımları',
      onDataReset: () => {
        populateDropdowns();
        renderTable();
      }
    });
    populateDropdowns();
    applyUrlParams();
    bindEvents();
    renderTable();
  });
})();
