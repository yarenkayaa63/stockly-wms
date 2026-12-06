/**
 * Stockly WMS - Ortak Arayüz İskeleti ve Yardımcı Modül
 * Tüm sayfalarda ortak navigasyon, üst bar, global arama, bildirimler,
 * onay pencereleri ve biçimlendirme araçlarını sağlar.
 */
(function (global) {
  'use strict';

  const NAV_ITEMS = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      href: 'index.html',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>'
    },
    {
      id: 'products',
      label: 'Ürün Yönetimi',
      href: 'products.html',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>'
    },
    {
      id: 'warehouses',
      label: 'Depo Yönetimi',
      href: 'warehouses.html',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg>'
    },
    {
      id: 'operations',
      label: 'Stok Operasyonları',
      href: 'operations.html',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>'
    },
    {
      id: 'movements',
      label: 'Stok Hareketleri',
      href: 'movements.html',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>'
    },
    {
      id: 'reports',
      label: 'Raporlama',
      href: 'reports.html',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>'
    }
  ];

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(val) {
    return new Intl.NumberFormat('tr-TR').format(Number(val) || 0);
  }

  function formatCurrency(val) {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      maximumFractionDigits: 0
    }).format(Number(val) || 0);
  }

  function formatPercent(val) {
    return `%${(Number(val) || 0).toFixed(1).replace('.', ',')}`;
  }

  function formatDateTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  function getStockBadge(product) {
    if (product.totalStock === 0) {
      return '<span class="badge badge-danger">Tükendi</span>';
    }
    if (product.totalStock <= product.minStock) {
      return '<span class="badge badge-warning">Kritik Stok</span>';
    }
    return '<span class="badge badge-success">Normal</span>';
  }

  function getMovementBadge(type) {
    const meta = StocklyDB.MOVEMENT_TYPES[type] || { label: type, badge: 'badge-neutral' };
    return `<span class="badge ${meta.badge}">${escapeHtml(meta.label)}</span>`;
  }

  function getQueryParam(key) {
    const params = new URLSearchParams(window.location.search);
    return params.get(key);
  }

  /**
   * Excel uyumlu UTF-8 BOM + noktalı virgül ayraçlı CSV indirir.
   */
  function exportCsv(filename, headers, rows) {
    const escapeCell = (val) => {
      const s = String(val == null ? '' : val).replace(/"/g, '""');
      return `"${s}"`;
    };
    const lines = [
      headers.map(escapeCell).join(';'),
      ...rows.map((r) => r.map(escapeCell).join(';'))
    ];
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // Toast bildirim yöneticisi
  function ensureToastContainer() {
    let el = document.getElementById('stockly-toast-container');
    if (!el) {
      el = document.createElement('div');
      el.id = 'stockly-toast-container';
      el.className = 'toast-container';
      document.body.appendChild(el);
    }
    return el;
  }

  function toast(message, type = 'success', duration = 3800) {
    const container = ensureToastContainer();
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    item.innerHTML = `
      <div>${escapeHtml(message)}</div>
      <button type="button" class="toast-close" aria-label="Kapat">&times;</button>
    `;
    const closeBtn = item.querySelector('.toast-close');
    const remove = () => {
      if (item.parentNode) item.parentNode.removeChild(item);
    };
    closeBtn.addEventListener('click', remove);
    container.appendChild(item);
    if (duration > 0) {
      setTimeout(remove, duration);
    }
  }

  // Genel onay modalı
  function confirm(title, message, confirmLabel = 'Onayla', isDanger = true) {
    return new Promise((resolve) => {
      let backdrop = document.getElementById('stockly-confirm-modal');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'stockly-confirm-modal';
        backdrop.className = 'modal-backdrop';
        backdrop.innerHTML = `
          <div class="modal-dialog" style="max-width: 440px;">
            <div class="modal-header">
              <h3 class="modal-title" id="confirm-modal-title"></h3>
              <button type="button" class="modal-close" id="confirm-modal-x">&times;</button>
            </div>
            <div class="modal-body">
              <p id="confirm-modal-msg" style="margin:0; color: var(--text-secondary);"></p>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" id="confirm-modal-cancel">Vazgeç</button>
              <button type="button" class="btn" id="confirm-modal-ok"></button>
            </div>
          </div>
        `;
        document.body.appendChild(backdrop);
      }

      const titleEl = backdrop.querySelector('#confirm-modal-title');
      const msgEl = backdrop.querySelector('#confirm-modal-msg');
      const okBtn = backdrop.querySelector('#confirm-modal-ok');
      const cancelBtn = backdrop.querySelector('#confirm-modal-cancel');
      const xBtn = backdrop.querySelector('#confirm-modal-x');

      titleEl.textContent = title;
      msgEl.textContent = message;
      okBtn.textContent = confirmLabel;
      okBtn.className = `btn ${isDanger ? 'btn-danger-solid' : 'btn-primary'}`;
      backdrop.classList.add('open');

      const cleanup = (result) => {
        backdrop.classList.remove('open');
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        xBtn.onclick = null;
        backdrop.onclick = null;
        resolve(result);
      };

      okBtn.onclick = () => cleanup(true);
      cancelBtn.onclick = () => cleanup(false);
      xBtn.onclick = () => cleanup(false);
      backdrop.onclick = (e) => {
        if (e.target === backdrop) cleanup(false);
      };
    });
  }

  function refreshSidebarBadge() {
    const badge = document.getElementById('sidebar-critical-badge');
    if (!badge) return;
    const products = StocklyDB.getProducts();
    const crit = products.filter((p) => p.stockStatus === 'critical' || p.stockStatus === 'out').length;
    if (crit > 0) {
      badge.textContent = crit;
      badge.className = 'nav-badge alert';
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'none';
    }
  }

  /**
   * Sayfa kabuğunu (Sidebar + Topbar) oluşturur
   */
  function initShell(options) {
    const { activeNav, title, subtitle, onOperatorChange, onDataReset } = options;

    const sidebarEl = document.getElementById('app-sidebar');
    const topbarEl = document.getElementById('app-topbar');
    const overlayEl = document.getElementById('sidebar-overlay');

    if (sidebarEl) {
      sidebarEl.innerHTML = `
        <div class="sidebar-brand">
          <div class="brand-mark">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/>
              <path d="m3.3 7 8.7 5 8.7-5"/>
              <path d="M12 22V12"/>
            </svg>
          </div>
          <div class="brand-text">
            <span class="brand-name">STOCKLY</span>
            <span class="brand-sub">Warehouse Management</span>
          </div>
        </div>
        <nav class="sidebar-nav" aria-label="Ana Menü">
          <div class="nav-section-label">Operasyon & Yönetim</div>
          ${NAV_ITEMS.map((item) => {
            const isActive = item.id === activeNav;
            const badgeHtml =
              item.id === 'products'
                ? '<span id="sidebar-critical-badge" class="nav-badge alert" style="display:none;">0</span>'
                : '';
            return `
              <a href="${item.href}" class="nav-link ${isActive ? 'active' : ''}">
                ${item.icon}
                <span>${escapeHtml(item.label)}</span>
                ${badgeHtml}
              </a>
            `;
          }).join('')}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-footer-row" style="margin-bottom:8px;">
            <span class="storage-pill">
              <span class="storage-dot"></span>
              LocalStorage Aktif
            </span>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-reset-demo" style="color:#c9d1cd; padding:0 6px; height:24px;" title="Demo verilerini başlangıç durumuna döndür">
              Sıfırla
            </button>
          </div>
          <div class="sidebar-footer-row">
            <button type="button" class="btn btn-ghost btn-sm" id="btn-backup-json" style="color:#b7c2bc; padding:0 6px; height:24px; font-size:11.5px;" title="Tüm verileri JSON olarak indir">
              ↓ Yedek Al
            </button>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-restore-json" style="color:#b7c2bc; padding:0 6px; height:24px; font-size:11.5px;" title="JSON yedeğini geri yükle">
              ↑ Yükle
            </button>
            <input type="file" id="input-restore-json" accept="application/json,.json" style="display:none;">
          </div>
        </div>
      `;
    }

    if (topbarEl) {
      const activeOp = StocklyDB.getActiveOperator();
      topbarEl.innerHTML = `
        <div class="topbar-left">
          <button type="button" class="menu-toggle-btn" id="btn-mobile-menu" aria-label="Menüyü Aç">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
            </svg>
          </button>
          <div class="page-heading">
            <h1 class="page-title">${escapeHtml(title)}</h1>
            <p class="page-subtitle">${escapeHtml(subtitle || '')}</p>
          </div>
        </div>
        <div class="topbar-right">
          <div class="global-search-wrap">
            <svg class="global-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input type="search" id="global-search-input" class="global-search-input" placeholder="SKU, ürün, depo veya işlem no ara..." autocomplete="off">
            <div id="global-search-dropdown" class="search-dropdown"></div>
          </div>
          <div class="operator-box" title="Aktif İşlem Operatörü">
            <div class="operator-avatar" id="topbar-op-avatar">${escapeHtml(activeOp.initials)}</div>
            <select id="topbar-op-select" class="operator-select" aria-label="Aktif Operatör">
              ${StocklyDB.OPERATORS.map(
                (op) =>
                  `<option value="${op.id}" ${op.id === activeOp.id ? 'selected' : ''}>${escapeHtml(op.name)}</option>`
              ).join('')}
            </select>
          </div>
        </div>
      `;
    }

    // Mobil menü kontrolü
    const mobileBtn = document.getElementById('btn-mobile-menu');
    const closeSidebar = () => {
      if (sidebarEl) sidebarEl.classList.remove('open');
      if (overlayEl) overlayEl.classList.remove('open');
    };
    if (mobileBtn && sidebarEl && overlayEl) {
      mobileBtn.addEventListener('click', () => {
        sidebarEl.classList.toggle('open');
        overlayEl.classList.toggle('open');
      });
      overlayEl.addEventListener('click', closeSidebar);
    }

    // Operatör değişimi
    const opSelect = document.getElementById('topbar-op-select');
    const opAvatar = document.getElementById('topbar-op-avatar');
    if (opSelect) {
      opSelect.addEventListener('change', () => {
        const updated = StocklyDB.setActiveOperator(opSelect.value);
        if (opAvatar) opAvatar.textContent = updated.initials;
        toast(`Aktif kullanıcı "${updated.name}" olarak güncellendi.`, 'success');
        if (typeof onOperatorChange === 'function') onOperatorChange(updated);
      });
    }

    // Demo sıfırlama
    const resetBtn = document.getElementById('btn-reset-demo');
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        const ok = await confirm(
          'Demo Verilerini Sıfırla',
          'Mevcut tüm ürün, depo, stok ve hareket kayıtları silinip başlangıç demo verileri yeniden yüklenecektir. Devam etmek istiyor musunuz?',
          'Verileri Sıfırla',
          true
        );
        if (!ok) return;
        StocklyDB.resetDemoData();
        toast('Demo verileri başlangıç durumuna sıfırlandı.', 'success');
        if (typeof onDataReset === 'function') {
          onDataReset();
          refreshSidebarBadge();
        } else {
          window.location.reload();
        }
      });
    }

    // JSON Yedek Alma & Geri Yükleme
    const backupBtn = document.getElementById('btn-backup-json');
    if (backupBtn) {
      backupBtn.addEventListener('click', () => {
        const json = StocklyDB.exportDatabaseJson();
        const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `stockly-yedek-${StocklyUtils.formatLocalDateKey(new Date())}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast('Sistem yedeği JSON olarak indirildi.', 'success');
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
          const text = await file.text();
          const ok = await confirm(
            'Yedeği Geri Yükle',
            `"${file.name}" dosyasındaki veriler mevcut verilerin üzerine yazılacaktır. Devam etmek istiyor musunuz?`,
            'Yedeği Yükle',
            false
          );
          if (!ok) {
            restoreInput.value = '';
            return;
          }
          StocklyDB.importDatabaseJson(text);
          toast('Yedek dosyası başarıyla geri yüklendi.', 'success');
          if (typeof onDataReset === 'function') {
            onDataReset();
            refreshSidebarBadge();
          } else {
            window.location.reload();
          }
        } catch (err) {
          toast(err.message, 'error', 5000);
        } finally {
          restoreInput.value = '';
        }
      });
    }

    // Global arama
    const searchInput = document.getElementById('global-search-input');
    const searchDropdown = document.getElementById('global-search-dropdown');
    if (searchInput && searchDropdown) {
      const renderSearch = () => {
        const q = searchInput.value.trim();
        if (!q) {
          searchDropdown.classList.remove('open');
          searchDropdown.innerHTML = '';
          return;
        }
        const res = StocklyDB.globalSearch(q);
        const total = res.products.length + res.warehouses.length + res.movements.length;
        if (total === 0) {
          searchDropdown.innerHTML = '<div style="padding:14px; text-align:center; color:var(--text-muted); font-size:12.5px;">Sonuç bulunamadı.</div>';
          searchDropdown.classList.add('open');
          return;
        }

        let html = '';
        if (res.products.length) {
          html += '<div class="search-group-title">Ürünler</div>';
          html += res.products
            .map(
              (p) => `
              <a class="search-result-item" href="products.html?q=${encodeURIComponent(p.sku)}">
                <div class="search-result-main">
                  <div class="search-result-title">${escapeHtml(p.name)}</div>
                  <div class="search-result-meta">${escapeHtml(p.sku)} • ${escapeHtml(p.category)}</div>
                </div>
                <span class="badge badge-neutral">${formatNumber(p.totalStock)} ${escapeHtml(p.unit)}</span>
              </a>`
            )
            .join('');
        }
        if (res.warehouses.length) {
          html += '<div class="search-group-title">Depolar</div>';
          html += res.warehouses
            .map(
              (w) => `
              <a class="search-result-item" href="warehouses.html?warehouseId=${encodeURIComponent(w.id)}">
                <div class="search-result-main">
                  <div class="search-result-title">${escapeHtml(w.name)}</div>
                  <div class="search-result-meta">${escapeHtml(w.code)} • ${escapeHtml(w.address)}</div>
                </div>
                <span class="badge badge-success">${formatPercent(w.occupancyRate)}</span>
              </a>`
            )
            .join('');
        }
        if (res.movements.length) {
          html += '<div class="search-group-title">Stok Hareketleri</div>';
          html += res.movements
            .map(
              (m) => `
              <a class="search-result-item" href="movements.html?q=${encodeURIComponent(m.txNo)}">
                <div class="search-result-main">
                  <div class="search-result-title">${escapeHtml(m.txNo)} — ${escapeHtml(m.productName)}</div>
                  <div class="search-result-meta">${escapeHtml(m.warehouseName)} • ${formatDateTime(m.createdAt)}</div>
                </div>
                ${getMovementBadge(m.type)}
              </a>`
            )
            .join('');
        }
        searchDropdown.innerHTML = html;
        searchDropdown.classList.add('open');
      };

      searchInput.addEventListener('input', renderSearch);
      searchInput.addEventListener('focus', renderSearch);
      document.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !searchDropdown.contains(e.target)) {
          searchDropdown.classList.remove('open');
        }
      });
    }

    refreshSidebarBadge();

    // ESC tuşuyla açık modalı ve arama menüsünü kapat
    if (!document.body.dataset.stocklyEscBound) {
      document.body.dataset.stocklyEscBound = '1';
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const openModals = document.querySelectorAll('.modal-backdrop.open');
        openModals.forEach((m) => m.classList.remove('open'));
        const dd = document.getElementById('global-search-dropdown');
        if (dd) dd.classList.remove('open');
      });
    }
  }

  function showMovementReceipt(movementId) {
    const m = StocklyDB.getMovementById(movementId);
    if (!m) {
      toast('Operasyon fişi bulunamadı.', 'error');
      return;
    }

    let backdrop = document.getElementById('stockly-receipt-modal');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'stockly-receipt-modal';
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `
        <div class="modal-dialog">
          <div class="modal-header">
            <h3 class="modal-title" id="receipt-modal-title">Operasyon Fişi</h3>
            <button type="button" class="modal-close" id="receipt-modal-x">&times;</button>
          </div>
          <div class="modal-body" id="receipt-modal-body"></div>
          <div class="modal-footer no-print">
            <button type="button" class="btn btn-secondary" id="receipt-modal-print">Fişi Yazdır</button>
            <button type="button" class="btn btn-primary" id="receipt-modal-close">Kapat</button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);
      const close = () => backdrop.classList.remove('open');
      backdrop.querySelector('#receipt-modal-x').addEventListener('click', close);
      backdrop.querySelector('#receipt-modal-close').addEventListener('click', close);
      backdrop.querySelector('#receipt-modal-print').addEventListener('click', () => window.print());
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
    }

    const totalVal = (Number(m.quantity) || 0) * (Number(m.unitPrice) || 0);
    const qtyLabel =
      m.type === 'inbound'
        ? `+${formatNumber(m.quantity)} ${escapeHtml(m.unit)}`
        : m.type === 'outbound'
        ? `-${formatNumber(m.quantity)} ${escapeHtml(m.unit)}`
        : m.type === 'count' || m.type === 'adjustment'
        ? `${m.delta > 0 ? '+' : m.delta < 0 ? '-' : ''}${formatNumber(Math.abs(m.delta))} ${escapeHtml(m.unit)}`
        : `${formatNumber(m.quantity)} ${escapeHtml(m.unit)}`;

    backdrop.querySelector('#receipt-modal-title').textContent = `Operasyon Fişi — ${m.txNo}`;
    backdrop.querySelector('#receipt-modal-body').innerHTML = `
      <div class="flex-between" style="margin-bottom:12px;">
        <div>
          <div class="mono fw-700" style="font-size:16px;">${escapeHtml(m.txNo)}</div>
          <div class="small muted">${formatDateTime(m.createdAt)}</div>
        </div>
        ${getMovementBadge(m.type)}
      </div>
      <div class="context-box" style="background:var(--bg-main); padding:12px 14px; border-radius:var(--radius-sm);">
        <div class="context-row">
          <span class="context-label">Ürün</span>
          <span class="context-val">${escapeHtml(m.productSku)} — ${escapeHtml(m.productName)}</span>
        </div>
        <div class="context-row">
          <span class="context-label">${m.type === 'transfer' ? 'Kaynak Depo / Raf' : 'Depo / Raf'}</span>
          <span class="context-val">${escapeHtml(m.warehouseName)} (${escapeHtml(m.locationCode)})</span>
        </div>
        ${
          m.type === 'transfer' && m.targetWarehouseName
            ? `<div class="context-row">
                <span class="context-label">Hedef Depo / Raf</span>
                <span class="context-val">${escapeHtml(m.targetWarehouseName)} (${escapeHtml(m.targetLocationCode)})</span>
              </div>`
            : ''
        }
        <div class="context-row">
          <span class="context-label">İşlem Miktarı</span>
          <span class="context-val">${qtyLabel}</span>
        </div>
        <div class="context-row">
          <span class="context-label">Bakiye Değişimi (${escapeHtml(m.locationCode)})</span>
          <span class="context-val mono">${formatNumber(m.previousStock)} → ${formatNumber(m.newStock)} ${escapeHtml(m.unit)}</span>
        </div>
        ${
          m.type === 'transfer' && m.targetNewStock != null
            ? `<div class="context-row">
                <span class="context-label">Hedef Bakiye (${escapeHtml(m.targetLocationCode)})</span>
                <span class="context-val mono">${formatNumber(m.targetPreviousStock)} → ${formatNumber(m.targetNewStock)} ${escapeHtml(m.unit)}</span>
              </div>`
            : ''
        }
        <div class="context-row">
          <span class="context-label">İşlem Maliyet Tutarı</span>
          <span class="context-val">${formatCurrency(totalVal)}</span>
        </div>
        <div class="context-row">
          <span class="context-label">Operatör</span>
          <span class="context-val">${escapeHtml(m.user)}</span>
        </div>
        <div class="context-row">
          <span class="context-label">İrsaliye / Belge No</span>
          <span class="context-val mono">${escapeHtml(m.reference || '-')}</span>
        </div>
        <div class="context-row">
          <span class="context-label">Açıklama</span>
          <span class="context-val" style="font-weight:500; text-align:right; max-width:65%;">${escapeHtml(m.note || '-')}</span>
        </div>
      </div>
    `;

    backdrop.classList.add('open');
  }

  global.StocklyUI = {
    initShell,
    refreshSidebarBadge,
    toast,
    confirm,
    showMovementReceipt,
    escapeHtml,
    formatNumber,
    formatCurrency,
    formatPercent,
    formatDateTime,
    formatDate,
    getStockBadge,
    getMovementBadge,
    getQueryParam,
    exportCsv
  };
})(window);
