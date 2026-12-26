(function (global) {
  'use strict';

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', href: 'index.html', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>' },
    { id: 'products', label: 'Ürün Yönetimi', href: 'products.html', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>' },
    { id: 'warehouses', label: 'Depo Yönetimi', href: 'warehouses.html', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg>' },
    { id: 'operations', label: 'Stok Operasyonları', href: 'operations.html', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>' },
    { id: 'movements', label: 'Stok Hareketleri', href: 'movements.html', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>' },
    { id: 'reports', label: 'Raporlama', href: 'reports.html', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>' },
    { id: 'ai', label: 'Yapay Zekâ Merkezi', href: 'ai-assistant.html', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a4 4 0 0 1 4 4v2a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4z"/><path d="M5 10v2a7 7 0 0 0 14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>' }
  ];

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function formatNumber(val) { return new Intl.NumberFormat('tr-TR').format(Number(val) || 0); }
  function formatCurrency(val) { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(Number(val) || 0); }
  function formatPercent(val) { return '%' + (Number(val) || 0).toFixed(1).replace('.', ','); }
  function formatDateTime(iso) { if (!iso) return '-'; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  function formatDate(iso) { if (!iso) return '-'; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }); }

  function getStockBadge(product) {
    if (product.totalStock === 0) return '<span class="badge badge-danger">Tükendi</span>';
    if (product.totalStock <= product.minStock) return '<span class="badge badge-warning">Kritik Stok</span>';
    return '<span class="badge badge-success">Normal</span>';
  }

  function getMovementBadge(type) {
    const meta = StocklyDB.MOVEMENT_TYPES[type] || { label: type, badge: 'badge-neutral' };
    return `<span class="badge ${meta.badge}">${escapeHtml(meta.label)}</span>`;
  }

  function getQueryParam(key) { return new URLSearchParams(window.location.search).get(key); }

  function exportCsv(filename, headers, rows) {
    const escapeCell = (val) => '"' + String(val == null ? '' : val).replace(/"/g, '""') + '"';
    const lines = [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function toast(message, type = 'success', duration = 3800) {
    let container = document.getElementById('stockly-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'stockly-toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    item.innerHTML = `<div>${escapeHtml(message)}</div><button type="button" class="toast-close">×</button>`;
    const remove = () => { if (item.parentNode) item.parentNode.removeChild(item); };
    item.querySelector('.toast-close').addEventListener('click', remove);
    container.appendChild(item);
    if (duration > 0) setTimeout(remove, duration);
  }

  function confirm(title, message, confirmLabel = 'Onayla', isDanger = true) {
    return new Promise((resolve) => {
      let backdrop = document.getElementById('stockly-confirm-modal');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'stockly-confirm-modal';
        backdrop.className = 'modal-backdrop';
        backdrop.innerHTML = `<div class="modal-dialog" style="max-width:440px;"><div class="modal-header"><h3 class="modal-title" id="confirm-modal-title"></h3><button type="button" class="modal-close" id="confirm-modal-x">×</button></div><div class="modal-body"><p id="confirm-modal-msg" style="margin:0;color:var(--text-secondary);"></p></div><div class="modal-footer"><button type="button" class="btn btn-secondary" id="confirm-modal-cancel">Vazgeç</button><button type="button" class="btn" id="confirm-modal-ok"></button></div></div>`;
        document.body.appendChild(backdrop);
      }
      backdrop.querySelector('#confirm-modal-title').textContent = title;
      backdrop.querySelector('#confirm-modal-msg').textContent = message;
      const okBtn = backdrop.querySelector('#confirm-modal-ok');
      okBtn.textContent = confirmLabel;
      okBtn.className = `btn ${isDanger ? 'btn-danger-solid' : 'btn-primary'}`;
      backdrop.classList.add('open');
      const cleanup = (res) => { backdrop.classList.remove('open'); resolve(res); };
      okBtn.onclick = () => cleanup(true);
      backdrop.querySelector('#confirm-modal-cancel').onclick = () => cleanup(false);
      backdrop.querySelector('#confirm-modal-x').onclick = () => cleanup(false);
    });
  }

  function refreshSidebarBadge() {
    const badge = document.getElementById('sidebar-critical-badge');
    if (!badge) return;
    const crit = StocklyDB.getProducts().filter((p) => p.stockStatus === 'critical' || p.stockStatus === 'out').length;
    badge.textContent = crit;
    badge.style.display = crit > 0 ? 'inline-block' : 'none';
  }

  function initShell(options) {
    const { activeNav, title, subtitle, onOperatorChange, onDataReset } = options;
    const sidebarEl = document.getElementById('app-sidebar');
    const topbarEl = document.getElementById('app-topbar');
    const overlayEl = document.getElementById('sidebar-overlay');

    if (sidebarEl) {
      sidebarEl.innerHTML = `
        <a href="index.html" class="sidebar-brand" style="text-decoration:none;display:flex;align-items:center;gap:12px;">
          <div class="brand-mark" style="width:38px;height:38px;border-radius:10px;background:linear-gradient(135deg,#1b5e20 0%,#2e7d32 100%);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
            <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
              <path d="M16 3.5L27 9.8V22.2L16 28.5L5 22.2V9.8L16 3.5Z" stroke="#FFFFFF" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M5.4 10L16 16.2L26.6 10" stroke="#A5D6A7" stroke-width="2" stroke-linecap="round"/>
              <path d="M16 16.2V28" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round"/>
              <circle cx="24" cy="23" r="3" fill="#81C784"/>
            </svg>
          </div>
          <div class="brand-text" style="display:flex;flex-direction:column;line-height:1.15;">
            <span class="brand-name" style="font-weight:800;letter-spacing:0.8px;font-size:16px;color:#FFFFFF;">STOCKLY</span>
            <span class="brand-sub" style="font-size:10.5px;font-weight:600;color:#A5D6A7;">WAREHOUSE WMS</span>
          </div>
        </a>
        <nav class="sidebar-nav">
          <div class="nav-section-label">Operasyon & Yönetim</div>
          ${NAV_ITEMS.map((item) => `<a href="${item.href}" class="nav-link ${item.id === activeNav ? 'active' : ''}">${item.icon}<span>${escapeHtml(item.label)}</span>${item.id === 'products' ? '<span id="sidebar-critical-badge" class="nav-badge alert" style="display:none;">0</span>' : ''}</a>`).join('')}
        </nav>
        <div class="sidebar-footer">
          <div class="db-status-card">
            <div class="db-status-header">
              <span class="storage-pill">
                <span class="storage-dot"></span>
                <span>Yerel Veritabanı</span>
              </span>
              <button type="button" class="btn-footer-reset" id="btn-reset-demo" title="Tüm sistem verilerini sıfırla">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                <span>Sıfırla</span>
              </button>
            </div>
            <div class="db-action-grid">
              <button type="button" class="btn-footer-action" id="btn-backup-json" title="Tüm verileri JSON olarak yedekle">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                <span>Yedek Al</span>
              </button>
              <button type="button" class="btn-footer-action" id="btn-restore-json" title="JSON yedeğinden geri yükle">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                <span>Geri Yükle</span>
              </button>
            </div>
            <input type="file" id="input-restore-json" accept="application/json,.json" style="display:none;">
          </div>
        </div>
      `;
    }

    if (topbarEl) {
      const activeOp = StocklyDB.getActiveOperator();
      topbarEl.innerHTML = `
        <div class="topbar-left">
          <button type="button" class="menu-toggle-btn" id="btn-mobile-menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button>
          <div class="page-heading"><h1 class="page-title">${escapeHtml(title)}</h1><p class="page-subtitle">${escapeHtml(subtitle || '')}</p></div>
        </div>
        <div class="topbar-right">
          <div class="global-search-wrap">
            <input type="search" id="global-search-input" class="global-search-input" placeholder="SKU, ürün, depo veya işlem no ara..." autocomplete="off">
            <div id="global-search-dropdown" class="search-dropdown"></div>
          </div>
          <div class="operator-box">
            <div class="operator-avatar" id="topbar-op-avatar">${escapeHtml(activeOp.initials)}</div>
            <select id="topbar-op-select" class="operator-select">${StocklyDB.OPERATORS.map((op) => `<option value="${op.id}" ${op.id === activeOp.id ? 'selected' : ''}>${escapeHtml(op.name)}</option>`).join('')}</select>
          </div>
        </div>
      `;
    }

    const mobileBtn = document.getElementById('btn-mobile-menu');
    if (mobileBtn && sidebarEl && overlayEl) {
      mobileBtn.addEventListener('click', () => { sidebarEl.classList.toggle('open'); overlayEl.classList.toggle('open'); });
      overlayEl.addEventListener('click', () => { sidebarEl.classList.remove('open'); overlayEl.classList.remove('open'); });
    }

    const opSelect = document.getElementById('topbar-op-select');
    if (opSelect) {
      opSelect.addEventListener('change', () => {
        const updated = StocklyDB.setActiveOperator(opSelect.value);
        document.getElementById('topbar-op-avatar').textContent = updated.initials;
        toast(`Aktif kullanıcı "${updated.name}" olarak güncellendi.`, 'success');
        if (typeof onOperatorChange === 'function') onOperatorChange(updated);
      });
    }

    const resetBtn = document.getElementById('btn-reset-demo');
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        if (!(await confirm('Verileri Sıfırla', 'Tüm kayıtlar silinecektir. Devam etmek istiyor musunuz?', 'Sıfırla', true))) return;
        StocklyDB.resetDemoData();
        toast('Tüm veriler sıfırlandı.', 'success');
        if (typeof onDataReset === 'function') { onDataReset(); refreshSidebarBadge(); } else { window.location.reload(); }
      });
    }

    const backupBtn = document.getElementById('btn-backup-json');
    if (backupBtn) {
      backupBtn.addEventListener('click', () => {
        const blob = new Blob([StocklyDB.exportDatabaseJson()], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `stockly-yedek-${StocklyUtils.formatLocalDateKey(new Date())}.json`;
        link.click();
        URL.revokeObjectURL(url);
      });
    }

    const restoreBtn = document.getElementById('btn-restore-json');
    const restoreInput = document.getElementById('input-restore-json');
    if (restoreBtn && restoreInput) {
      restoreBtn.addEventListener('click', () => restoreInput.click());
      restoreInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          StocklyDB.importDatabaseJson(await file.text());
          window.location.reload();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    refreshSidebarBadge();
  }

  function showMovementReceipt(movementId) {
    const m = StocklyDB.getMovementById(movementId);
    if (!m) return;
    let backdrop = document.getElementById('stockly-receipt-modal');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'stockly-receipt-modal';
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `<div class="modal-dialog"><div class="modal-header"><h3 class="modal-title" id="receipt-modal-title"></h3><button type="button" class="modal-close" id="receipt-modal-x">×</button></div><div class="modal-body" id="receipt-modal-body"></div><div class="modal-footer no-print"><button type="button" class="btn btn-primary" id="receipt-modal-close">Kapat</button></div></div>`;
      document.body.appendChild(backdrop);
      const close = () => backdrop.classList.remove('open');
      backdrop.querySelector('#receipt-modal-x').onclick = close;
      backdrop.querySelector('#receipt-modal-close').onclick = close;
    }
    backdrop.querySelector('#receipt-modal-title').textContent = `Operasyon Fişi — ${m.txNo}`;
    backdrop.querySelector('#receipt-modal-body').innerHTML = `<p><strong>Ürün:</strong> ${escapeHtml(m.productSku)} - ${escapeHtml(m.productName)}</p><p><strong>Depo:</strong> ${escapeHtml(m.warehouseName)} (${escapeHtml(m.locationCode)})</p><p><strong>Miktar:</strong> ${formatNumber(m.quantity)} ${escapeHtml(m.unit)}</p>`;
    backdrop.classList.add('open');
  }

  global.StocklyUI = {
    initShell, refreshSidebarBadge, toast, confirm, showMovementReceipt,
    escapeHtml, formatNumber, formatCurrency, formatPercent, formatDateTime, formatDate,
    getStockBadge, getMovementBadge, getQueryParam, exportCsv
  };
})(window);

