/**
 * Stockly WMS - Raporlama ve Excel (CSV) Dışa Aktarım Modülü
 */
(function () {
  'use strict';

  const {
    escapeHtml,
    formatNumber,
    formatCurrency,
    formatPercent,
    formatDateTime,
    getStockBadge,
    getMovementBadge,
    exportCsv,
    toast
  } = StocklyUI;

  let activeReport = 'warehouse'; // 'warehouse' | 'product' | 'critical' | 'movements'
  let lastExportPayload = { filename: 'rapor.csv', headers: [], rows: [] };

  function populateFilters() {
    const warehouses = StocklyDB.getWarehouses();
    const categories = StocklyDB.getCategories();

    const whSel = document.getElementById('rep-wh');
    const prevWh = whSel.value;
    whSel.innerHTML =
      '<option value="">Tüm Depolar</option>' +
      warehouses
        .map((w) => `<option value="${escapeHtml(w.id)}">${escapeHtml(w.code)} — ${escapeHtml(w.name)}</option>`)
        .join('');
    whSel.value = prevWh;

    const catSel = document.getElementById('rep-cat');
    const prevCat = catSel.value;
    catSel.innerHTML =
      '<option value="">Tüm Kategoriler</option>' +
      categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    catSel.value = prevCat;
  }

  function applyDatePreset(preset) {
    const fromEl = document.getElementById('rep-from');
    const toEl = document.getElementById('rep-to');
    const today = new Date();
    const toKey = StocklyUtils.formatLocalDateKey(today);

    if (preset === 'all') {
      fromEl.value = '';
      toEl.value = '';
    } else if (preset === 'today') {
      fromEl.value = toKey;
      toEl.value = toKey;
    } else if (preset === '7d') {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      fromEl.value = StocklyUtils.formatLocalDateKey(d);
      toEl.value = toKey;
    } else if (preset === '30d') {
      const d = new Date();
      d.setDate(d.getDate() - 29);
      fromEl.value = StocklyUtils.formatLocalDateKey(d);
      toEl.value = toKey;
    }
    renderReport();
  }

  function updateFilterVisibility() {
    const isMov = activeReport === 'movements';
    const isWh = activeReport === 'warehouse';

    document.getElementById('rep-cat-wrap').style.display = isMov || isWh ? 'none' : 'flex';
    document.getElementById('rep-type-wrap').style.display = isMov ? 'flex' : 'none';

    document.querySelectorAll('#report-tabs .tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-report') === activeReport);
    });
  }

  function getPeriodMovementStats(dateFrom, dateTo, warehouseId) {
    const movs = StocklyDB.getMovements({ dateFrom, dateTo, warehouseId });
    const byWh = {};
    const byPrd = {};

    movs.forEach((m) => {
      if (!byWh[m.warehouseId]) byWh[m.warehouseId] = { inQty: 0, outQty: 0, ops: 0 };
      if (!byPrd[m.productId]) byPrd[m.productId] = { inQty: 0, outQty: 0, ops: 0 };

      byWh[m.warehouseId].ops += 1;
      byPrd[m.productId].ops += 1;

      if (m.type === 'inbound') {
        byWh[m.warehouseId].inQty += m.quantity;
        byPrd[m.productId].inQty += m.quantity;
      } else if (m.type === 'outbound') {
        byWh[m.warehouseId].outQty += m.quantity;
        byPrd[m.productId].outQty += m.quantity;
      } else if (m.type === 'transfer') {
        byWh[m.warehouseId].outQty += m.quantity;
        if (m.targetWarehouseId) {
          if (!byWh[m.targetWarehouseId]) byWh[m.targetWarehouseId] = { inQty: 0, outQty: 0, ops: 0 };
          byWh[m.targetWarehouseId].inQty += m.quantity;
          byWh[m.targetWarehouseId].ops += 1;
        }
      } else if (m.type === 'count' || m.type === 'adjustment') {
        if (m.delta > 0) {
          byWh[m.warehouseId].inQty += m.delta;
          byPrd[m.productId].inQty += m.delta;
        } else if (m.delta < 0) {
          byWh[m.warehouseId].outQty += Math.abs(m.delta);
          byPrd[m.productId].outQty += Math.abs(m.delta);
        }
      }
    });

    return { byWh, byPrd, totalOps: movs.length };
  }

  function renderWarehouseReport(whId, dateFrom, dateTo) {
    const warehouses = StocklyDB.getWarehouses().filter((w) => !whId || w.id === whId);
    const period = getPeriodMovementStats(dateFrom, dateTo, whId);

    const totalCap = warehouses.reduce((s, w) => s + w.capacity, 0);
    const totalStock = warehouses.reduce((s, w) => s + w.totalStock, 0);
    const totalVal = warehouses.reduce((s, w) => s + w.totalValue, 0);
    const avgOcc = totalCap > 0 ? (totalStock / totalCap) * 100 : 0;

    document.getElementById('report-kpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Raporlanan Depo</div><div class="kpi-value">${formatNumber(warehouses.length)}</div><div class="kpi-sub">Aktif & tanımlı depo</div></div>
      <div class="kpi-card"><div class="kpi-label">Toplam Stok Miktarı</div><div class="kpi-value">${formatNumber(totalStock)}</div><div class="kpi-sub">Kapasite: ${formatNumber(totalCap)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Ortalama Doluluk</div><div class="kpi-value">${formatPercent(avgOcc)}</div><div class="kpi-sub">Seçili dönem işlem: ${formatNumber(period.totalOps)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Toplam Stok Değeri</div><div class="kpi-value">${formatCurrency(totalVal)}</div><div class="kpi-sub">Maliyet bazlı envanter</div></div>
    `;

    document.getElementById('report-table-title').textContent = 'Depo Bazlı Stok ve Kapasite Raporu';
    document.getElementById('report-table-subtitle').textContent =
      dateFrom || dateTo
        ? `Tarih aralığı (${dateFrom || 'Başlangıç'} - ${dateTo || 'Bugün'}) giriş/çıkış hareketleri dahil`
        : 'Tüm zamanlar ve anlık depo envanter özeti';

    document.getElementById('report-thead').innerHTML = `
      <tr>
        <th>Depo Kodu / Adı</th>
        <th>Durum</th>
        <th class="text-right">Kapasite</th>
        <th class="text-right">Mevcut Stok</th>
        <th class="text-right">Doluluk</th>
        <th class="text-right">Ürün Çeşidi</th>
        <th class="text-right">Dönem Giriş / Çıkış</th>
        <th class="text-right">Toplam Değer</th>
      </tr>
    `;

    document.getElementById('report-tbody').innerHTML = warehouses
      .map((w) => {
        const pStats = period.byWh[w.id] || { inQty: 0, outQty: 0 };
        return `
          <tr>
            <td>
              <div class="fw-600">${escapeHtml(w.name)}</div>
              <div class="mono muted">${escapeHtml(w.code)} • ${escapeHtml(w.manager)}</div>
            </td>
            <td>${w.status === 'active' ? '<span class="badge badge-success">Aktif</span>' : '<span class="badge badge-warning">Bakımda</span>'}</td>
            <td class="text-right">${formatNumber(w.capacity)}</td>
            <td class="text-right fw-700">${formatNumber(w.totalStock)}</td>
            <td class="text-right fw-600">${formatPercent(w.occupancyRate)}</td>
            <td class="text-right">${formatNumber(w.uniqueProducts)}</td>
            <td class="text-right small">
              <span style="color:var(--success-text);">+${formatNumber(pStats.inQty)}</span> /
              <span style="color:var(--danger-text);">-${formatNumber(pStats.outQty)}</span>
            </td>
            <td class="text-right fw-700">${formatCurrency(w.totalValue)}</td>
          </tr>
        `;
      })
      .join('');

    lastExportPayload = {
      filename: `stockly-depo-stok-raporu-${StocklyUtils.formatLocalDateKey(new Date())}.csv`,
      headers: ['Depo Kodu', 'Depo Adı', 'Sorumlu', 'Durum', 'Kapasite', 'Mevcut Stok', 'Doluluk (%)', 'Ürün Çeşidi', 'Dönem Giriş', 'Dönem Çıkış', 'Toplam Değer (TL)'],
      rows: warehouses.map((w) => {
        const pStats = period.byWh[w.id] || { inQty: 0, outQty: 0 };
        return [
          w.code,
          w.name,
          w.manager,
          w.status === 'active' ? 'Aktif' : 'Bakımda',
          w.capacity,
          w.totalStock,
          w.occupancyRate.toFixed(1),
          w.uniqueProducts,
          pStats.inQty,
          pStats.outQty,
          w.totalValue
        ];
      })
    };
  }

  function renderProductReport(whId, cat, dateFrom, dateTo) {
    const warehouses = StocklyDB.getWarehouses();
    const period = getPeriodMovementStats(dateFrom, dateTo, whId);
    const products = StocklyDB.getProducts().filter((p) => {
      if (cat && p.category !== cat) return false;
      if (whId && !(p.warehouseStockMap[whId] > 0)) return false;
      return true;
    });

    const totalUnits = products.reduce(
      (s, p) => s + (whId ? p.warehouseStockMap[whId] || 0 : p.totalStock),
      0
    );
    const totalValue = products.reduce(
      (s, p) => s + (whId ? (p.warehouseStockMap[whId] || 0) * p.unitPrice : p.totalValue),
      0
    );
    const critCount = products.filter((p) => p.stockStatus !== 'normal').length;

    document.getElementById('report-kpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Raporlanan Ürün</div><div class="kpi-value">${formatNumber(products.length)}</div><div class="kpi-sub">Filtreye uyan SKU</div></div>
      <div class="kpi-card"><div class="kpi-label">Toplam Stok Miktarı</div><div class="kpi-value">${formatNumber(totalUnits)}</div><div class="kpi-sub">Seçili depo/kapsam</div></div>
      <div class="kpi-card"><div class="kpi-label">Kritik / Tükenen</div><div class="kpi-value" style="color:var(--warning-text);">${formatNumber(critCount)}</div><div class="kpi-sub">Min. seviye kontrolü</div></div>
      <div class="kpi-card"><div class="kpi-label">Toplam Stok Değeri</div><div class="kpi-value">${formatCurrency(totalValue)}</div><div class="kpi-sub">Birim fiyat × miktar</div></div>
    `;

    document.getElementById('report-table-title').textContent = 'Ürün Bazlı Stok Raporu';
    document.getElementById('report-table-subtitle').textContent = `${products.length} ürünün depo dağılımı ve dönem hareket özeti`;

    document.getElementById('report-thead').innerHTML = `
      <tr>
        <th>SKU / Barkod</th>
        <th>Ürün Adı</th>
        <th>Kategori</th>
        <th>Depo Dağılımı</th>
        <th class="text-right">Stok</th>
        <th class="text-right">Dönem Giriş / Çıkış</th>
        <th class="text-right">Toplam Değer</th>
        <th>Durum</th>
      </tr>
    `;

    const tbody = document.getElementById('report-tbody');
    if (!products.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Kriterlere uygun ürün bulunamadı.</td></tr>';
      lastExportPayload = { filename: 'urun-raporu.csv', headers: [], rows: [] };
      return;
    }

    tbody.innerHTML = products
      .map((p) => {
        const qty = whId ? p.warehouseStockMap[whId] || 0 : p.totalStock;
        const val = qty * p.unitPrice;
        const pStats = period.byPrd[p.id] || { inQty: 0, outQty: 0 };
        const distText = Object.entries(p.warehouseStockMap)
          .map(([wId, q]) => {
            const w = warehouses.find((wh) => wh.id === wId);
            return `${w ? w.code : wId}: ${formatNumber(q)}`;
          })
          .join(' | ');

        return `
          <tr>
            <td>
              <div class="mono fw-700">${escapeHtml(p.sku)}</div>
              <div class="mono muted">${escapeHtml(p.barcode || '-')}</div>
            </td>
            <td class="fw-600">${escapeHtml(p.name)}</td>
            <td><span class="badge badge-neutral">${escapeHtml(p.category)}</span></td>
            <td class="small muted">${escapeHtml(distText || 'Stok Yok')}</td>
            <td class="text-right fw-700">${formatNumber(qty)} ${escapeHtml(p.unit)}</td>
            <td class="text-right small">
              <span style="color:var(--success-text);">+${formatNumber(pStats.inQty)}</span> /
              <span style="color:var(--danger-text);">-${formatNumber(pStats.outQty)}</span>
            </td>
            <td class="text-right fw-600">${formatCurrency(val)}</td>
            <td>${getStockBadge(p)}</td>
          </tr>
        `;
      })
      .join('');

    lastExportPayload = {
      filename: `stockly-urun-stok-raporu-${StocklyUtils.formatLocalDateKey(new Date())}.csv`,
      headers: ['SKU', 'Barkod', 'Ürün Adı', 'Kategori', 'Birim', 'Birim Fiyat (TL)', 'Mevcut Stok', 'Min. Stok', 'Toplam Değer (TL)', 'Durum', 'Depo Dağılımı'],
      rows: products.map((p) => {
        const qty = whId ? p.warehouseStockMap[whId] || 0 : p.totalStock;
        const distText = Object.entries(p.warehouseStockMap)
          .map(([wId, q]) => {
            const w = warehouses.find((wh) => wh.id === wId);
            return `${w ? w.code : wId}: ${q}`;
          })
          .join(' | ');
        return [
          p.sku,
          p.barcode || '',
          p.name,
          p.category,
          p.unit,
          p.unitPrice,
          qty,
          p.minStock,
          qty * p.unitPrice,
          p.stockStatus === 'out' ? 'Tükendi' : p.stockStatus === 'critical' ? 'Kritik' : 'Normal',
          distText
        ];
      })
    };
  }

  function renderCriticalReport(whId, cat) {
    const warehouses = StocklyDB.getWarehouses();
    const products = StocklyDB.getProducts()
      .filter((p) => {
        if (p.stockStatus === 'normal') return false;
        if (cat && p.category !== cat) return false;
        if (whId && !(p.warehouseStockMap[whId] > 0) && p.totalStock > 0) return false;
        return true;
      })
      .sort((a, b) => a.totalStock - a.minStock - (b.totalStock - b.minStock));

    const outCount = products.filter((p) => p.stockStatus === 'out').length;
    const totalDeficit = products.reduce((s, p) => s + Math.max(0, p.minStock - p.totalStock), 0);
    const restockCost = products.reduce((s, p) => s + Math.max(0, p.minStock - p.totalStock) * p.unitPrice, 0);

    document.getElementById('report-kpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Kritik Ürün Sayısı</div><div class="kpi-value" style="color:var(--warning-text);">${formatNumber(products.length)}</div><div class="kpi-sub">Acil tedarik incelemesi</div></div>
      <div class="kpi-card"><div class="kpi-label">Stoku Tükenenler</div><div class="kpi-value" style="color:var(--danger-text);">${formatNumber(outCount)}</div><div class="kpi-sub">0 bakiyeli ürün</div></div>
      <div class="kpi-card"><div class="kpi-label">Toplam Eksik Miktar</div><div class="kpi-value">${formatNumber(totalDeficit)}</div><div class="kpi-sub">Min. seviyeye ulaşmak için</div></div>
      <div class="kpi-card"><div class="kpi-label">Tahmini İkmal Maliyeti</div><div class="kpi-value">${formatCurrency(restockCost)}</div><div class="kpi-sub">Eksik birim × birim fiyat</div></div>
    `;

    document.getElementById('report-table-title').textContent = 'Kritik ve Tükenen Stok Raporu';
    document.getElementById('report-table-subtitle').textContent = 'Minimum stok seviyesinin altında kalan ürünler';

    document.getElementById('report-thead').innerHTML = `
      <tr>
        <th>SKU</th>
        <th>Ürün Adı</th>
        <th>Kategori</th>
        <th class="text-right">Mevcut Stok</th>
        <th class="text-right">Min. Stok</th>
        <th class="text-right">Eksik Miktar</th>
        <th class="text-right">Tahmini İkmal Tutarı</th>
        <th>Durum</th>
      </tr>
    `;

    const tbody = document.getElementById('report-tbody');
    if (!products.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Kritik seviyede ürün bulunmuyor.</td></tr>';
      lastExportPayload = { filename: 'kritik-stok-raporu.csv', headers: [], rows: [] };
      return;
    }

    tbody.innerHTML = products
      .map((p) => {
        const deficit = Math.max(0, p.minStock - p.totalStock);
        const cost = deficit * p.unitPrice;
        const distText = Object.entries(p.warehouseStockMap)
          .map(([wId, q]) => {
            const w = warehouses.find((wh) => wh.id === wId);
            return `${w ? w.code : wId}: ${formatNumber(q)}`;
          })
          .join(', ');

        return `
          <tr>
            <td class="mono fw-700">${escapeHtml(p.sku)}</td>
            <td>
              <div class="fw-600">${escapeHtml(p.name)}</div>
              <div class="small muted">${escapeHtml(distText || 'Hiçbir depoda stok yok')}</div>
            </td>
            <td><span class="badge badge-neutral">${escapeHtml(p.category)}</span></td>
            <td class="text-right fw-700">${formatNumber(p.totalStock)} ${escapeHtml(p.unit)}</td>
            <td class="text-right">${formatNumber(p.minStock)} ${escapeHtml(p.unit)}</td>
            <td class="text-right fw-700" style="color:var(--danger-text);">-${formatNumber(deficit)} ${escapeHtml(p.unit)}</td>
            <td class="text-right">${formatCurrency(cost)}</td>
            <td>${getStockBadge(p)}</td>
          </tr>
        `;
      })
      .join('');

    lastExportPayload = {
      filename: `stockly-kritik-stok-raporu-${StocklyUtils.formatLocalDateKey(new Date())}.csv`,
      headers: ['SKU', 'Ürün Adı', 'Kategori', 'Birim', 'Mevcut Stok', 'Minimum Stok', 'Eksik Miktar', 'Tahmini İkmal Maliyeti (TL)', 'Durum'],
      rows: products.map((p) => {
        const deficit = Math.max(0, p.minStock - p.totalStock);
        return [
          p.sku,
          p.name,
          p.category,
          p.unit,
          p.totalStock,
          p.minStock,
          deficit,
          deficit * p.unitPrice,
          p.stockStatus === 'out' ? 'Tükendi' : 'Kritik'
        ];
      })
    };
  }

  function renderMovementsReport(whId, movType, dateFrom, dateTo) {
    const rows = StocklyDB.getMovements({
      warehouseId: whId,
      type: movType,
      dateFrom,
      dateTo
    });

    let totalIn = 0;
    let totalOut = 0;
    let totalTransfer = 0;

    rows.forEach((m) => {
      if (m.type === 'inbound') totalIn += m.quantity;
      else if (m.type === 'outbound') totalOut += m.quantity;
      else if (m.type === 'transfer') totalTransfer += m.quantity;
      else if (m.type === 'count' || m.type === 'adjustment') {
        if (m.delta > 0) totalIn += m.delta;
        else if (m.delta < 0) totalOut += Math.abs(m.delta);
      }
    });

    document.getElementById('report-kpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Toplam Hareket</div><div class="kpi-value">${formatNumber(rows.length)}</div><div class="kpi-sub">Seçili tarih aralığı</div></div>
      <div class="kpi-card"><div class="kpi-label">Giriş Hacmi</div><div class="kpi-value" style="color:var(--success-text);">+${formatNumber(totalIn)}</div><div class="kpi-sub">Birim bazında giriş</div></div>
      <div class="kpi-card"><div class="kpi-label">Çıkış Hacmi</div><div class="kpi-value" style="color:var(--danger-text);">-${formatNumber(totalOut)}</div><div class="kpi-sub">Birim bazında çıkış</div></div>
      <div class="kpi-card"><div class="kpi-label">Transfer Hacmi</div><div class="kpi-value" style="color:var(--info-text);">${formatNumber(totalTransfer)}</div><div class="kpi-sub">Depolar arası aktarım</div></div>
    `;

    document.getElementById('report-table-title').textContent = 'Stok Hareket Raporu';
    document.getElementById('report-table-subtitle').textContent = `${rows.length} hareket kaydı raporlandı`;

    document.getElementById('report-thead').innerHTML = `
      <tr>
        <th>İşlem No</th>
        <th>Tarih</th>
        <th>Tür</th>
        <th>SKU / Ürün</th>
        <th>Depo / Lokasyon</th>
        <th class="text-right">Miktar</th>
        <th>Operatör</th>
        <th>Belge No</th>
      </tr>
    `;

    const tbody = document.getElementById('report-tbody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Seçili filtrelerde hareket kaydı yok.</td></tr>';
      lastExportPayload = { filename: 'stok-hareket-raporu.csv', headers: [], rows: [] };
      return;
    }

    tbody.innerHTML = rows
      .map((m) => {
        const loc =
          m.type === 'transfer' && m.targetWarehouseName
            ? `${escapeHtml(m.warehouseName)} (${escapeHtml(m.locationCode)}) → ${escapeHtml(m.targetWarehouseName)} (${escapeHtml(m.targetLocationCode)})`
            : `${escapeHtml(m.warehouseName)} (${escapeHtml(m.locationCode)})`;
        const signed =
          m.type === 'outbound'
            ? `-${formatNumber(m.quantity)}`
            : m.type === 'inbound'
            ? `+${formatNumber(m.quantity)}`
            : m.type === 'count' || m.type === 'adjustment'
            ? `${m.delta > 0 ? '+' : m.delta < 0 ? '-' : ''}${formatNumber(Math.abs(m.delta))}`
            : formatNumber(m.quantity);

        return `
          <tr>
            <td class="mono fw-700">${escapeHtml(m.txNo)}</td>
            <td class="small">${formatDateTime(m.createdAt)}</td>
            <td>${getMovementBadge(m.type)}</td>
            <td>
              <div class="fw-600">${escapeHtml(m.productName)}</div>
              <div class="mono muted">${escapeHtml(m.productSku)}</div>
            </td>
            <td class="small">${loc}</td>
            <td class="text-right fw-700">${signed} ${escapeHtml(m.unit)}</td>
            <td class="small">${escapeHtml(m.user)}</td>
            <td class="mono small muted">${escapeHtml(m.reference || '-')}</td>
          </tr>
        `;
      })
      .join('');

    lastExportPayload = {
      filename: `stockly-hareket-raporu-${StocklyUtils.formatLocalDateKey(new Date())}.csv`,
      headers: ['İşlem No', 'Tarih', 'Tür', 'SKU', 'Ürün Adı', 'Kaynak Depo', 'Kaynak Raf', 'Hedef Depo', 'Hedef Raf', 'Miktar', 'Net Değişim', 'Birim', 'Operatör', 'Belge No', 'Not'],
      rows: rows.map((m) => [
        m.txNo,
        formatDateTime(m.createdAt),
        (StocklyDB.MOVEMENT_TYPES[m.type] || {}).label || m.type,
        m.productSku,
        m.productName,
        m.warehouseName,
        m.locationCode,
        m.targetWarehouseName || '',
        m.targetLocationCode || '',
        m.quantity,
        m.delta,
        m.unit,
        m.user,
        m.reference || '',
        m.note || ''
      ])
    };
  }

  function renderReport() {
    updateFilterVisibility();
    const whId = document.getElementById('rep-wh').value;
    const cat = document.getElementById('rep-cat').value;
    const movType = document.getElementById('rep-mov-type').value;
    const dateFrom = document.getElementById('rep-from').value;
    const dateTo = document.getElementById('rep-to').value;

    if (activeReport === 'warehouse') renderWarehouseReport(whId, dateFrom, dateTo);
    else if (activeReport === 'product') renderProductReport(whId, cat, dateFrom, dateTo);
    else if (activeReport === 'critical') renderCriticalReport(whId, cat);
    else if (activeReport === 'movements') renderMovementsReport(whId, movType, dateFrom, dateTo);
  }

  function bindEvents() {
    document.querySelectorAll('#report-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeReport = btn.getAttribute('data-report');
        renderReport();
      });
    });

    ['rep-wh', 'rep-cat', 'rep-mov-type', 'rep-from', 'rep-to'].forEach((id) => {
      document.getElementById(id).addEventListener('change', renderReport);
    });

    document.querySelectorAll('[data-date-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyDatePreset(btn.getAttribute('data-date-preset'));
      });
    });

    document.getElementById('btn-export-report').addEventListener('click', () => {
      if (!lastExportPayload.rows.length) {
        toast('Dışa aktarılacak rapor satırı bulunamadı.', 'warning');
        return;
      }
      exportCsv(lastExportPayload.filename, lastExportPayload.headers, lastExportPayload.rows);
      toast('Rapor Excel uyumlu CSV olarak indirildi.', 'success');
    });

    document.getElementById('btn-print-report').addEventListener('click', () => {
      window.print();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    StocklyUI.initShell({
      activeNav: 'reports',
      title: 'Raporlama',
      subtitle: 'Depo, ürün, kritik stok ve hareket analiz raporları',
      onDataReset: () => {
        populateFilters();
        renderReport();
      }
    });

    const repParam = StocklyUI.getQueryParam('report');
    if (repParam && ['warehouse', 'product', 'critical', 'movements'].includes(repParam)) {
      activeReport = repParam;
    }

    populateFilters();
    bindEvents();
    renderReport();
  });
})();
