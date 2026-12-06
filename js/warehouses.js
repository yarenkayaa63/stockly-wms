/**
 * Stockly WMS - Depo Yönetimi Modülü
 */
(function () {
  'use strict';

  const {
    escapeHtml,
    formatNumber,
    formatCurrency,
    formatPercent,
    getQueryParam,
    exportCsv,
    toast,
    confirm
  } = StocklyUI;

  let selectedWarehouseId = null;
  let stockSearchQuery = '';
  let stockLocationFilter = '';

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }

  function renderKpis(warehouses) {
    const el = document.getElementById('warehouses-kpis');
    if (!el) return;

    const totalWh = warehouses.length;
    const activeWh = warehouses.filter((w) => w.status === 'active').length;
    const totalCap = warehouses.reduce((s, w) => s + w.capacity, 0);
    const totalUsed = warehouses.reduce((s, w) => s + w.totalStock, 0);
    const overallOcc = totalCap > 0 ? (totalUsed / totalCap) * 100 : 0;
    const totalLocs = warehouses.reduce((s, w) => s + w.locations.length, 0);

    el.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Tanımlı Depo Sayısı</span></div>
        <div class="kpi-value">${formatNumber(totalWh)}</div>
        <div class="kpi-sub">${activeWh} aktif, ${totalWh - activeWh} bakımda</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Toplam Raf / Lokasyon</span></div>
        <div class="kpi-value">${formatNumber(totalLocs)}</div>
        <div class="kpi-sub">Koridor & raf tanımlı alan</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Toplam Depo Kapasitesi</span></div>
        <div class="kpi-value">${formatNumber(totalCap)}</div>
        <div class="kpi-sub">Mevcut stok: ${formatNumber(totalUsed)} birim</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Genel Doluluk Oranı</span></div>
        <div class="kpi-value">${formatPercent(overallOcc)}</div>
        <div class="kpi-sub">Kalan boş alan: ${formatNumber(Math.max(0, totalCap - totalUsed))} birim</div>
      </div>
    `;
  }

  function renderWarehouseCards(warehouses) {
    const grid = document.getElementById('warehouses-grid');
    if (!grid) return;

    if (!warehouses.length) {
      grid.innerHTML = '<div class="card card-body empty-state">Henüz tanımlı depo yok.</div>';
      return;
    }

    if (!selectedWarehouseId || !warehouses.some((w) => w.id === selectedWarehouseId)) {
      selectedWarehouseId = warehouses[0].id;
    }

    grid.innerHTML = warehouses
      .map((wh) => {
        const isSelected = wh.id === selectedWarehouseId;
        let barClass = '';
        if (wh.occupancyRate >= 90) barClass = 'danger';
        else if (wh.occupancyRate >= 75) barClass = 'warn';

        const statusBadge =
          wh.status === 'active'
            ? '<span class="badge badge-success">Aktif</span>'
            : '<span class="badge badge-warning">Bakımda</span>';

        return `
          <div class="warehouse-card ${isSelected ? 'selected' : ''}" data-select-wh="${escapeHtml(wh.id)}">
            <div class="flex-between">
              <div>
                <div class="mono small muted fw-700">${escapeHtml(wh.code)}</div>
                <div style="font-size:15px; font-weight:700; color:var(--text-primary);">${escapeHtml(wh.name)}</div>
              </div>
              ${statusBadge}
            </div>

            <div class="small muted">${escapeHtml(wh.address)}</div>

            <div>
              <div class="flex-between small" style="margin-bottom:5px;">
                <span class="muted">Doluluk: <strong>${formatPercent(wh.occupancyRate)}</strong></span>
                <span>${formatNumber(wh.totalStock)} / ${formatNumber(wh.capacity)}</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill ${barClass}" style="width:${wh.occupancyRate.toFixed(1)}%;"></div>
              </div>
            </div>

            <div class="wh-metrics">
              <div>
                <div class="wh-metric-label">Ürün Çeşidi</div>
                <div class="wh-metric-val">${formatNumber(wh.uniqueProducts)}</div>
              </div>
              <div>
                <div class="wh-metric-label">Lokasyon</div>
                <div class="wh-metric-val">${formatNumber(wh.locations.length)} raf</div>
              </div>
              <div>
                <div class="wh-metric-label">Stok Değeri</div>
                <div class="wh-metric-val">${formatCurrency(wh.totalValue)}</div>
              </div>
            </div>

            <div class="flex-between" style="padding-top:4px; border-top:1px solid var(--border-color);">
              <span class="small muted">Sorumlu: <strong>${escapeHtml(wh.manager)}</strong></span>
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-wh-action="edit" data-id="${escapeHtml(wh.id)}">Düzenle</button>
                <button type="button" class="btn btn-danger btn-sm" data-wh-action="delete" data-id="${escapeHtml(wh.id)}">Sil</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderSelectedWarehouseDetails(warehouses) {
    const wh = warehouses.find((w) => w.id === selectedWarehouseId);
    const locTitle = document.getElementById('wh-loc-title');
    const locSub = document.getElementById('wh-loc-subtitle');
    const locBody = document.getElementById('wh-locations-body');
    const stockTitle = document.getElementById('wh-stock-title');
    const stockSub = document.getElementById('wh-stock-subtitle');
    const stockBody = document.getElementById('wh-stock-body');

    if (!wh) return;

    locTitle.textContent = `${wh.code} — Raf & Lokasyonlar`;
    locSub.textContent = `${wh.name} (${wh.locations.length} tanımlı lokasyon)`;
    stockTitle.textContent = `${wh.name} — Stok Listesi`;
    stockSub.textContent = `Toplam ${formatNumber(wh.totalStock)} birim • Değer: ${formatCurrency(wh.totalValue)}`;

    const quickInboundEl = document.getElementById('wh-quick-inbound');
    if (quickInboundEl) {
      quickInboundEl.href = `operations.html?type=inbound&warehouseId=${encodeURIComponent(wh.id)}`;
    }

    const locFilterSel = document.getElementById('wh-stock-loc-filter');
    if (locFilterSel) {
      locFilterSel.innerHTML =
        '<option value="">Tüm Raflar</option>' +
        wh.locations.map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.code)}</option>`).join('');
      if (wh.locations.some((l) => l.id === stockLocationFilter)) {
        locFilterSel.value = stockLocationFilter;
      } else {
        stockLocationFilter = '';
        locFilterSel.value = '';
      }
    }

    const whInventory = StocklyDB.getInventoryBreakdown({ warehouseId: wh.id });

    // Lokasyonlar tablosu
    locBody.innerHTML = wh.locations
      .map((loc) => {
        const locItems = whInventory.filter((i) => i.locationId === loc.id);
        const locQty = locItems.reduce((s, i) => s + i.quantity, 0);
        const isFiltered = stockLocationFilter === loc.id;

        return `
          <tr>
            <td>
              <button type="button" class="badge ${isFiltered ? 'badge-success' : 'badge-neutral'} mono fw-700" style="border:none; cursor:pointer;" data-loc-filter="${escapeHtml(loc.id)}" title="Bu raftaki stokları filtrele">${escapeHtml(loc.code)}</button>
              ${loc.note ? `<div class="small muted" style="margin-top:3px;">${escapeHtml(loc.note)}</div>` : ''}
            </td>
            <td class="small">
              Koridor <strong>${escapeHtml(loc.aisle)}</strong> / Raf <strong>${escapeHtml(loc.rack)}</strong> / Kat <strong>${escapeHtml(loc.level)}</strong>
            </td>
            <td class="text-right">
              <div class="fw-700">${formatNumber(locQty)}</div>
              <div class="small muted">${locItems.length} kalem</div>
            </td>
            <td class="text-right">
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-loc-edit="${escapeHtml(loc.id)}">Düzenle</button>
                <button type="button" class="btn btn-danger btn-sm" data-loc-delete="${escapeHtml(loc.id)}">Sil</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    // Depo stok listesi
    const q = stockSearchQuery.trim().toLowerCase();
    const filteredInv = whInventory.filter((row) => {
      if (stockLocationFilter && row.locationId !== stockLocationFilter) return false;
      if (!q) return true;
      return `${row.sku} ${row.productName} ${row.locationCode} ${row.category}`.toLowerCase().includes(q);
    });

    if (!filteredInv.length) {
      stockBody.innerHTML = `
        <tr>
          <td colspan="5">
            <div class="empty-state" style="padding:26px;">
              <p class="empty-state-title">Stok kaydı bulunamadı</p>
              <span class="small">Bu depoda arama kriterine uyan ürün stoğu yok.</span>
            </div>
          </td>
        </tr>`;
      return;
    }

    stockBody.innerHTML = filteredInv
      .map(
        (row) => `
        <tr>
          <td>
            <div class="fw-600">${escapeHtml(row.productName)}</div>
            <div class="mono muted">${escapeHtml(row.sku)} • ${escapeHtml(row.category)}</div>
          </td>
          <td><span class="badge badge-neutral mono">${escapeHtml(row.locationCode)}</span></td>
          <td class="text-right fw-700">${formatNumber(row.quantity)} ${escapeHtml(row.unit)}</td>
          <td class="text-right">${formatCurrency(row.totalValue)}</td>
          <td class="text-right">
            <div class="table-actions">
              <a href="operations.html?type=outbound&productId=${encodeURIComponent(row.productId)}&warehouseId=${encodeURIComponent(wh.id)}&locationId=${encodeURIComponent(row.locationId)}" class="btn btn-secondary btn-sm">Çıkış</a>
              <a href="operations.html?type=transfer&productId=${encodeURIComponent(row.productId)}&warehouseId=${encodeURIComponent(wh.id)}&locationId=${encodeURIComponent(row.locationId)}" class="btn btn-secondary btn-sm">Transfer</a>
              <a href="operations.html?type=count&productId=${encodeURIComponent(row.productId)}&warehouseId=${encodeURIComponent(wh.id)}&locationId=${encodeURIComponent(row.locationId)}" class="btn btn-ghost btn-sm">Sayım</a>
            </div>
          </td>
        </tr>
      `
      )
      .join('');
  }

  function renderAll() {
    const warehouses = StocklyDB.getWarehouses();
    renderKpis(warehouses);
    renderWarehouseCards(warehouses);
    renderSelectedWarehouseDetails(warehouses);
  }

  function openCreateWarehouseModal() {
    document.getElementById('wh-modal-title').textContent = 'Yeni Depo Tanımla';
    document.getElementById('wh-id').value = '';
    document.getElementById('wh-code').value = '';
    document.getElementById('wh-status').value = 'active';
    document.getElementById('wh-name').value = '';
    document.getElementById('wh-manager').value = '';
    document.getElementById('wh-capacity').value = '5000';
    document.getElementById('wh-address').value = '';
    openModal('warehouse-form-modal');
  }

  function openEditWarehouseModal(whId) {
    const wh = StocklyDB.getWarehouseById(whId);
    if (!wh) return;
    document.getElementById('wh-modal-title').textContent = `Depo Düzenle — ${wh.code}`;
    document.getElementById('wh-id').value = wh.id;
    document.getElementById('wh-code').value = wh.code;
    document.getElementById('wh-status').value = wh.status;
    document.getElementById('wh-name').value = wh.name;
    document.getElementById('wh-manager').value = wh.manager;
    document.getElementById('wh-capacity').value = wh.capacity;
    document.getElementById('wh-address').value = wh.address;
    openModal('warehouse-form-modal');
  }

  async function handleDeleteWarehouse(whId) {
    const wh = StocklyDB.getWarehouseById(whId);
    if (!wh) return;
    if (wh.totalStock > 0) {
      toast(`${wh.name} içinde ${formatNumber(wh.totalStock)} birim stok var. Önce transfer veya çıkış yapın.`, 'error', 4800);
      return;
    }
    const ok = await confirm(
      'Depoyu Sil',
      `"${wh.name} (${wh.code})" deposunu ve tüm boş raflarını silmek istiyor musunuz?`,
      'Depoyu Sil',
      true
    );
    if (!ok) return;

    try {
      StocklyDB.deleteWarehouse(whId);
      toast('Depo silindi.', 'success');
      if (selectedWarehouseId === whId) selectedWarehouseId = null;
      renderAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function updateAutoLocationCode() {
    const aisle = document.getElementById('loc-aisle').value.trim().toUpperCase();
    const rack = document.getElementById('loc-rack').value.trim().padStart(2, '0');
    const level = document.getElementById('loc-level').value.trim().padStart(2, '0');
    const codeInput = document.getElementById('loc-code');
    if (aisle && rack && level && !codeInput.dataset.manual) {
      codeInput.value = `${aisle}-${rack}-${level}`;
    }
  }

  function bindEvents() {
    document.getElementById('btn-new-warehouse').addEventListener('click', openCreateWarehouseModal);

    document.getElementById('warehouses-grid').addEventListener('click', (e) => {
      const actionBtn = e.target.closest('button[data-wh-action]');
      if (actionBtn) {
        e.stopPropagation();
        const act = actionBtn.getAttribute('data-wh-action');
        const id = actionBtn.getAttribute('data-id');
        if (act === 'edit') openEditWarehouseModal(id);
        else if (act === 'delete') handleDeleteWarehouse(id);
        return;
      }

      const card = e.target.closest('[data-select-wh]');
      if (card) {
        selectedWarehouseId = card.getAttribute('data-select-wh');
        renderAll();
      }
    });

    document.getElementById('warehouse-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('wh-id').value;
      const payload = {
        code: document.getElementById('wh-code').value,
        status: document.getElementById('wh-status').value,
        name: document.getElementById('wh-name').value,
        manager: document.getElementById('wh-manager').value,
        capacity: document.getElementById('wh-capacity').value,
        address: document.getElementById('wh-address').value
      };

      try {
        if (id) {
          StocklyDB.updateWarehouse(id, payload);
          toast('Depo bilgileri güncellendi.', 'success');
        } else {
          const created = StocklyDB.createWarehouse(payload);
          selectedWarehouseId = created.id;
          toast('Yeni depo oluşturuldu.', 'success');
        }
        closeModal('warehouse-form-modal');
        renderAll();
      } catch (err) {
        toast(err.message, 'error', 4500);
      }
    });

    // Lokasyon modalı
    document.getElementById('btn-add-location').addEventListener('click', () => {
      const wh = StocklyDB.getWarehouseById(selectedWarehouseId);
      if (!wh) return;
      document.getElementById('loc-modal-title').textContent = `${wh.code} — Yeni Raf / Lokasyon`;
      document.getElementById('loc-id').value = '';
      document.getElementById('loc-aisle').value = '';
      document.getElementById('loc-rack').value = '';
      document.getElementById('loc-level').value = '01';
      const codeInput = document.getElementById('loc-code');
      codeInput.value = '';
      delete codeInput.dataset.manual;
      document.getElementById('loc-note').value = '';
      openModal('location-form-modal');
    });

    ['loc-aisle', 'loc-rack', 'loc-level'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateAutoLocationCode);
    });
    document.getElementById('loc-code').addEventListener('input', (e) => {
      if (e.target.value.trim()) e.target.dataset.manual = '1';
      else delete e.target.dataset.manual;
    });

    document.getElementById('location-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!selectedWarehouseId) return;
      const locId = document.getElementById('loc-id').value;
      const payload = {
        aisle: document.getElementById('loc-aisle').value,
        rack: document.getElementById('loc-rack').value,
        level: document.getElementById('loc-level').value,
        code: document.getElementById('loc-code').value,
        note: document.getElementById('loc-note').value
      };
      try {
        if (locId) {
          StocklyDB.updateWarehouseLocation(selectedWarehouseId, locId, payload);
          toast('Raf lokasyonu güncellendi.', 'success');
        } else {
          StocklyDB.addWarehouseLocation(selectedWarehouseId, payload);
          toast('Yeni raf lokasyonu eklendi.', 'success');
        }
        closeModal('location-form-modal');
        renderAll();
      } catch (err) {
        toast(err.message, 'error', 4500);
      }
    });

    document.getElementById('wh-locations-body').addEventListener('click', async (e) => {
      const filterBtn = e.target.closest('button[data-loc-filter]');
      if (filterBtn) {
        const locId = filterBtn.getAttribute('data-loc-filter');
        stockLocationFilter = stockLocationFilter === locId ? '' : locId;
        renderSelectedWarehouseDetails(StocklyDB.getWarehouses());
        return;
      }

      const editBtn = e.target.closest('button[data-loc-edit]');
      if (editBtn && selectedWarehouseId) {
        const locId = editBtn.getAttribute('data-loc-edit');
        const wh = StocklyDB.getWarehouseById(selectedWarehouseId);
        const loc = wh ? wh.locations.find((l) => l.id === locId) : null;
        if (!loc) return;
        document.getElementById('loc-modal-title').textContent = `${wh.code} — Lokasyon Düzenle (${loc.code})`;
        document.getElementById('loc-id').value = loc.id;
        document.getElementById('loc-aisle').value = loc.aisle;
        document.getElementById('loc-rack').value = loc.rack;
        document.getElementById('loc-level').value = loc.level;
        const codeInput = document.getElementById('loc-code');
        codeInput.value = loc.code;
        codeInput.dataset.manual = '1';
        document.getElementById('loc-note').value = loc.note || '';
        openModal('location-form-modal');
        return;
      }

      const btn = e.target.closest('button[data-loc-delete]');
      if (!btn || !selectedWarehouseId) return;
      const locId = btn.getAttribute('data-loc-delete');
      const ok = await confirm(
        'Lokasyonu Sil',
        'Bu raf lokasyonunu depodan kaldırmak istediğinize emin misiniz?',
        'Lokasyonu Sil',
        true
      );
      if (!ok) return;

      try {
        StocklyDB.deleteWarehouseLocation(selectedWarehouseId, locId);
        toast('Lokasyon kaldırıldı.', 'success');
        renderAll();
      } catch (err) {
        toast(err.message, 'error', 4500);
      }
    });

    document.getElementById('wh-stock-search').addEventListener('input', (e) => {
      stockSearchQuery = e.target.value;
      renderSelectedWarehouseDetails(StocklyDB.getWarehouses());
    });

    document.getElementById('wh-stock-loc-filter').addEventListener('change', (e) => {
      stockLocationFilter = e.target.value;
      renderSelectedWarehouseDetails(StocklyDB.getWarehouses());
    });

    document.getElementById('btn-export-wh-stock').addEventListener('click', () => {
      const wh = StocklyDB.getWarehouseById(selectedWarehouseId);
      if (!wh) return;
      const q = stockSearchQuery.trim().toLowerCase();
      const rows = StocklyDB.getInventoryBreakdown({ warehouseId: wh.id }).filter((row) => {
        if (stockLocationFilter && row.locationId !== stockLocationFilter) return false;
        if (!q) return true;
        return `${row.sku} ${row.productName} ${row.locationCode} ${row.category}`.toLowerCase().includes(q);
      });
      if (!rows.length) {
        toast('Bu depoda dışa aktarılacak stok kaydı bulunamadı.', 'warning');
        return;
      }
      const headers = ['Depo Kodu', 'Depo Adı', 'Lokasyon', 'SKU', 'Ürün Adı', 'Kategori', 'Miktar', 'Birim', 'Birim Fiyat (TL)', 'Toplam Değer (TL)'];
      const csvRows = rows.map((r) => [
        r.warehouseCode,
        r.warehouseName,
        r.locationCode,
        r.sku,
        r.productName,
        r.category,
        r.quantity,
        r.unit,
        r.unitPrice,
        r.totalValue
      ]);
      exportCsv(`stockly-${wh.code.toLowerCase()}-stok-${StocklyUtils.formatLocalDateKey(new Date())}.csv`, headers, csvRows);
      toast(`${wh.code} stok listesi CSV olarak indirildi.`, 'success');
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.remove('open');
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const whParam = getQueryParam('warehouseId');
    if (whParam) selectedWarehouseId = whParam;

    StocklyUI.initShell({
      activeNav: 'warehouses',
      title: 'Depo Yönetimi',
      subtitle: 'Çoklu depo tanımları, raf/koridor lokasyonları ve kapasite takibi',
      onDataReset: () => {
        selectedWarehouseId = null;
        renderAll();
      }
    });

    bindEvents();
    renderAll();
  });
})();
