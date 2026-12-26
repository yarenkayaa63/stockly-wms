/**
 * Stockly WMS - Dashboard Modülü
 * Gerçek stok ve hareket kayıtlarından KPI, doluluk, kritik uyarılar ve Chart.js grafiklerini üretir.
 */
(function () {
  'use strict';

  const charts = {
    dailyFlow: null,
    categoryValue: null,
    warehouseValue: null
  };

  function destroyCharts() {
    Object.keys(charts).forEach((k) => {
      if (charts[k]) {
        charts[k].destroy();
        charts[k] = null;
      }
    });
  }

  function renderKpis(stats) {
    const el = document.getElementById('dashboard-kpis');
    if (!el) return;

    const { formatNumber, formatCurrency, formatPercent } = StocklyUI;

    el.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Toplam Ürün Çeşidi</span>
          <span class="kpi-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
          </span>
        </div>
        <div class="kpi-value">${formatNumber(stats.totalProductTypes)}</div>
        <div class="kpi-sub">${stats.warehouses.length} aktif/tanımlı depoda</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Toplam Stok Miktarı</span>
          <span class="kpi-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>
          </span>
        </div>
        <div class="kpi-value">${formatNumber(stats.totalStockUnits)}</div>
        <div class="kpi-sub">Toplam değer: ${formatCurrency(stats.totalStockValue)}</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Kritik Stok Uyarıları</span>
          <span class="kpi-icon ${stats.criticalCount > 0 ? 'danger' : ''}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          </span>
        </div>
        <div class="kpi-value">${formatNumber(stats.criticalCount)}</div>
        <div class="kpi-sub">${stats.outOfStockCount} ürün tamamen tükendi</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Genel Depo Doluluğu</span>
          <span class="kpi-icon ${stats.overallOccupancy >= 85 ? 'warn' : ''}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/></svg>
          </span>
        </div>
        <div class="kpi-value">${formatPercent(stats.overallOccupancy)}</div>
        <div class="kpi-sub">Toplam kapasite: ${formatNumber(stats.totalCapacity)} birim</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Bugünkü Giriş / Çıkış</span>
          <span class="kpi-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
          </span>
        </div>
        <div class="kpi-value">+${formatNumber(stats.todayInbound)} / -${formatNumber(stats.todayOutbound)}</div>
        <div class="kpi-sub">Bugün toplam ${formatNumber(stats.todayOpsCount)} operasyon</div>
      </div>
    `;
  }

  function renderWarehouseOccupancy(stats) {
    const container = document.getElementById('dashboard-warehouse-occupancy');
    if (!container) return;

    const { escapeHtml, formatNumber, formatPercent } = StocklyUI;
    if (!stats.warehouses.length) {
      container.innerHTML = '<div class="empty-state">Tanımlı depo bulunamadı.</div>';
      return;
    }

    container.innerHTML = stats.warehouses
      .map((wh) => {
        let barClass = '';
        if (wh.occupancyRate >= 90) barClass = 'danger';
        else if (wh.occupancyRate >= 75) barClass = 'warn';

        return `
          <div style="margin-bottom: 14px;">
            <div class="flex-between" style="margin-bottom: 5px;">
              <div>
                <a href="warehouses.html?warehouseId=${encodeURIComponent(wh.id)}" class="fw-600" style="color:var(--text-primary);">
                  ${escapeHtml(wh.name)}
                </a>
                <span class="muted small"> (${escapeHtml(wh.code)})</span>
              </div>
              <div class="small fw-600">
                ${formatNumber(wh.totalStock)} / ${formatNumber(wh.capacity)} birim
                <span class="muted">(${formatPercent(wh.occupancyRate)})</span>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${barClass}" style="width: ${wh.occupancyRate.toFixed(1)}%;"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderCriticalTable(stats) {
    const tbody = document.getElementById('dashboard-critical-body');
    if (!tbody) return;
    const { escapeHtml, formatNumber, getStockBadge } = StocklyUI;

    if (!stats.criticalProducts.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5">
            <div class="empty-state" style="padding:22px;">
              <p class="empty-state-title">Kritik seviyede ürün bulunmuyor</p>
              <span class="small">Tüm ürünlerin stokları minimum seviyenin üzerinde.</span>
            </div>
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = stats.criticalProducts
      .slice(0, 7)
      .map(
        (p) => `
        <tr>
          <td>
            <div class="fw-600">${escapeHtml(p.name)}</div>
            <div class="mono muted">${escapeHtml(p.sku)}</div>
          </td>
          <td class="text-right fw-700">${formatNumber(p.totalStock)} ${escapeHtml(p.unit)}</td>
          <td class="text-right muted">${formatNumber(p.minStock)}</td>
          <td>${getStockBadge(p)}</td>
          <td class="text-right">
            <a href="operations.html?type=inbound&productId=${encodeURIComponent(p.id)}" class="btn btn-secondary btn-sm">Mal Kabul</a>
          </td>
        </tr>
      `
      )
      .join('');
  }

  function renderRecentMovements(stats) {
    const tbody = document.getElementById('dashboard-recent-body');
    if (!tbody) return;
    const { escapeHtml, formatNumber, formatDateTime, getMovementBadge } = StocklyUI;

    if (!stats.recentMovements.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5">
            <div class="empty-state" style="padding:22px;">Henüz stok hareketi yok.</div>
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = stats.recentMovements
      .map((m) => {
        let qtyText = `${formatNumber(m.quantity)} ${m.unit || ''}`;
        let qtyClass = '';
        if (m.type === 'inbound') {
          qtyText = `+${qtyText}`;
          qtyClass = 'color: var(--success-text);';
        } else if (m.type === 'outbound') {
          qtyText = `-${qtyText}`;
          qtyClass = 'color: var(--danger-text);';
        } else if (m.type === 'count' || m.type === 'adjustment') {
          const sign = m.delta > 0 ? '+' : m.delta < 0 ? '-' : '';
          qtyText = `${sign}${formatNumber(Math.abs(m.delta))} ${m.unit || ''}`;
          qtyClass = m.delta < 0 ? 'color: var(--danger-text);' : m.delta > 0 ? 'color: var(--success-text);' : '';
        }

        const whDisplay =
          m.type === 'transfer' && m.targetWarehouseName
            ? `${escapeHtml(m.warehouseName)} → ${escapeHtml(m.targetWarehouseName)}`
            : escapeHtml(m.warehouseName);

        return `
          <tr>
            <td>
              <button type="button" class="btn btn-ghost btn-sm mono fw-700" style="padding:0 4px; height:auto; color:var(--accent);" data-receipt-id="${escapeHtml(m.id)}">${escapeHtml(m.txNo)}</button>
              <div class="small muted">${formatDateTime(m.createdAt)}</div>
            </td>
            <td>${getMovementBadge(m.type)}</td>
            <td>
              <div class="fw-600">${escapeHtml(m.productName)}</div>
              <div class="mono muted">${escapeHtml(m.productSku)}</div>
            </td>
            <td class="small">${whDisplay}</td>
            <td class="text-right fw-700" style="${qtyClass}">${escapeHtml(qtyText)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function renderChartFallback(canvasId, message) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !canvas.parentElement) return;
    canvas.parentElement.innerHTML = `<div class="empty-state">${StocklyUI.escapeHtml(message)}</div>`;
  }

  function renderCharts(stats) {
    destroyCharts();

    if (typeof window.Chart === 'undefined') {
      renderChartFallback('chart-daily-flow', 'Grafik kütüphanesi çevrimdışı modda yüklenemedi; tablo ve özet metrikler aktiftir.');
      renderChartFallback('chart-category-value', 'Grafik kütüphanesi çevrimdışı modda yüklenemedi.');
      renderChartFallback('chart-warehouse-value', 'Grafik kütüphanesi çevrimdışı modda yüklenemedi.');
      return;
    }

    const commonFont = {
      family: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      size: 11.5
    };

    // 1. Son 7 Gün Giriş / Çıkış
    const ctxDaily = document.getElementById('chart-daily-flow');
    if (ctxDaily) {
      charts.dailyFlow = new Chart(ctxDaily, {
        type: 'bar',
        data: {
          labels: stats.dailySeries.map((d) => d.label),
          datasets: [
            {
              label: 'Stok Girişi (Birim)',
              data: stats.dailySeries.map((d) => d.inbound),
              backgroundColor: '#145337',
              borderRadius: 4,
              barPercentage: 0.72
            },
            {
              label: 'Stok Çıkışı (Birim)',
              data: stats.dailySeries.map((d) => d.outbound),
              backgroundColor: '#6b7280',
              borderRadius: 4,
              barPercentage: 0.72
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'top',
              align: 'end',
              labels: { boxWidth: 12, font: commonFont, color: '#454e49' }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { font: commonFont, color: '#5a645e' }
            },
            y: {
              beginAtZero: true,
              grid: { color: '#eceee9' },
              ticks: { font: commonFont, color: '#5a645e' }
            }
          }
        }
      });
    }

    // 2. Kategori Bazlı Stok Değeri
    const ctxCategory = document.getElementById('chart-category-value');
    if (ctxCategory) {
      const palette = ['#145337', '#256b4c', '#3c8564', '#5c9d7e', '#84b79e', '#374151'];
      charts.categoryValue = new Chart(ctxCategory, {
        type: 'doughnut',
        data: {
          labels: stats.categoryBreakdown.map((c) => c.category),
          datasets: [
            {
              data: stats.categoryBreakdown.map((c) => c.value),
              backgroundColor: palette,
              borderColor: '#ffffff',
              borderWidth: 2
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: {
              position: 'right',
              labels: { boxWidth: 12, font: commonFont, color: '#454e49' }
            },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.label}: ${StocklyUI.formatCurrency(ctx.parsed)}`
              }
            }
          }
        }
      });
    }

    // 3. Depo Bazlı Stok Değeri
    const ctxWh = document.getElementById('chart-warehouse-value');
    if (ctxWh) {
      charts.warehouseValue = new Chart(ctxWh, {
        type: 'bar',
        data: {
          labels: stats.warehouses.map((w) => w.name),
          datasets: [
            {
              label: 'Stok Değeri (₺)',
              data: stats.warehouses.map((w) => w.totalValue),
              backgroundColor: '#1e3a2f',
              borderRadius: 4,
              barThickness: 28
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => `Toplam Değer: ${StocklyUI.formatCurrency(ctx.parsed.x)}`
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: '#eceee9' },
              ticks: {
                font: commonFont,
                color: '#5a645e',
                callback: (val) => StocklyUI.formatCurrency(val)
              }
            },
            y: {
              grid: { display: false },
              ticks: { font: commonFont, color: '#1e2420' }
            }
          }
        }
      });
    }
  }

  function renderWarehousePerformance(stats) {
    const tbody = document.getElementById('dashboard-wh-perf-body');
    if (!tbody) return;
    const { escapeHtml, formatNumber } = StocklyUI;

    if (!stats.warehousePerformance || !stats.warehousePerformance.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Depo performans verisi yok.</td></tr>';
      return;
    }

    tbody.innerHTML = stats.warehousePerformance
      .map(
        (wp) => `
        <tr>
          <td>
            <a href="warehouses.html?warehouseId=${encodeURIComponent(wp.id)}" class="fw-600">${escapeHtml(wp.name)}</a>
            <span class="mono muted small"> (${escapeHtml(wp.code)})</span>
          </td>
          <td class="text-right fw-700">${formatNumber(wp.opsCount)}</td>
          <td class="text-right fw-600" style="color:var(--success-text);">+${formatNumber(wp.inbound)}</td>
          <td class="text-right fw-600" style="color:var(--danger-text);">-${formatNumber(wp.outbound)}</td>
          <td class="text-right small">
            <span style="color:var(--info-text);">+${formatNumber(wp.transferIn)}</span> /
            <span class="muted">-${formatNumber(wp.transferOut)}</span>
          </td>
        </tr>
      `
      )
      .join('');
  }

  function renderDashboard() {
    const stats = StocklyDB.getDashboardStats();
    renderKpis(stats);
    renderWarehouseOccupancy(stats);
    renderCriticalTable(stats);
    renderRecentMovements(stats);
    renderWarehousePerformance(stats);
    renderCharts(stats);
  }

  document.addEventListener('DOMContentLoaded', () => {
    StocklyUI.initShell({
      activeNav: 'dashboard',
      title: 'Dashboard',
      subtitle: 'Depo operasyonları, stok seviyeleri ve finansal envanter özeti',
      onDataReset: renderDashboard
    });
    const recentBody = document.getElementById('dashboard-recent-body');
    if (recentBody) {
      recentBody.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-receipt-id]');
        if (!btn) return;
        StocklyUI.showMovementReceipt(btn.getAttribute('data-receipt-id'));
      });
    }
    renderDashboard();
  });
})();
