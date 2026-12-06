/**
 * Stockly WMS - Stok Operasyonları Modülü
 * Mal Kabul, Stok Çıkışı, Depolar Arası Transfer, Stok Sayımı ve Stok Düzeltme
 */
(function () {
  'use strict';

  const {
    escapeHtml,
    formatNumber,
    formatCurrency,
    formatDateTime,
    getMovementBadge,
    getQueryParam,
    showMovementReceipt,
    toast,
    refreshSidebarBadge
  } = StocklyUI;

  const OP_META = {
    inbound: {
      title: 'Mal Kabul İşlemi',
      subtitle: 'Tedarikçiden veya üretimden gelen ürünleri depo rafına kabul edin.',
      whLabel: 'Kabul Edilecek Depo *',
      locLabel: 'Kabul Raf / Lokasyonu *',
      qtyLabel: 'Kabul Miktarı *',
      btnText: 'Mal Kabulünü Kaydet'
    },
    outbound: {
      title: 'Stok Çıkışı (Sevkiyat)',
      subtitle: 'Müşteri siparişi veya dahili kullanım için stok çıkışı gerçekleştirin.',
      whLabel: 'Çıkış Yapılacak Depo *',
      locLabel: 'Kaynak Raf / Lokasyon *',
      qtyLabel: 'Çıkış Miktarı *',
      btnText: 'Stok Çıkışını Kaydet'
    },
    transfer: {
      title: 'Depolar Arası Transfer',
      subtitle: 'Kaynak depo/raftan hedef depo/rafa güvenli stok aktarımı yapın.',
      whLabel: 'Kaynak Depo *',
      locLabel: 'Kaynak Raf / Lokasyon *',
      qtyLabel: 'Transfer Miktarı *',
      btnText: 'Transferi Tamamla'
    },
    count: {
      title: 'Fiziksel Stok Sayımı',
      subtitle: 'Raf sayım sonucunu girin; sistem farkı otomatik hesaplayıp dengeler.',
      whLabel: 'Sayım Yapılan Depo *',
      locLabel: 'Sayım Raf / Lokasyonu *',
      qtyLabel: 'Fiziksel Sayılan Miktar *',
      btnText: 'Sayım Sonucunu Kaydet'
    },
    adjustment: {
      title: 'Stok Düzeltme İşlemi',
      subtitle: 'Fire, hasar, iade veya envanter mutabakatı için artı/eksi düzeltme yapın.',
      whLabel: 'Düzeltme Yapılacak Depo *',
      locLabel: 'Raf / Lokasyon *',
      qtyLabel: 'Düzeltme Miktarı *',
      btnText: 'Stok Düzeltmesini Kaydet'
    }
  };

  let currentType = 'inbound';
  let adjDirection = 'plus'; // 'plus' | 'minus'
  let batchQueue = [];

  function getEl(id) {
    return document.getElementById(id);
  }

  function populateProducts(selectedProductId) {
    const products = StocklyDB.getProducts();
    const sel = getEl('op-product');
    const prevVal = selectedProductId || sel.value;

    sel.innerHTML = products
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.sku)} — ${escapeHtml(p.name)} (Toplam: ${formatNumber(p.totalStock)} ${escapeHtml(p.unit)})</option>`
      )
      .join('');

    if (prevVal && products.some((p) => p.id === prevVal)) {
      sel.value = prevVal;
    }
  }

  function populateWarehouses(preferStock = false) {
    const warehouses = StocklyDB.getWarehouses();
    const productId = getEl('op-product').value;
    const whSel = getEl('op-warehouse');
    const targetWhSel = getEl('op-target-warehouse');

    const prevSource = whSel.value;
    const prevTarget = targetWhSel.value;

    whSel.innerHTML = warehouses
      .map((w) => {
        const prdWhStock = productId ? StocklyDB.getProductWarehouseStock(productId, w.id) : 0;
        const statusTag = w.status !== 'active' ? ' [Bakımda]' : '';
        return `<option value="${escapeHtml(w.id)}">${escapeHtml(w.code)} — ${escapeHtml(w.name)}${statusTag} (Ürün Stoğu: ${formatNumber(prdWhStock)})</option>`;
      })
      .join('');

    if (preferStock && productId) {
      const currentWhStock = prevSource ? StocklyDB.getProductWarehouseStock(productId, prevSource) : 0;
      if (currentWhStock > 0) {
        whSel.value = prevSource;
      } else {
        const withStock = warehouses.find((w) => StocklyDB.getProductWarehouseStock(productId, w.id) > 0);
        if (withStock) whSel.value = withStock.id;
        else if (prevSource && warehouses.some((w) => w.id === prevSource)) whSel.value = prevSource;
      }
    } else if (prevSource && warehouses.some((w) => w.id === prevSource)) {
      whSel.value = prevSource;
    }

    targetWhSel.innerHTML = warehouses
      .map((w) => {
        const freeCap = Math.max(0, w.capacity - w.totalStock);
        const statusTag = w.status !== 'active' ? ' [Bakımda]' : '';
        return `<option value="${escapeHtml(w.id)}">${escapeHtml(w.code)} — ${escapeHtml(w.name)}${statusTag} (Boş: ${formatNumber(freeCap)})</option>`;
      })
      .join('');

    if (prevTarget && warehouses.some((w) => w.id === prevTarget)) {
      targetWhSel.value = prevTarget;
    } else if (warehouses.length > 1) {
      const diff = warehouses.find((w) => w.id !== whSel.value);
      if (diff) targetWhSel.value = diff.id;
    }
  }

  function populateLocations(selectElId, warehouseId, productId, preferPositiveStock = false) {
    const wh = StocklyDB.getWarehouseById(warehouseId);
    const sel = getEl(selectElId);
    const prevVal = sel.value;

    if (!wh || !wh.locations.length) {
      sel.innerHTML = '<option value="">Lokasyon yok</option>';
      return;
    }

    sel.innerHTML = wh.locations
      .map((l) => {
        const qty = productId ? StocklyDB.getLocationStock(productId, wh.id, l.id) : 0;
        return `<option value="${escapeHtml(l.id)}">${escapeHtml(l.code)}${l.note ? ` (${escapeHtml(l.note)})` : ''} — Stok: ${formatNumber(qty)}</option>`;
      })
      .join('');

    if (preferPositiveStock && productId) {
      const prevQty = prevVal ? StocklyDB.getLocationStock(productId, wh.id, prevVal) : 0;
      if (prevQty > 0 && wh.locations.some((l) => l.id === prevVal)) {
        sel.value = prevVal;
      } else {
        const withStock = wh.locations.find((l) => StocklyDB.getLocationStock(productId, wh.id, l.id) > 0);
        if (withStock) sel.value = withStock.id;
      }
    } else if (prevVal && wh.locations.some((l) => l.id === prevVal)) {
      sel.value = prevVal;
    }
  }

  function updateModeUI() {
    const meta = OP_META[currentType];
    getEl('op-form-title').textContent = meta.title;
    getEl('op-form-subtitle').textContent = meta.subtitle;
    getEl('lbl-op-warehouse').textContent = meta.whLabel;
    getEl('lbl-op-location').textContent = meta.locLabel;
    getEl('lbl-op-quantity').textContent = meta.qtyLabel;
    getEl('btn-submit-op').textContent = meta.btnText;
    getEl('op-tx-preview').textContent = StocklyDB.previewNextTxNo();
    getEl('op-current-user').textContent = StocklyDB.getActiveOperator().name;

    const isTransfer = currentType === 'transfer';
    const isAdj = currentType === 'adjustment';
    const isCount = currentType === 'count';

    getEl('wrap-target-wh').style.display = isTransfer ? 'flex' : 'none';
    getEl('wrap-target-loc').style.display = isTransfer ? 'flex' : 'none';
    getEl('op-target-warehouse').required = isTransfer;
    getEl('op-target-location').required = isTransfer;

    getEl('wrap-adj-direction').style.display = isAdj ? 'flex' : 'none';
    getEl('op-quantity').min = isCount ? '0' : '1';
    getEl('btn-fill-qty').style.display = currentType === 'inbound' ? 'none' : 'inline-flex';

    document.querySelectorAll('#op-tabs .tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-op-type') === currentType);
    });
  }

  function updateContextPanel() {
    const panel = getEl('op-context-panel');
    const product = StocklyDB.getProductById(getEl('op-product').value);
    const wh = StocklyDB.getWarehouseById(getEl('op-warehouse').value);
    const locId = getEl('op-location').value;
    const rawQty = Number(getEl('op-quantity').value);
    const qty = Number.isFinite(rawQty) ? rawQty : 0;

    if (!product || !wh) {
      panel.innerHTML = '<div class="empty-state">Ürün ve depo seçiniz.</div>';
      return;
    }

    const loc = wh.locations.find((l) => l.id === locId);
    const currentLocStock = loc ? StocklyDB.getLocationStock(product.id, wh.id, loc.id) : 0;
    const currentWhStock = StocklyDB.getProductWarehouseStock(product.id, wh.id);
    const freeWhCap = Math.max(0, wh.capacity - wh.totalStock);

    let estimatedAfter = currentLocStock;
    let statusMsg = '<span class="badge badge-neutral">Miktar bekleniyor</span>';
    let targetBlock = '';

    if (currentType === 'inbound') {
      estimatedAfter = currentLocStock + Math.max(0, qty);
      if (qty > freeWhCap) {
        statusMsg = `<span class="badge badge-danger">Kapasite Aşımı (Boş: ${formatNumber(freeWhCap)})</span>`;
      } else if (qty > 0) {
        statusMsg = `<span class="badge badge-success">+${formatNumber(qty)} ${escapeHtml(product.unit)} eklenecek</span>`;
      }
    } else if (currentType === 'outbound') {
      estimatedAfter = currentLocStock - Math.max(0, qty);
      if (qty > currentLocStock) {
        statusMsg = `<span class="badge badge-danger">Yetersiz Stok (Maks: ${formatNumber(currentLocStock)})</span>`;
      } else if (qty > 0) {
        statusMsg = `<span class="badge badge-success">-${formatNumber(qty)} ${escapeHtml(product.unit)} düşülecek</span>`;
      }
    } else if (currentType === 'transfer') {
      estimatedAfter = currentLocStock - Math.max(0, qty);
      const tWh = StocklyDB.getWarehouseById(getEl('op-target-warehouse').value);
      const tLocId = getEl('op-target-location').value;
      const tLoc = tWh ? tWh.locations.find((l) => l.id === tLocId) : null;
      const tCur = tWh && tLoc ? StocklyDB.getLocationStock(product.id, tWh.id, tLoc.id) : 0;
      const tAfter = tCur + Math.max(0, qty);
      const tFree = tWh ? Math.max(0, tWh.capacity - tWh.totalStock) : 0;

      if (qty > currentLocStock) {
        statusMsg = `<span class="badge badge-danger">Kaynak Stok Yetersiz</span>`;
      } else if (tWh && wh.id !== tWh.id && qty > tFree) {
        statusMsg = `<span class="badge badge-danger">Hedef Depo Kapasitesi Yetersiz</span>`;
      } else if (qty > 0) {
        statusMsg = `<span class="badge badge-info">${formatNumber(qty)} ${escapeHtml(product.unit)} aktarılacak</span>`;
      }

      if (tWh && tLoc) {
        const isSameWh = wh.id === tWh.id;
        targetBlock = `
          <div class="context-row">
            <span class="context-label">Transfer Tipi</span>
            <span class="context-val">${isSameWh ? 'Depo İçi Raf Aktarımı' : 'Depolar Arası Transfer'}</span>
          </div>
          <div class="context-row">
            <span class="context-label">Hedef (${escapeHtml(tWh.code)} / ${escapeHtml(tLoc.code)})</span>
            <span class="context-val">${formatNumber(tCur)} → ${formatNumber(tAfter)} ${escapeHtml(product.unit)}</span>
          </div>
          <div class="context-row">
            <span class="context-label">Hedef Depo Boş Kapasite</span>
            <span class="context-val">${formatNumber(tFree)} birim</span>
          </div>
        `;
      }
    } else if (currentType === 'count') {
      const hasInput = getEl('op-quantity').value !== '';
      estimatedAfter = hasInput ? Math.max(0, qty) : currentLocStock;
      const diff = hasInput ? estimatedAfter - currentLocStock : 0;
      if (!hasInput) {
        statusMsg = '<span class="badge badge-neutral">Sayılan miktarı girin</span>';
      } else if (diff > 0) {
        statusMsg = `<span class="badge badge-success">Sayım Fazlası: +${formatNumber(diff)}</span>`;
      } else if (diff < 0) {
        statusMsg = `<span class="badge badge-warning">Sayım Eksiği: ${formatNumber(diff)}</span>`;
      } else {
        statusMsg = '<span class="badge badge-neutral">Stok Birebir Eşleşti (Fark: 0)</span>';
      }
    } else if (currentType === 'adjustment') {
      const signed = adjDirection === 'plus' ? Math.max(0, qty) : -Math.max(0, qty);
      estimatedAfter = currentLocStock + signed;
      if (estimatedAfter < 0) {
        statusMsg = `<span class="badge badge-danger">Negatif Stok Oluşamaz</span>`;
      } else if (qty > 0) {
        statusMsg =
          adjDirection === 'plus'
            ? `<span class="badge badge-success">+${formatNumber(qty)} Artış</span>`
            : `<span class="badge badge-warning">-${formatNumber(qty)} Azalış</span>`;
      }
    }

    const txAmount = Math.max(0, qty) * (product.unitPrice || 0);

    panel.innerHTML = `
      <div class="context-row">
        <span class="context-label">Seçili Ürün</span>
        <span class="context-val">${escapeHtml(product.sku)}</span>
      </div>
      <div class="context-row">
        <span class="context-label">Genel Toplam / Min. Stok</span>
        <span class="context-val">${formatNumber(product.totalStock)} / ${formatNumber(product.minStock)} ${escapeHtml(product.unit)}</span>
      </div>
      <div class="context-row">
        <span class="context-label">${escapeHtml(wh.code)} Depo Toplamı</span>
        <span class="context-val">${formatNumber(currentWhStock)} ${escapeHtml(product.unit)}</span>
      </div>
      <div class="context-row">
        <span class="context-label">Seçili Raf (${escapeHtml(loc ? loc.code : '-')}) Mevcut</span>
        <span class="context-val">${formatNumber(currentLocStock)} ${escapeHtml(product.unit)}</span>
      </div>
      <div class="context-row">
        <span class="context-label">İşlem Sonrası Raf Stoğu</span>
        <span class="context-val" style="${estimatedAfter < 0 ? 'color:var(--danger-text);' : 'color:var(--accent);'}">
          ${formatNumber(estimatedAfter)} ${escapeHtml(product.unit)}
        </span>
      </div>
      <div class="context-row">
        <span class="context-label">Tahmini İşlem Tutarı</span>
        <span class="context-val">${formatCurrency(txAmount)}</span>
      </div>
      ${targetBlock}
      <div class="context-row">
        <span class="context-label">${escapeHtml(wh.code)} Kalan Kapasite</span>
        <span class="context-val">${formatNumber(freeWhCap)} birim</span>
      </div>
      <div style="padding-top:6px;">${statusMsg}</div>
    `;
  }

  function renderRecentTable() {
    const tbody = getEl('op-recent-body');
    if (!tbody) return;
    const movements = StocklyDB.getMovements().slice(0, 10);

    if (!movements.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Henüz işlem kaydı yok.</td></tr>';
      return;
    }

    tbody.innerHTML = movements
      .map((m) => {
        const locInfo =
          m.type === 'transfer' && m.targetWarehouseName
            ? `${escapeHtml(m.warehouseName)} (${escapeHtml(m.locationCode)}) → ${escapeHtml(m.targetWarehouseName)} (${escapeHtml(m.targetLocationCode)})`
            : `${escapeHtml(m.warehouseName)} (${escapeHtml(m.locationCode)})`;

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

        return `
          <tr>
            <td class="mono fw-700">${escapeHtml(m.txNo)}</td>
            <td class="small muted">${formatDateTime(m.createdAt)}</td>
            <td>${getMovementBadge(m.type)}</td>
            <td>
              <div class="fw-600">${escapeHtml(m.productName)}</div>
              <div class="mono muted">${escapeHtml(m.productSku)}</div>
            </td>
            <td class="small">${locInfo}</td>
            <td class="text-right fw-700" style="${qtyStyle}">${qtyDisplay}</td>
            <td class="small">${escapeHtml(m.user)}</td>
            <td class="mono small muted">${escapeHtml(m.reference || '-')}</td>
            <td class="text-right">
              <button type="button" class="btn btn-secondary btn-sm" data-receipt-id="${escapeHtml(m.id)}">Fiş</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function handleQuickScan() {
    const term = getEl('op-quick-scan').value.trim().toUpperCase();
    if (!term) return;
    const products = StocklyDB.getProducts();
    const match = products.find(
      (p) =>
        p.sku.toUpperCase() === term ||
        (p.barcode && p.barcode.toUpperCase() === term) ||
        p.name.toUpperCase().includes(term)
    );
    if (!match) {
      toast(`"${term}" ile eşleşen ürün bulunamadı.`, 'warning');
      return;
    }
    getEl('op-product').value = match.id;
    onProductOrSourceChanged();
    toast(`Ürün seçildi: ${match.sku} — ${match.name}`, 'success');
  }

  function onProductOrSourceChanged() {
    const preferStock = currentType === 'outbound' || currentType === 'transfer';
    populateWarehouses(preferStock);
    const prdId = getEl('op-product').value;
    populateLocations('op-location', getEl('op-warehouse').value, prdId, preferStock);
    populateLocations('op-target-location', getEl('op-target-warehouse').value, prdId, false);
    updateContextPanel();
  }

  function bindEvents() {
    // Sekme değişimi
    document.querySelectorAll('#op-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentType = btn.getAttribute('data-op-type');
        updateModeUI();
        onProductOrSourceChanged();
      });
    });

    // Düzeltme yönü (+ / -)
    document.querySelectorAll('[data-adj-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        adjDirection = btn.getAttribute('data-adj-dir');
        document.querySelectorAll('[data-adj-dir]').forEach((b) => {
          b.classList.remove('active-plus', 'active-minus');
        });
        btn.classList.add(adjDirection === 'plus' ? 'active-plus' : 'active-minus');
        updateContextPanel();
      });
    });

    // Hızlı barkod/SKU seçimi
    getEl('btn-quick-scan').addEventListener('click', handleQuickScan);
    getEl('op-quick-scan').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleQuickScan();
      }
    });

    getEl('op-product').addEventListener('change', onProductOrSourceChanged);

    getEl('op-warehouse').addEventListener('change', () => {
      const preferStock = currentType === 'outbound' || currentType === 'transfer';
      populateLocations('op-location', getEl('op-warehouse').value, getEl('op-product').value, preferStock);
      updateContextPanel();
    });

    getEl('op-location').addEventListener('change', updateContextPanel);

    getEl('op-target-warehouse').addEventListener('change', () => {
      populateLocations('op-target-location', getEl('op-target-warehouse').value, getEl('op-product').value, false);
      updateContextPanel();
    });

    getEl('op-target-location').addEventListener('change', updateContextPanel);
    getEl('op-quantity').addEventListener('input', updateContextPanel);

    getEl('btn-fill-qty').addEventListener('click', () => {
      const productId = getEl('op-product').value;
      const whId = getEl('op-warehouse').value;
      const locId = getEl('op-location').value;
      if (!productId || !whId || !locId) return;
      const current = StocklyDB.getLocationStock(productId, whId, locId);
      getEl('op-quantity').value = String(current);
      updateContextPanel();
    });

    getEl('op-recent-body').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-receipt-id]');
      if (!btn) return;
      showMovementReceipt(btn.getAttribute('data-receipt-id'));
    });

    function buildFormPayload() {
      const productId = getEl('op-product').value;
      const warehouseId = getEl('op-warehouse').value;
      const locationId = getEl('op-location').value;
      const rawQty = Number(getEl('op-quantity').value);
      const reference = getEl('op-reference').value.trim();
      const note = getEl('op-note').value.trim();
      const user = StocklyDB.getActiveOperator().name;

      const payload = {
        type: currentType,
        productId,
        warehouseId,
        locationId,
        user,
        reference,
        note
      };

      if (currentType === 'inbound' || currentType === 'outbound') {
        payload.quantity = rawQty;
      } else if (currentType === 'transfer') {
        payload.targetWarehouseId = getEl('op-target-warehouse').value;
        payload.targetLocationId = getEl('op-target-location').value;
        payload.quantity = rawQty;
      } else if (currentType === 'count') {
        payload.countedQuantity = rawQty;
      } else if (currentType === 'adjustment') {
        payload.delta = adjDirection === 'plus' ? Math.abs(rawQty) : -Math.abs(rawQty);
      }

      return payload;
    }

    function renderBatchQueue() {
      const card = getEl('batch-queue-card');
      const tbody = getEl('batch-queue-body');
      const summary = getEl('batch-queue-summary');

      if (!batchQueue.length) {
        card.style.display = 'none';
        tbody.innerHTML = '';
        return;
      }

      card.style.display = 'block';
      let totalValue = 0;
      tbody.innerHTML = batchQueue
        .map((item, idx) => {
          const p = StocklyDB.getProductById(item.productId);
          const w = StocklyDB.getWarehouseById(item.warehouseId);
          const loc = w ? w.locations.find((l) => l.id === item.locationId) : null;
          const tw = item.targetWarehouseId ? StocklyDB.getWarehouseById(item.targetWarehouseId) : null;
          const tloc = tw ? tw.locations.find((l) => l.id === item.targetLocationId) : null;

          const qtyVal =
            item.type === 'count'
              ? item.countedQuantity
              : item.type === 'adjustment'
              ? item.delta
              : item.quantity;
          const lineAmt = Math.abs(qtyVal || 0) * (p ? p.unitPrice : 0);
          totalValue += lineAmt;

          const locDisplay =
            item.type === 'transfer' && tw && tloc
              ? `${escapeHtml(w ? w.code : '')} (${escapeHtml(loc ? loc.code : '')}) → ${escapeHtml(tw.code)} (${escapeHtml(tloc.code)})`
              : `${escapeHtml(w ? w.code : '')} (${escapeHtml(loc ? loc.code : '')})`;

          const qtyLabel =
            item.type === 'adjustment'
              ? `${item.delta > 0 ? '+' : ''}${formatNumber(item.delta)}`
              : item.type === 'count'
              ? `Sayım: ${formatNumber(item.countedQuantity)}`
              : formatNumber(item.quantity);

          return `
            <tr>
              <td class="mono muted">${idx + 1}</td>
              <td>${getMovementBadge(item.type)}</td>
              <td>
                <div class="fw-600">${escapeHtml(p ? p.name : '-')}</div>
                <div class="mono muted">${escapeHtml(p ? p.sku : '-')}</div>
              </td>
              <td class="small">${locDisplay}</td>
              <td class="text-right fw-700">${qtyLabel} ${escapeHtml(p ? p.unit : '')}</td>
              <td class="text-right">${formatCurrency(lineAmt)}</td>
              <td class="mono small muted">${escapeHtml(item.reference || '-')}</td>
              <td class="text-right">
                <button type="button" class="btn btn-danger btn-sm" data-queue-remove="${idx}">Kaldır</button>
              </td>
            </tr>
          `;
        })
        .join('');

      summary.textContent = `${batchQueue.length} işlem satırı kuyrukta • Toplam tutar: ${formatCurrency(totalValue)}`;
    }

    getEl('btn-queue-op').addEventListener('click', () => {
      const form = getEl('operation-form');
      if (!form.reportValidity()) return;
      const payload = buildFormPayload();
      if ((payload.type === 'inbound' || payload.type === 'outbound' || payload.type === 'transfer') && !(payload.quantity > 0)) {
        toast('Miktar 0’dan büyük olmalıdır.', 'error');
        return;
      }
      if (payload.type === 'transfer' && payload.warehouseId === payload.targetWarehouseId && payload.locationId === payload.targetLocationId) {
        toast('Kaynak ve hedef lokasyon aynı olamaz.', 'error');
        return;
      }
      if (payload.type === 'adjustment' && payload.delta === 0) {
        toast('Düzeltme miktarı 0 olamaz.', 'error');
        return;
      }

      batchQueue.push(payload);
      renderBatchQueue();
      getEl('op-quantity').value = '';
      updateContextPanel();
      toast(`İşlem toplu listeye eklendi (${batchQueue.length} satır).`, 'success');
    });

    getEl('batch-queue-body').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-queue-remove]');
      if (!btn) return;
      const idx = Number(btn.getAttribute('data-queue-remove'));
      batchQueue.splice(idx, 1);
      renderBatchQueue();
    });

    getEl('btn-clear-queue').addEventListener('click', () => {
      batchQueue = [];
      renderBatchQueue();
      toast('Toplu işlem kuyruğu temizlendi.', 'warning');
    });

    getEl('btn-commit-queue').addEventListener('click', () => {
      try {
        const committed = StocklyDB.executeBatchOperations(batchQueue);
        const count = committed.length;
        batchQueue = [];
        renderBatchQueue();
        getEl('op-quantity').value = '';
        getEl('op-reference').value = '';
        getEl('op-note').value = '';
        populateProducts(getEl('op-product').value);
        onProductOrSourceChanged();
        updateModeUI();
        renderRecentTable();
        refreshSidebarBadge();
        toast(`${count} adet toplu operasyon atomik olarak başarıyla kaydedildi.`, 'success', 4500);
      } catch (err) {
        toast(err.message, 'error', 5500);
      }
    });

    // Operasyon gönderimi
    getEl('operation-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const payload = buildFormPayload();
      const productId = payload.productId;

      try {
        const created = StocklyDB.executeOperation(payload);
        toast(`${created.txNo} numaralı işlem başarıyla kaydedildi.`, 'success');

        getEl('op-quantity').value = '';
        getEl('op-reference').value = '';
        getEl('op-note').value = '';

        populateProducts(productId);
        onProductOrSourceChanged();
        updateModeUI();
        renderRecentTable();
        refreshSidebarBadge();
      } catch (err) {
        toast(err.message, 'error', 5000);
      }
    });
  }

  function applyUrlParams() {
    const typeParam = getQueryParam('type');
    const productParam = getQueryParam('productId');
    const whParam = getQueryParam('warehouseId');
    const locParam = getQueryParam('locationId');

    if (typeParam && OP_META[typeParam]) {
      currentType = typeParam;
    }
    populateProducts(productParam);
    updateModeUI();

    const preferStock = (currentType === 'outbound' || currentType === 'transfer') && !whParam;
    populateWarehouses(preferStock);

    if (whParam && StocklyDB.getWarehouseById(whParam)) {
      getEl('op-warehouse').value = whParam;
    }

    const prdId = getEl('op-product').value;
    populateLocations('op-location', getEl('op-warehouse').value, prdId, !locParam && preferStock);
    if (locParam) {
      const locSel = getEl('op-location');
      if (Array.from(locSel.options).some((o) => o.value === locParam)) {
        locSel.value = locParam;
      }
    }

    populateLocations('op-target-location', getEl('op-target-warehouse').value, prdId, false);
    updateContextPanel();
  }

  document.addEventListener('DOMContentLoaded', () => {
    StocklyUI.initShell({
      activeNav: 'operations',
      title: 'Stok Operasyonları',
      subtitle: 'Mal kabul, sevkiyat çıkışı, transfer, sayım ve stok düzeltme',
      onOperatorChange: () => {
        getEl('op-current-user').textContent = StocklyDB.getActiveOperator().name;
      },
      onDataReset: () => {
        applyUrlParams();
        renderRecentTable();
      }
    });

    bindEvents();
    applyUrlParams();
    renderRecentTable();
  });
})();
