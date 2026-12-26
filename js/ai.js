/**
 * Stockly WMS - Yapay Zekâ Merkezi (FastAPI Multi-Modal AI İstemcisi)
 */
(function () {
  'use strict';

  const AI_URL_KEY = 'stockly_ai_base_url';
  const { escapeHtml, formatNumber, toast } = StocklyUI;

  let activeTab = 'vision';

  function getEl(id) {
    return document.getElementById(id);
  }

  function getBaseUrl() {
    const saved = window.localStorage.getItem(AI_URL_KEY);
    return (saved || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  }

  function setBaseUrl(url) {
    const clean = String(url || '').trim().replace(/\/+$/, '') || 'http://127.0.0.1:8000';
    window.localStorage.setItem(AI_URL_KEY, clean);
    return clean;
  }

  async function apiFetch(path, options = {}, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${getBaseUrl()}${path}`, {
        ...options,
        signal: controller.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status} hatası`);
      }
      return data;
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error('AI servisi zaman aşımına uğradı.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function checkHealth(silent = false) {
    const badge = getEl('ai-status-badge');
    const modEl = getEl('ai-modules-list');
    const docEl = getEl('ai-docs-list');
    const banner = getEl('ai-offline-banner');

    badge.className = 'badge badge-neutral';
    badge.textContent = 'Kontrol ediliyor...';

    try {
      const info = await apiFetch('/', { method: 'GET' }, 4000);
      badge.className = 'badge badge-success';
      badge.textContent = 'AI Servisi Çevrimiçi';
      banner.style.display = 'none';
      modEl.textContent = (info.modules || []).join(', ') || '-';
      docEl.textContent = (info.loaded_docs && info.loaded_docs.length)
        ? info.loaded_docs.join(', ')
        : 'Henüz doküman yok';
      if (!silent) toast('AI servisine bağlantı başarılı.', 'success');
    } catch (err) {
      badge.className = 'badge badge-danger';
      badge.textContent = 'Bağlantı Kurulamadı';
      banner.style.display = 'block';
      modEl.textContent = '-';
      docEl.textContent = '-';
      if (!silent) toast('AI servisine ulaşılamadı. Servisin çalıştığından emin olun.', 'error');
    }
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('#ai-tabs .tab-btn').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-ai-tab') === tab);
    });
    ['vision', 'forecast', 'rag', 'agent'].forEach((name) => {
      const panel = getEl(`panel-${name}`);
      if (panel) panel.style.display = name === tab ? 'grid' : 'none';
    });
  }

  // --- 2. MODÜL: ÜRÜN & SATIŞ SERİSİ HAZIRLAMA ---
  function populateForecastProducts() {
    const sel = getEl('fc-product');
    const products = StocklyDB.getProducts();
    if (!products.length) {
      sel.innerHTML = '<option value="">Kayıtlı ürün bulunamadı</option>';
      getEl('fc-stock').value = '0';
      getEl('fc-sales').value = '';
      return;
    }
    sel.innerHTML = products
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.sku)} — ${escapeHtml(p.name)} (Stok: ${formatNumber(p.totalStock)})</option>`)
      .join('');
    onForecastProductChange();
  }

  function onForecastProductChange() {
    const prdId = getEl('fc-product').value;
    const product = StocklyDB.getProductById(prdId);
    if (!product) return;

    getEl('fc-stock').value = String(product.totalStock);

    // Son 7 günün gerçek çıkış hareketlerinden günlük satış/tüketim serisi çıkar
    const movements = StocklyDB.getMovements().filter((m) => m.productId === prdId);
    const series = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = StocklyUtils.formatLocalDateKey(d);
      let dayOut = 0;
      movements.forEach((m) => {
        if (StocklyUtils.formatLocalDateKey(m.createdAt) === key) {
          if (m.type === 'outbound') dayOut += m.quantity;
          else if ((m.type === 'adjustment' || m.type === 'count') && m.delta < 0) {
            dayOut += Math.abs(m.delta);
          }
        }
      });
      series.push(dayOut);
    }

    // Eğer son 7 günde yeterli çıkış hareketi yoksa örnek seri öner
    const hasData = series.some((v) => v > 0);
    getEl('fc-sales').value = hasData ? series.join(', ') : '5, 7, 6, 8, 9, 10, 12';
  }

  function bindEvents() {
    getEl('btn-save-ai-url').addEventListener('click', () => {
      const updated = setBaseUrl(getEl('ai-base-url').value);
      getEl('ai-base-url').value = updated;
      checkHealth(false);
    });

    getEl('btn-ai-check').addEventListener('click', () => checkHealth(false));

    document.querySelectorAll('#ai-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-ai-tab')));
    });

    // 1. Görsel Önizleme ve YOLOv8 Sayım
    getEl('vision-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      const wrap = getEl('vision-preview-wrap');
      const img = getEl('vision-preview-img');
      if (!file) {
        wrap.style.display = 'none';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        img.src = reader.result;
        wrap.style.display = 'block';
      };
      reader.readAsDataURL(file);
    });

    getEl('vision-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fileInput = getEl('vision-file');
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        toast('Lütfen bir görsel dosyası seçin.', 'warning');
        return;
      }
      const threshold = Number(getEl('vision-threshold').value) || 3;
      const btn = getEl('btn-run-vision');
      const box = getEl('vision-result-box');

      btn.disabled = true;
      btn.textContent = 'Analiz Ediliyor...';
      try {
        const formData = new FormData();
        formData.append('file', file);
        const data = await apiFetch(`/api/ai/vision-count?min_threshold=${encodeURIComponent(threshold)}`, {
          method: 'POST',
          body: formData
        }, 30000);

        const summaryBadges = Object.entries(data.summary_by_class || {})
          .map(([cls, cnt]) => `<span class="badge badge-success">${escapeHtml(cls)}: ${formatNumber(cnt)}</span>`)
          .join(' ');

        const rows = (data.detections || [])
          .map((d, idx) => `
            <tr>
              <td class="mono muted">${idx + 1}</td>
              <td class="fw-600">${escapeHtml(d.label)}</td>
              <td class="text-right mono">%${Math.round((d.confidence || 0) * 100)}</td>
            </tr>
          `)
          .join('');

        box.innerHTML = `
          <div class="wh-metrics" style="grid-template-columns: repeat(2, 1fr); margin-bottom:12px;">
            <div>
              <div class="wh-metric-label">Toplam Tespit</div>
              <div class="wh-metric-val">${formatNumber(data.total_detected)} nesne</div>
            </div>
            <div>
              <div class="wh-metric-label">n8n Eşik Uyarısı</div>
              <div class="wh-metric-val">${data.n8n_alert_sent ? 'Tetiklendi' : 'Normal / Gönderilmedi'}</div>
            </div>
          </div>
          <div style="margin-bottom:12px; display:flex; flex-wrap:wrap; gap:6px;">
            ${summaryBadges || '<span class="small muted">Sınıf tespiti yok.</span>'}
          </div>
          ${rows ? `
            <div class="table-responsive">
              <table class="data-table">
                <thead><tr><th>#</th><th>Sınıf</th><th class="text-right">Güven</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>
            </div>` : ''}
        `;
        toast('Görsel stok sayımı tamamlandı.', 'success');
      } catch (err) {
        box.innerHTML = `<div class="empty-state" style="color:var(--danger-text);">${escapeHtml(err.message)}</div>`;
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Görseli Analiz Et & Say';
      }
    });

    // 2. ML Talep Tahmini
    getEl('fc-product').addEventListener('change', onForecastProductChange);

    getEl('forecast-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const productId = getEl('fc-product').value;
      const product = StocklyDB.getProductById(productId);
      if (!product) {
        toast('Lütfen geçerli bir ürün seçin.', 'warning');
        return;
      }

      const dailySales = getEl('fc-sales').value
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 0);

      if (dailySales.length < 3) {
        toast('En az 3 günlük geçerli sayısal satış verisi girin.', 'error');
        return;
      }

      const btn = getEl('btn-run-forecast');
      const box = getEl('forecast-result-box');
      btn.disabled = true;
      btn.textContent = 'Hesaplanıyor...';

      try {
        const res = await apiFetch('/api/ai/forecast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            product_id: product.id,
            product_name: product.name,
            current_stock: Number(getEl('fc-stock').value) || 0,
            daily_sales: dailySales,
            forecast_days: Number(getEl('fc-days').value) || 7
          })
        });

        box.innerHTML = `
          <div class="wh-metrics" style="grid-template-columns: repeat(3, 1fr); margin-bottom:14px;">
            <div>
              <div class="wh-metric-label">Tahmini Talep</div>
              <div class="wh-metric-val">${formatNumber(res.total_predicted_demand)} ${escapeHtml(product.unit)}</div>
            </div>
            <div>
              <div class="wh-metric-label">Tahmini Stok Ömrü</div>
              <div class="wh-metric-val" style="${res.estimated_days_left <= 3 ? 'color:var(--danger-text);' : ''}">${res.estimated_days_left} gün</div>
            </div>
            <div>
              <div class="wh-metric-label">Önerilen Sipariş</div>
              <div class="wh-metric-val" style="color:var(--accent);">${formatNumber(res.recommended_order_qty)} ${escapeHtml(product.unit)}</div>
            </div>
          </div>
          <div class="small muted" style="margin-bottom:10px;">
            <strong>Günlük Tahminler:</strong> ${(res.daily_predictions || []).join(' • ')}
          </div>
          <div class="flex-between">
            <span class="badge ${res.n8n_alert_sent ? 'badge-warning' : 'badge-neutral'}">
              n8n Uyarı: ${res.n8n_alert_sent ? 'Gönderildi' : 'Tetiklenmedi'}
            </span>
            <a href="operations.html?type=inbound&productId=${encodeURIComponent(product.id)}" class="btn btn-primary btn-sm">Mal Kabul Başlat</a>
          </div>
        `;
        toast('Talep tahmini hesaplandı.', 'success');
      } catch (err) {
        box.innerHTML = `<div class="empty-state" style="color:var(--danger-text);">${escapeHtml(err.message)}</div>`;
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Talep Tahmini Hesapla';
      }
    });

    // 3. RAG Doküman Yükleme & Sohbet
    getEl('doc-upload-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = getEl('rag-doc-file').files && getEl('rag-doc-file').files[0];
      if (!file) return;
      const btn = getEl('btn-upload-doc');
      btn.disabled = true;
      btn.textContent = 'Yükleniyor...';
      try {
        const fd = new FormData();
        fd.append('file', file);
        const res = await apiFetch('/api/ai/upload-doc', { method: 'POST', body: fd });
        toast(`"${res.filename}" dokümanı RAG bilgi tabanına yüklendi.`, 'success');
        getEl('rag-doc-file').value = '';
        checkHealth(true);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Dokümanı Yükle';
      }
    });

    document.querySelectorAll('[data-sample-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        getEl('rag-question').value = btn.getAttribute('data-sample-q');
      });
    });

    getEl('rag-chat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const question = getEl('rag-question').value.trim();
      if (!question) return;

      const btn = getEl('btn-ask-rag');
      const box = getEl('rag-answer-box');
      btn.disabled = true;
      btn.textContent = 'Yanıtlanıyor...';

      const liveInventory = StocklyDB.getProducts().map((p) => ({
        sku: p.sku,
        urun: p.name,
        kategori: p.category,
        stok: p.totalStock,
        min_stok: p.minStock,
        birim: p.unit,
        durum: p.stockStatus
      }));

      try {
        const res = await apiFetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, live_inventory: liveInventory })
        }, 30000);

        const srcHtml = (res.sources && res.sources.length)
          ? res.sources.map((s) => `<span class="badge badge-neutral">${escapeHtml(s)}</span>`).join(' ')
          : '<span class="small muted">Yalnızca canlı stok verisi kullanıldı</span>';

        box.innerHTML = `
          <div style="white-space:pre-wrap; font-size:13.5px; line-height:1.6; color:var(--text-primary); background:var(--bg-main); padding:14px; border-radius:var(--radius-sm); border:1px solid var(--border-color);">${escapeHtml(res.answer)}</div>
          <div class="mt-12 flex-center" style="flex-wrap:wrap;">
            <span class="small muted fw-600">Kaynaklar:</span> ${srcHtml}
          </div>
        `;
      } catch (err) {
        box.innerHTML = `<div class="empty-state" style="color:var(--danger-text);">${escapeHtml(err.message)}</div>`;
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Asistana Sor';
      }
    });

    // 4. n8n Manuel Ajan Tetikleyici
    getEl('agent-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const actionType = getEl('agent-action-type').value;
      const note = getEl('agent-note').value.trim();
      const btn = getEl('btn-trigger-agent');
      const box = getEl('agent-result-box');

      const stats = StocklyDB.getDashboardStats();
      const criticalList = stats.criticalProducts.map((p) => ({
        sku: p.sku,
        name: p.name,
        stock: p.totalStock,
        min_stock: p.minStock
      }));

      btn.disabled = true;
      btn.textContent = 'Gönderiliyor...';
      try {
        const res = await apiFetch('/api/ai/trigger-agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action_type: actionType,
            payload: {
              operator: StocklyDB.getActiveOperator().name,
              note,
              total_products: stats.totalProductTypes,
              critical_count: stats.criticalCount,
              critical_products: criticalList
            }
          })
        });

        box.innerHTML = `
          <div class="context-box">
            <div class="context-row">
              <span class="context-label">Durum</span>
              <span class="badge ${res.sent ? 'badge-success' : 'badge-warning'}">${escapeHtml(res.status)}</span>
            </div>
            <div class="context-row">
              <span class="context-label">Webhook URL</span>
              <span class="mono small">${escapeHtml(res.webhook_url)}</span>
            </div>
            <div class="context-row">
              <span class="context-label">İletilen Kritik Ürün Sayısı</span>
              <span class="context-val">${formatNumber(criticalList.length)}</span>
            </div>
          </div>
        `;
        toast(res.sent ? 'n8n ajanı tetiklendi.' : 'İstek işlendi (n8n webhook çevrimdışı).', res.sent ? 'success' : 'warning');
      } catch (err) {
        box.innerHTML = `<div class="empty-state" style="color:var(--danger-text);">${escapeHtml(err.message)}</div>`;
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Canlı Stok Özetiyle Ajanı Tetikle';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    StocklyUI.initShell({
      activeNav: 'ai',
      title: 'Yapay Zekâ Merkezi',
      subtitle: 'YOLOv8 görsel sayım, ML tahmin, RAG asistanı ve n8n otomasyonu',
      onDataReset: populateForecastProducts
    });

    getEl('ai-base-url').value = getBaseUrl();
    bindEvents();
    populateForecastProducts();
    checkHealth(true);
  });
})();
