/**
 * Stockly WMS - Stok Hareketleri Modülü
 */
(function () {
  'use strict';

  const {
    escapeHtml,
    formatNumber,
    formatDateTime,
    getMovementBadge,
    getQueryParam,
    exportCsv,
    showMovementReceipt,
    toast
  } = StocklyUI;

  function populateFilters() {
    const warehouses = StocklyDB.getWarehouses();
    const whSel = document.getElementById('mov-wh');
    const prevWh = whSel.value;
    whSel.innerHTML =
      '<option value="">Tüm Depolar</option>' +
      warehouses
        .map((w) => `<option value="${escapeHtml(w.id)}">${escapeHtml(w.code)} — ${escapeHtml(w.name)}</option>`)
        .join('');
    whSel.value = prevWh;

    const userSel = document.getElementById('mov-user');
    const prevUser = userSel.value;
    userSel.innerHTML =
      '<option value="">Tüm Kullanıcılar</option>' +
      StocklyDB.OPERATORS.map(
        (op) => `<option value="${escapeHtml(op.name)}">${escapeHtml(op.name)}</option>`
      ).join('');
    userSel.value = prevUser;
  }

  function getFilters() {
    return {
      query: document.getElementById('mov-q').value,
      type: document.getElementById('mov-type').value,
      warehouseId: document.getElementById('mov-wh').value,
      user: document.getElementById('mov-user').value,
      dateFrom: document.getElementById('mov-from').value,
      dateTo: document.getElementById('mov-to').value
    };
  }

  function renderKpis(rows) {
    const el = document.getElementById('movements-kpis');
    if (!el) return;

    let inboundUnits = 0;
    let outboundUnits = 0;
    let transferUnits = 0;

    rows.forEach((m) => {
      if (m.type === 'inbound') inboundUnits += m.quantity;
      else if (m.type === 'outbound') outboundUnits += m.quantity;
      else if (m.type === 'transfer') transferUnits += m.quantity;
      else if (m.type === 'count' || m.type === 'adjustment') {
        if (m.delta > 0) inboundUnits += m.delta;
        else if (m.delta < 0) outboundUnits += Math.abs(m.delta);
      }
    });

    el.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Filtrelenen İşlem</span></div>
        <div class="kpi-value">${formatNumber(rows.length)}</div>
        <div class="kpi-sub">Toplam hareket kaydı</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Toplam Giriş (Birim)</span></div>
        <div class="kpi-value" style="color:var(--success-text);">+${formatNumber(inboundUnits)}</div>
        <div class="kpi-sub">Mal kabul + pozitif farklar</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Toplam Çıkış (Birim)</span></div>
        <div class="kpi-value" style="color:var(--danger-text);">-${formatNumber(outboundUnits)}</div>
        <div class="kpi-sub">Sevkiyat + negatif farklar</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Transfer Hacmi</span></div>
        <div class="kpi-value" style="color:var(--info-text);">${formatNumber(transferUnits)}</div>
        <div class="kpi-sub">Depolar / raflar arası aktarım</div>
      </div>
    `;
  }

  function renderTable() {
    const rows = StocklyDB.getMovements(getFilters());
    renderKpis(rows);

    const tbody = document.getElementById('movements-table-body');
    const countLabel = document.getElementById('mov-count-label');
    countLabel.textContent = `${rows.length} hareket kaydı listeleniyor`;

    if (!rows.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="10">
            <div class="empty-state">
              <p class="empty-state-title">Kriterlere uygun hareket bulunamadı</p>
              <span class="small">Filtreleri sıfırlayarak tüm geçmişi görüntüleyebilirsiniz.</span>
            </div>
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((m) => {
        const locCell =
          m.type === 'transfer' && m.targetWarehouseName
            ? `<div>${escapeHtml(m.warehouseName)} <span class="mono muted">(${escapeHtml(m.locationCode)})</span></div>
               <div class="small" style="color:var(--info-text);">→ ${escapeHtml(m.targetWarehouseName)} <span class="mono">(${escapeHtml(m.targetLocationCode)})</span></div>`
            : `<div>${escapeHtml(m.warehouseName)}</div>
               <div class="mono muted">${escapeHtml(m.locationCode)}</div>`;

        let qtyDisplay = `${formatNumber(m.quantity)} ${escapeHtml(m.unit)}`;
        let qtyStyle = '';
        if (m.type === 'inbound') {
          qtyDisplay = `+${qtyDisplay}`;
          qtyStyle = 'color: var(--success-text);';
        } else if (m.type === 'outbound') {
          qtyDisplay = `-${qtyDisplay}`;
          qtyStyle = 'color: var(--danger-text);';
        } else if (m.type === 'count' || m.type === 'adjustment') {
          const sign = m.delta > 0 ? '+' : m.delta < 0 ? '-' : '';
          qtyDisplay = `${sign}${formatNumber(Math.abs(m.delta))} ${escapeHtml(m.unit)}`;
          qtyStyle = m.delta < 0 ? 'color: var(--danger-text);' : m.delta > 0 ? 'color: var(--success-text);' : '';
        }

        const stockTransition =
          m.type === 'transfer' && m.targetNewStock != null
            ? `<div class="mono small">K: ${formatNumber(m.previousStock)} → ${formatNumber(m.newStock)}</div>
               <div class="mono small muted">H: ${formatNumber(m.targetPreviousStock)} → ${formatNumber(m.targetNewStock)}</div>`
            : `<span class="mono small">${formatNumber(m.previousStock)} → ${formatNumber(m.newStock)}</span>`;

        return `
          <tr>
            <td class="mono fw-700">${escapeHtml(m.txNo)}</td>
            <td class="small">${formatDateTime(m.createdAt)}</td>
            <td>${getMovementBadge(m.type)}</td>
            <td>
              <div class="fw-600">${escapeHtml(m.productName)}</div>
              <div class="mono muted">${escapeHtml(m.productSku)}</div>
            </td>
            <td class="small">${locCell}</td>
            <td class="text-right fw-700" style="${qtyStyle}">${qtyDisplay}</td>
            <td class="text-right">${stockTransition}</td>
            <td class="small">${escapeHtml(m.user)}</td>
            <td class="small">
              ${m.reference ? `<div class="mono fw-600">${escapeHtml(m.reference)}</div>` : ''}
              <div class="muted">${escapeHtml(m.note || '-')}</div>
            </td>
            <td class="text-right">
              <button type="button" class="btn btn-secondary btn-sm" data-receipt-id="${escapeHtml(m.id)}">Fiş</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function handleExport() {
    const rows = StocklyDB.getMovements(getFilters());
    if (!rows.length) {
      toast('Dışa aktarılacak hareket kaydı bulunamadı.', 'warning');
      return;
    }

    const headers = [
      'İşlem No',
      'Tarih',
      'Hareket Türü',
      'SKU',
      'Ürün Adı',
      'Kaynak Depo',
      'Kaynak Lokasyon',
      'Hedef Depo',
      'Hedef Lokasyon',
      'Miktar',
      'Net Değişim',
      'Birim',
      'Önceki Stok',
      'Sonraki Stok',
      'Operatör',
      'Belge No',
      'Açıklama'
    ];

    const csvRows = rows.map((m) => [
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
      m.previousStock,
      m.newStock,
      m.user,
      m.reference || '',
      m.note || ''
    ]);

    const today = StocklyUtils.formatLocalDateKey(new Date());
    exportCsv(`stockly-stok-hareketleri-${today}.csv`, headers, csvRows);
    toast('Stok hareketleri CSV olarak indirildi.', 'success');
  }

  function bindEvents() {
    ['mov-q', 'mov-type', 'mov-wh', 'mov-user', 'mov-from', 'mov-to'].forEach((id) => {
      const el = document.getElementById(id);
      const evt = id === 'mov-q' ? 'input' : 'change';
      el.addEventListener(evt, renderTable);
    });

    document.getElementById('btn-clear-mov-filters').addEventListener('click', () => {
      document.getElementById('mov-q').value = '';
      document.getElementById('mov-type').value = '';
      document.getElementById('mov-wh').value = '';
      document.getElementById('mov-user').value = '';
      document.getElementById('mov-from').value = '';
      document.getElementById('mov-to').value = '';
      renderTable();
    });

    document.getElementById('btn-export-movements').addEventListener('click', handleExport);

    document.getElementById('movements-table-body').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-receipt-id]');
      if (!btn) return;
      showMovementReceipt(btn.getAttribute('data-receipt-id'));
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    StocklyUI.initShell({
      activeNav: 'movements',
      title: 'Stok Hareketleri',
      subtitle: 'Giriş, çıkış, transfer, sayım ve düzeltme hareketlerinin tam geçmişi',
      onDataReset: () => {
        populateFilters();
        renderTable();
      }
    });

    populateFilters();
    const qParam = getQueryParam('q');
    if (qParam) document.getElementById('mov-q').value = qParam;

    bindEvents();
    renderTable();
  });
})();
