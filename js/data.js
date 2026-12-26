/**
 * Stockly WMS - Veri Katmanı ve İş Mantığı Motoru
 * LocalStorage tabanlı kalıcı veri yönetimi; ileride REST API entegrasyonuna
 * kolayca uyarlanabilecek servis arayüzü ile tasarlanmıştır.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'stockly_wms_db_v1';
  const SCHEMA_VERSION = 1;

  const CATEGORIES = [
    'Elektronik',
    'Ambalaj & Paketleme',
    'İş Güvenliği',
    'Hırdavat & Bağlantı',
    'Otomotiv Yedek Parça',
    'Depo Ekipmanları'
  ];

  const UNITS = ['Adet', 'Koli', 'Palet', 'Kg', 'Litre', 'Metre', 'Takım', 'Rulo'];

  const OPERATORS = [
    { id: 'usr-1', name: 'Kaan Demir', role: 'Depo Operasyon Yöneticisi', initials: 'KD' },
    { id: 'usr-2', name: 'Elif Kaya', role: 'Stok Kontrol Uzmanı', initials: 'EK' },
    { id: 'usr-3', name: 'Murat Özkan', role: 'Lojistik Vardiya Amiri', initials: 'MÖ' },
    { id: 'usr-4', name: 'Zeynep Aydın', role: 'Mal Kabul Sorumlusu', initials: 'ZA' }
  ];

  const MOVEMENT_TYPES = {
    inbound: { label: 'Mal Kabul', badge: 'badge-success', sign: '+' },
    outbound: { label: 'Stok Çıkışı', badge: 'badge-danger', sign: '-' },
    transfer: { label: 'Transfer', badge: 'badge-info', sign: '→' },
    count: { label: 'Stok Sayımı', badge: 'badge-neutral', sign: '±' },
    adjustment: { label: 'Stok Düzeltme', badge: 'badge-warning', sign: '±' }
  };

  function generateId(prefix) {
    const rand = Math.random().toString(36).slice(2, 7);
    const ts = Date.now().toString(36).slice(-4);
    return `${prefix}-${ts}${rand}`;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function normalizeCode(val) {
    return String(val || '').trim().toUpperCase();
  }

  function toNumber(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  function formatLocalDateKey(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /**
   * Temiz başlangıç veritabanı oluşturur (sahte/demo veri içermez).
   */
  function createEmptyState() {
    return {
      schemaVersion: SCHEMA_VERSION,
      nextTxSeq: 1,
      activeOperatorId: 'usr-1',
      warehouses: [],
      products: [],
      inventory: [],
      movements: []
    };
  }

  /**
   * Stok satırını bulur veya oluşturur
   */
  function findInventoryIndex(state, productId, warehouseId, locationId) {
    return state.inventory.findIndex(
      (item) =>
        item.productId === productId &&
        item.warehouseId === warehouseId &&
        item.locationId === locationId
    );
  }

  function getLocationStockInState(state, productId, warehouseId, locationId) {
    const idx = findInventoryIndex(state, productId, warehouseId, locationId);
    return idx >= 0 ? state.inventory[idx].quantity : 0;
  }

  function setLocationStockInState(state, productId, warehouseId, locationId, newQty) {
    const idx = findInventoryIndex(state, productId, warehouseId, locationId);
    if (newQty <= 0) {
      if (idx >= 0) state.inventory.splice(idx, 1);
      return;
    }
    if (idx >= 0) {
      state.inventory[idx].quantity = newQty;
    } else {
      state.inventory.push({
        id: generateId('inv'),
        productId,
        warehouseId,
        locationId,
        quantity: newQty
      });
    }
  }

  function getWarehouseUsedCapacityInState(state, warehouseId) {
    return state.inventory
      .filter((i) => i.warehouseId === warehouseId)
      .reduce((sum, i) => sum + toNumber(i.quantity, 0), 0);
  }

  function nextTransactionNumber(state, customDateIso) {
    const d = customDateIso ? new Date(customDateIso) : new Date();
    const year = Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
    const seq = String(state.nextTxSeq++).padStart(4, '0');
    return `OP-${year}-${seq}`;
  }

  /**
   * Tek merkezden stok operasyonunu doğrular, uygular ve hareket kaydını yazar.
   */
  function applyOperationToState(state, payload, isSeed = false) {
    const type = payload.type;
    if (!MOVEMENT_TYPES[type]) {
      throw new Error('Geçersiz operasyon türü.');
    }

    const product = state.products.find((p) => p.id === payload.productId);
    if (!product) {
      throw new Error('Seçili ürün bulunamadı.');
    }

    const warehouse = state.warehouses.find((w) => w.id === payload.warehouseId);
    if (!warehouse) {
      throw new Error('Seçili depo bulunamadı.');
    }

    const location = warehouse.locations.find((l) => l.id === payload.locationId);
    if (!location) {
      throw new Error('Seçili depo lokasyonu (raf) bulunamadı.');
    }

    const timestamp = payload.at || new Date().toISOString();
    const operatorName = String(payload.user || '').trim() || getOperatorNameById(state.activeOperatorId);
    const reference = String(payload.reference || '').trim();
    const note = String(payload.note || '').trim();
    const txNo = payload.txNo ? String(payload.txNo).trim() : nextTransactionNumber(state, timestamp);

    if (type === 'inbound') {
      const qty = toNumber(payload.quantity, 0);
      if (qty <= 0) throw new Error('Mal kabul miktarı 0’dan büyük olmalıdır.');
      if (!isSeed && warehouse.status !== 'active') {
        throw new Error('Bakımda olan depoya mal kabul yapılamaz.');
      }

      const usedCap = getWarehouseUsedCapacityInState(state, warehouse.id);
      if (usedCap + qty > warehouse.capacity) {
        const avail = Math.max(0, warehouse.capacity - usedCap);
        throw new Error(`${warehouse.name} kapasitesi yetersiz. Kalan boş kapasite: ${avail} birim.`);
      }

      const prev = getLocationStockInState(state, product.id, warehouse.id, location.id);
      const next = prev + qty;
      setLocationStockInState(state, product.id, warehouse.id, location.id, next);

      const movement = {
        id: generateId('mov'),
        txNo,
        type,
        productId: product.id,
        productSku: product.sku,
        productName: product.name,
        unit: product.unit,
        unitPrice: product.unitPrice,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        locationId: location.id,
        locationCode: location.code,
        targetWarehouseId: null,
        targetWarehouseName: null,
        targetLocationId: null,
        targetLocationCode: null,
        quantity: qty,
        delta: qty,
        previousStock: prev,
        newStock: next,
        user: operatorName,
        reference,
        note,
        createdAt: timestamp
      };
      state.movements.push(movement);
      return movement;
    }

    if (type === 'outbound') {
      const qty = toNumber(payload.quantity, 0);
      if (qty <= 0) throw new Error('Çıkış miktarı 0’dan büyük olmalıdır.');

      const prev = getLocationStockInState(state, product.id, warehouse.id, location.id);
      if (qty > prev) {
        throw new Error(
          `Yetersiz stok! ${warehouse.name} (${location.code}) lokasyonunda mevcut miktar: ${prev} ${product.unit}.`
        );
      }

      const next = prev - qty;
      setLocationStockInState(state, product.id, warehouse.id, location.id, next);

      const movement = {
        id: generateId('mov'),
        txNo,
        type,
        productId: product.id,
        productSku: product.sku,
        productName: product.name,
        unit: product.unit,
        unitPrice: product.unitPrice,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        locationId: location.id,
        locationCode: location.code,
        targetWarehouseId: null,
        targetWarehouseName: null,
        targetLocationId: null,
        targetLocationCode: null,
        quantity: qty,
        delta: -qty,
        previousStock: prev,
        newStock: next,
        user: operatorName,
        reference,
        note,
        createdAt: timestamp
      };
      state.movements.push(movement);
      return movement;
    }

    if (type === 'transfer') {
      const qty = toNumber(payload.quantity, 0);
      if (qty <= 0) throw new Error('Transfer miktarı 0’dan büyük olmalıdır.');

      const targetWh = state.warehouses.find((w) => w.id === payload.targetWarehouseId);
      if (!targetWh) throw new Error('Hedef depo bulunamadı.');
      if (!isSeed && targetWh.status !== 'active') {
        throw new Error('Bakımda olan hedef depoya transfer yapılamaz.');
      }

      const targetLoc = targetWh.locations.find((l) => l.id === payload.targetLocationId);
      if (!targetLoc) throw new Error('Hedef depo lokasyonu bulunamadı.');

      if (warehouse.id === targetWh.id && location.id === targetLoc.id) {
        throw new Error('Kaynak ve hedef lokasyon aynı olamaz.');
      }

      const srcPrev = getLocationStockInState(state, product.id, warehouse.id, location.id);
      if (qty > srcPrev) {
        throw new Error(
          `Kaynak lokasyonda yetersiz stok! ${warehouse.name} (${location.code}) mevcut: ${srcPrev} ${product.unit}.`
        );
      }

      if (warehouse.id !== targetWh.id) {
        const targetUsed = getWarehouseUsedCapacityInState(state, targetWh.id);
        if (targetUsed + qty > targetWh.capacity) {
          const avail = Math.max(0, targetWh.capacity - targetUsed);
          throw new Error(`Hedef depo (${targetWh.name}) kapasitesi yetersiz. Kalan: ${avail} birim.`);
        }
      }

      const srcNext = srcPrev - qty;
      const dstPrev = getLocationStockInState(state, product.id, targetWh.id, targetLoc.id);
      const dstNext = dstPrev + qty;

      setLocationStockInState(state, product.id, warehouse.id, location.id, srcNext);
      setLocationStockInState(state, product.id, targetWh.id, targetLoc.id, dstNext);

      const movement = {
        id: generateId('mov'),
        txNo,
        type,
        productId: product.id,
        productSku: product.sku,
        productName: product.name,
        unit: product.unit,
        unitPrice: product.unitPrice,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        locationId: location.id,
        locationCode: location.code,
        targetWarehouseId: targetWh.id,
        targetWarehouseName: targetWh.name,
        targetLocationId: targetLoc.id,
        targetLocationCode: targetLoc.code,
        quantity: qty,
        delta: qty,
        previousStock: srcPrev,
        newStock: srcNext,
        targetPreviousStock: dstPrev,
        targetNewStock: dstNext,
        user: operatorName,
        reference,
        note,
        createdAt: timestamp
      };
      state.movements.push(movement);
      return movement;
    }

    if (type === 'count') {
      const counted = toNumber(payload.countedQuantity, -1);
      if (counted < 0) throw new Error('Sayılan stok miktarı 0 veya pozitif olmalıdır.');

      const prev = getLocationStockInState(state, product.id, warehouse.id, location.id);
      const delta = counted - prev;

      if (delta > 0) {
        const usedCap = getWarehouseUsedCapacityInState(state, warehouse.id);
        if (usedCap + delta > warehouse.capacity) {
          const avail = Math.max(0, warehouse.capacity - usedCap);
          throw new Error(`Sayım artışı depo kapasitesini aşıyor. Kalan boş kapasite: ${avail} birim.`);
        }
      }

      setLocationStockInState(state, product.id, warehouse.id, location.id, counted);

      const movement = {
        id: generateId('mov'),
        txNo,
        type,
        productId: product.id,
        productSku: product.sku,
        productName: product.name,
        unit: product.unit,
        unitPrice: product.unitPrice,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        locationId: location.id,
        locationCode: location.code,
        targetWarehouseId: null,
        targetWarehouseName: null,
        targetLocationId: null,
        targetLocationCode: null,
        quantity: Math.abs(delta),
        countedQuantity: counted,
        delta,
        previousStock: prev,
        newStock: counted,
        user: operatorName,
        reference,
        note,
        createdAt: timestamp
      };
      state.movements.push(movement);
      return movement;
    }

    if (type === 'adjustment') {
      const delta = toNumber(payload.delta, 0);
      if (delta === 0) throw new Error('Düzeltme miktarı 0 olamaz.');

      const prev = getLocationStockInState(state, product.id, warehouse.id, location.id);
      const next = prev + delta;
      if (next < 0) {
        throw new Error(
          `Negatif stok oluşturulamaz! ${warehouse.name} (${location.code}) mevcut miktar: ${prev} ${product.unit}.`
        );
      }

      if (delta > 0) {
        const usedCap = getWarehouseUsedCapacityInState(state, warehouse.id);
        if (usedCap + delta > warehouse.capacity) {
          const avail = Math.max(0, warehouse.capacity - usedCap);
          throw new Error(`${warehouse.name} kapasitesi yetersiz. Kalan boş kapasite: ${avail} birim.`);
        }
      }

      setLocationStockInState(state, product.id, warehouse.id, location.id, next);

      const movement = {
        id: generateId('mov'),
        txNo,
        type,
        productId: product.id,
        productSku: product.sku,
        productName: product.name,
        unit: product.unit,
        unitPrice: product.unitPrice,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        locationId: location.id,
        locationCode: location.code,
        targetWarehouseId: null,
        targetWarehouseName: null,
        targetLocationId: null,
        targetLocationCode: null,
        quantity: Math.abs(delta),
        delta,
        previousStock: prev,
        newStock: next,
        user: operatorName,
        reference,
        note,
        createdAt: timestamp
      };
      state.movements.push(movement);
      return movement;
    }

    throw new Error('Desteklenmeyen işlem.');
  }

  function getOperatorNameById(opId) {
    const found = OPERATORS.find((o) => o.id === opId);
    return found ? found.name : OPERATORS[0].name;
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const fresh = createEmptyState();
        saveState(fresh);
        return fresh;
      }
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        !Array.isArray(parsed.warehouses) ||
        !Array.isArray(parsed.products) ||
        !Array.isArray(parsed.inventory) ||
        !Array.isArray(parsed.movements)
      ) {
        const fresh = createEmptyState();
        saveState(fresh);
        return fresh;
      }
      if (!parsed.nextTxSeq) parsed.nextTxSeq = parsed.movements.length + 1;
      if (!parsed.activeOperatorId) parsed.activeOperatorId = OPERATORS[0].id;
      return parsed;
    } catch (err) {
      console.error('Stockly LocalStorage okuma hatası:', err);
      const fresh = createEmptyState();
      saveState(fresh);
      return fresh;
    }
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Stockly LocalStorage yazma hatası:', err);
      throw new Error('Veriler tarayıcı belleğine kaydedilemedi.');
    }
  }

  // Herkese açık servis API'si
  const StocklyDB = {
    CATEGORIES,
    UNITS,
    OPERATORS,
    MOVEMENT_TYPES,

    resetDemoData() {
      const fresh = createEmptyState();
      saveState(fresh);
      return clone(fresh);
    },

    exportDatabaseJson() {
      const state = loadState();
      return JSON.stringify(
        {
          app: 'Stockly WMS',
          exportedAt: new Date().toISOString(),
          data: state
        },
        null,
        2
      );
    },

    importDatabaseJson(rawJson) {
      let parsed;
      try {
        parsed = JSON.parse(rawJson);
      } catch (e) {
        throw new Error('Geçersiz JSON dosyası.');
      }
      const payload = parsed && parsed.data ? parsed.data : parsed;
      if (
        !payload ||
        !Array.isArray(payload.warehouses) ||
        !Array.isArray(payload.products) ||
        !Array.isArray(payload.inventory) ||
        !Array.isArray(payload.movements)
      ) {
        throw new Error('Yedek dosyası Stockly WMS veri yapısıyla uyumlu değil.');
      }
      if (!payload.nextTxSeq) payload.nextTxSeq = payload.movements.length + 1;
      if (!payload.activeOperatorId) payload.activeOperatorId = OPERATORS[0].id;
      saveState(payload);
      return clone(payload);
    },

    getActiveOperator() {
      const state = loadState();
      return OPERATORS.find((o) => o.id === state.activeOperatorId) || OPERATORS[0];
    },

    setActiveOperator(operatorId) {
      const state = loadState();
      const found = OPERATORS.find((o) => o.id === operatorId);
      if (!found) throw new Error('Operatör bulunamadı.');
      state.activeOperatorId = found.id;
      saveState(state);
      return found;
    },

    previewNextTxNo() {
      const state = loadState();
      const year = new Date().getFullYear();
      const seq = String(state.nextTxSeq || 1).padStart(4, '0');
      return `OP-${year}-${seq}`;
    },

    // --- DEPOLAR ---
    getWarehouses() {
      const state = loadState();
      return state.warehouses.map((wh) => {
        const items = state.inventory.filter((i) => i.warehouseId === wh.id && i.quantity > 0);
        const totalStock = items.reduce((s, i) => s + i.quantity, 0);
        const uniqueProducts = new Set(items.map((i) => i.productId)).size;
        const totalValue = items.reduce((s, i) => {
          const p = state.products.find((pr) => pr.id === i.productId);
          return s + i.quantity * (p ? p.unitPrice : 0);
        }, 0);
        const occupancyRate = wh.capacity > 0 ? Math.min(100, (totalStock / wh.capacity) * 100) : 0;
        return {
          ...clone(wh),
          totalStock,
          uniqueProducts,
          totalValue,
          occupancyRate
        };
      });
    },

    getWarehouseById(warehouseId) {
      return this.getWarehouses().find((w) => w.id === warehouseId) || null;
    },

    createWarehouse(data) {
      const state = loadState();
      const code = normalizeCode(data.code);
      const name = String(data.name || '').trim();
      const address = String(data.address || '').trim();
      const manager = String(data.manager || '').trim() || 'Atanmadı';
      const capacity = toNumber(data.capacity, 0);
      const status = data.status === 'maintenance' ? 'maintenance' : 'active';

      if (!code || !name || !address) {
        throw new Error('Depo kodu, depo adı ve adres zorunludur.');
      }
      if (capacity <= 0) {
        throw new Error('Depo kapasitesi 0’dan büyük olmalıdır.');
      }
      if (state.warehouses.some((w) => normalizeCode(w.code) === code)) {
        throw new Error(`"${code}" depo kodu zaten kayıtlı.`);
      }

      const wh = {
        id: generateId('wh'),
        code,
        name,
        address,
        manager,
        capacity,
        status,
        locations: [
          {
            id: generateId('loc'),
            code: 'A-01-01',
            aisle: 'A',
            rack: '01',
            level: '01',
            note: 'Varsayılan Kabul Lokasyonu'
          }
        ]
      };
      state.warehouses.push(wh);
      saveState(state);
      return clone(wh);
    },

    updateWarehouse(warehouseId, data) {
      const state = loadState();
      const wh = state.warehouses.find((w) => w.id === warehouseId);
      if (!wh) throw new Error('Depo bulunamadı.');

      const code = normalizeCode(data.code);
      const name = String(data.name || '').trim();
      const address = String(data.address || '').trim();
      const manager = String(data.manager || '').trim() || 'Atanmadı';
      const capacity = toNumber(data.capacity, 0);
      const status = data.status === 'maintenance' ? 'maintenance' : 'active';

      if (!code || !name || !address) {
        throw new Error('Depo kodu, depo adı ve adres zorunludur.');
      }
      if (capacity <= 0) {
        throw new Error('Depo kapasitesi 0’dan büyük olmalıdır.');
      }
      if (state.warehouses.some((w) => w.id !== warehouseId && normalizeCode(w.code) === code)) {
        throw new Error(`"${code}" depo kodu başka bir depoda kullanılıyor.`);
      }

      const used = getWarehouseUsedCapacityInState(state, warehouseId);
      if (capacity < used) {
        throw new Error(`Yeni kapasite (${capacity}), depodaki mevcut stoktan (${used}) küçük olamaz.`);
      }

      wh.code = code;
      wh.name = name;
      wh.address = address;
      wh.manager = manager;
      wh.capacity = capacity;
      wh.status = status;
      saveState(state);
      return clone(wh);
    },

    deleteWarehouse(warehouseId) {
      const state = loadState();
      const idx = state.warehouses.findIndex((w) => w.id === warehouseId);
      if (idx < 0) throw new Error('Depo bulunamadı.');

      const used = getWarehouseUsedCapacityInState(state, warehouseId);
      if (used > 0) {
        throw new Error(`Bu depoda ${used} birim aktif stok bulunuyor. Silmeden önce stokları transfer edin veya çıkış yapın.`);
      }

      state.warehouses.splice(idx, 1);
      saveState(state);
      return true;
    },

    addWarehouseLocation(warehouseId, locData) {
      const state = loadState();
      const wh = state.warehouses.find((w) => w.id === warehouseId);
      if (!wh) throw new Error('Depo bulunamadı.');

      const aisle = normalizeCode(locData.aisle);
      const rack = String(locData.rack || '').trim().padStart(2, '0');
      const level = String(locData.level || '').trim().padStart(2, '0');
      const customCode = normalizeCode(locData.code);
      const code = customCode || `${aisle}-${rack}-${level}`;
      const note = String(locData.note || '').trim();

      if (!aisle || !rack || !level) {
        throw new Error('Koridor, raf ve kat/bölüm bilgisi zorunludur.');
      }
      if (wh.locations.some((l) => normalizeCode(l.code) === code)) {
        throw new Error(`"${code}" lokasyon kodu bu depoda zaten mevcut.`);
      }

      const newLoc = {
        id: generateId('loc'),
        code,
        aisle,
        rack,
        level,
        note
      };
      wh.locations.push(newLoc);
      saveState(state);
      return clone(newLoc);
    },

    updateWarehouseLocation(warehouseId, locationId, locData) {
      const state = loadState();
      const wh = state.warehouses.find((w) => w.id === warehouseId);
      if (!wh) throw new Error('Depo bulunamadı.');

      const loc = wh.locations.find((l) => l.id === locationId);
      if (!loc) throw new Error('Lokasyon bulunamadı.');

      const aisle = normalizeCode(locData.aisle);
      const rack = String(locData.rack || '').trim().padStart(2, '0');
      const level = String(locData.level || '').trim().padStart(2, '0');
      const customCode = normalizeCode(locData.code);
      const code = customCode || `${aisle}-${rack}-${level}`;
      const note = String(locData.note || '').trim();

      if (!aisle || !rack || !level) {
        throw new Error('Koridor, raf ve kat/bölüm bilgisi zorunludur.');
      }
      if (wh.locations.some((l) => l.id !== locationId && normalizeCode(l.code) === code)) {
        throw new Error(`"${code}" lokasyon kodu bu depoda zaten mevcut.`);
      }

      loc.aisle = aisle;
      loc.rack = rack;
      loc.level = level;
      loc.code = code;
      loc.note = note;
      saveState(state);
      return clone(loc);
    },

    deleteWarehouseLocation(warehouseId, locationId) {
      const state = loadState();
      const wh = state.warehouses.find((w) => w.id === warehouseId);
      if (!wh) throw new Error('Depo bulunamadı.');
      if (wh.locations.length <= 1) {
        throw new Error('Her depoda en az bir lokasyon bulunmalıdır.');
      }

      const locStock = state.inventory
        .filter((i) => i.warehouseId === warehouseId && i.locationId === locationId)
        .reduce((s, i) => s + i.quantity, 0);
      if (locStock > 0) {
        throw new Error(`Bu lokasyonda ${locStock} birim stok bulunduğu için silinemez.`);
      }

      const idx = wh.locations.findIndex((l) => l.id === locationId);
      if (idx < 0) throw new Error('Lokasyon bulunamadı.');
      wh.locations.splice(idx, 1);
      saveState(state);
      return true;
    },

    // --- ÜRÜNLER ---
    getProducts() {
      const state = loadState();
      return state.products.map((p) => {
        const invRows = state.inventory.filter((i) => i.productId === p.id && i.quantity > 0);
        const totalStock = invRows.reduce((s, i) => s + i.quantity, 0);
        const totalValue = totalStock * toNumber(p.unitPrice, 0);

        const warehouseMap = {};
        invRows.forEach((row) => {
          warehouseMap[row.warehouseId] = (warehouseMap[row.warehouseId] || 0) + row.quantity;
        });

        let stockStatus = 'normal';
        if (totalStock === 0) stockStatus = 'out';
        else if (totalStock <= p.minStock) stockStatus = 'critical';

        return {
          ...clone(p),
          totalStock,
          totalValue,
          stockStatus,
          warehouseStockMap: warehouseMap
        };
      });
    },

    getProductById(productId) {
      return this.getProducts().find((p) => p.id === productId) || null;
    },

    getCategories() {
      const products = this.getProducts();
      const set = new Set(CATEGORIES);
      products.forEach((p) => {
        if (p.category) set.add(p.category);
      });
      return Array.from(set);
    },

    createProduct(data) {
      const state = loadState();
      const sku = normalizeCode(data.sku);
      const barcode = normalizeCode(data.barcode);
      const name = String(data.name || '').trim();
      const category = String(data.category || '').trim() || 'Genel';
      const unit = String(data.unit || '').trim() || 'Adet';
      const unitPrice = toNumber(data.unitPrice, 0);
      const minStock = toNumber(data.minStock, 0);
      const description = String(data.description || '').trim();

      if (!sku || !name) {
        throw new Error('SKU ve ürün adı zorunludur.');
      }
      if (unitPrice < 0 || minStock < 0) {
        throw new Error('Birim fiyat ve minimum stok negatif olamaz.');
      }
      if (state.products.some((p) => normalizeCode(p.sku) === sku)) {
        throw new Error(`"${sku}" SKU kodu sistemde zaten kayıtlı. Aynı SKU ile mükerrer ürün açılamaz.`);
      }
      if (barcode && state.products.some((p) => normalizeCode(p.barcode) === barcode)) {
        throw new Error(`"${barcode}" barkodu başka bir ürüne tanımlıdır. Mükerrer barkod kullanılamaz.`);
      }

      const now = new Date().toISOString();
      const product = {
        id: generateId('prd'),
        sku,
        barcode,
        name,
        category,
        unit,
        unitPrice,
        minStock,
        description,
        createdAt: now,
        updatedAt: now
      };
      state.products.push(product);
      saveState(state);
      return clone(product);
    },

    updateProduct(productId, data) {
      const state = loadState();
      const product = state.products.find((p) => p.id === productId);
      if (!product) throw new Error('Ürün bulunamadı.');

      const sku = normalizeCode(data.sku);
      const barcode = normalizeCode(data.barcode);
      const name = String(data.name || '').trim();
      const category = String(data.category || '').trim() || 'Genel';
      const unit = String(data.unit || '').trim() || 'Adet';
      const unitPrice = toNumber(data.unitPrice, 0);
      const minStock = toNumber(data.minStock, 0);
      const description = String(data.description || '').trim();

      if (!sku || !name) {
        throw new Error('SKU ve ürün adı zorunludur.');
      }
      if (unitPrice < 0 || minStock < 0) {
        throw new Error('Birim fiyat ve minimum stok negatif olamaz.');
      }
      if (state.products.some((p) => p.id !== productId && normalizeCode(p.sku) === sku)) {
        throw new Error(`"${sku}" SKU kodu başka bir üründe kullanılıyor.`);
      }
      if (barcode && state.products.some((p) => p.id !== productId && normalizeCode(p.barcode) === barcode)) {
        throw new Error(`"${barcode}" barkodu başka bir üründe kullanılıyor.`);
      }

      product.sku = sku;
      product.barcode = barcode;
      product.name = name;
      product.category = category;
      product.unit = unit;
      product.unitPrice = unitPrice;
      product.minStock = minStock;
      product.description = description;
      product.updatedAt = new Date().toISOString();

      saveState(state);
      return clone(product);
    },

    deleteProduct(productId) {
      const state = loadState();
      const idx = state.products.findIndex((p) => p.id === productId);
      if (idx < 0) throw new Error('Ürün bulunamadı.');

      const totalStock = state.inventory
        .filter((i) => i.productId === productId)
        .reduce((s, i) => s + i.quantity, 0);
      if (totalStock > 0) {
        throw new Error(`Bu üründe ${totalStock} birim aktif stok bulunduğu için silinemez. Önce stok çıkışı yapın.`);
      }

      state.products.splice(idx, 1);
      state.inventory = state.inventory.filter((i) => i.productId !== productId);
      saveState(state);
      return true;
    },

    // --- ENVANTER & LOKASYON STOKLARI ---
    getInventoryBreakdown(filters = {}) {
      const state = loadState();
      return state.inventory
        .filter((item) => {
          if (item.quantity <= 0) return false;
          if (filters.productId && item.productId !== filters.productId) return false;
          if (filters.warehouseId && item.warehouseId !== filters.warehouseId) return false;
          if (filters.locationId && item.locationId !== filters.locationId) return false;
          return true;
        })
        .map((item) => {
          const product = state.products.find((p) => p.id === item.productId);
          const warehouse = state.warehouses.find((w) => w.id === item.warehouseId);
          const location = warehouse ? warehouse.locations.find((l) => l.id === item.locationId) : null;
          return {
            ...clone(item),
            sku: product ? product.sku : '-',
            productName: product ? product.name : 'Silinmiş Ürün',
            category: product ? product.category : '-',
            unit: product ? product.unit : 'Adet',
            unitPrice: product ? product.unitPrice : 0,
            minStock: product ? product.minStock : 0,
            totalValue: item.quantity * (product ? product.unitPrice : 0),
            warehouseCode: warehouse ? warehouse.code : '-',
            warehouseName: warehouse ? warehouse.name : '-',
            locationCode: location ? location.code : '-'
          };
        });
    },

    getLocationStock(productId, warehouseId, locationId) {
      const state = loadState();
      return getLocationStockInState(state, productId, warehouseId, locationId);
    },

    getProductWarehouseStock(productId, warehouseId) {
      const state = loadState();
      return state.inventory
        .filter((i) => i.productId === productId && i.warehouseId === warehouseId)
        .reduce((s, i) => s + i.quantity, 0);
    },

    // --- OPERASYONLAR & HAREKETLER ---
    executeOperation(payload) {
      const state = loadState();
      const movement = applyOperationToState(state, payload, false);
      saveState(state);
      return clone(movement);
    },

    /**
     * Çoklu operasyon satırını atomik olarak uygular:
     * Herhangi bir satırda hata oluşursa hiçbir değişiklik kaydedilmez.
     */
    executeBatchOperations(payloadList) {
      if (!Array.isArray(payloadList) || payloadList.length === 0) {
        throw new Error('İşlenecek operasyon satırı bulunamadı.');
      }
      const state = loadState();
      const results = [];
      for (let i = 0; i < payloadList.length; i++) {
        try {
          const mov = applyOperationToState(state, payloadList[i], false);
          results.push(mov);
        } catch (err) {
          throw new Error(`Satır ${i + 1}: ${err.message}`);
        }
      }
      saveState(state);
      return clone(results);
    },

    getMovements(filters = {}) {
      const state = loadState();
      const query = String(filters.query || '').trim().toLowerCase();
      const type = filters.type || '';
      const warehouseId = filters.warehouseId || '';
      const user = filters.user || '';
      const dateFrom = filters.dateFrom || '';
      const dateTo = filters.dateTo || '';

      return state.movements
        .slice()
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .filter((m) => {
          if (type && m.type !== type) return false;
          if (
            warehouseId &&
            m.warehouseId !== warehouseId &&
            m.targetWarehouseId !== warehouseId
          ) {
            return false;
          }
          if (user && m.user !== user) return false;
          const mDateKey = formatLocalDateKey(m.createdAt);
          if (dateFrom && mDateKey < dateFrom) return false;
          if (dateTo && mDateKey > dateTo) return false;
          if (query) {
            const haystack = [
              m.txNo,
              m.productSku,
              m.productName,
              m.warehouseName,
              m.targetWarehouseName,
              m.locationCode,
              m.targetLocationCode,
              m.reference,
              m.user,
              m.note
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(query)) return false;
          }
          return true;
        });
    },

    getMovementById(movementId) {
      const state = loadState();
      const found = state.movements.find((m) => m.id === movementId);
      return found ? clone(found) : null;
    },

    // --- DASHBOARD ÖZETİ ---
    getDashboardStats() {
      const products = this.getProducts();
      const warehouses = this.getWarehouses();
      const movements = this.getMovements();
      const todayKey = formatLocalDateKey(new Date());

      const totalProductTypes = products.length;
      const totalStockUnits = products.reduce((s, p) => s + p.totalStock, 0);
      const totalStockValue = products.reduce((s, p) => s + p.totalValue, 0);

      const criticalProducts = products
        .filter((p) => p.stockStatus === 'critical' || p.stockStatus === 'out')
        .sort((a, b) => a.totalStock - a.minStock - (b.totalStock - b.minStock));

      const totalCapacity = warehouses.reduce((s, w) => s + w.capacity, 0);
      const totalWarehouseStock = warehouses.reduce((s, w) => s + w.totalStock, 0);
      const overallOccupancy = totalCapacity > 0 ? Math.min(100, (totalWarehouseStock / totalCapacity) * 100) : 0;

      // Bugünkü giriş ve çıkışlar
      let todayInbound = 0;
      let todayOutbound = 0;
      let todayOpsCount = 0;
      movements.forEach((m) => {
        if (formatLocalDateKey(m.createdAt) === todayKey) {
          todayOpsCount++;
          if (m.type === 'inbound') todayInbound += m.quantity;
          else if (m.type === 'outbound') todayOutbound += m.quantity;
          else if (m.type === 'adjustment' || m.type === 'count') {
            if (m.delta > 0) todayInbound += m.delta;
            else if (m.delta < 0) todayOutbound += Math.abs(m.delta);
          }
        }
      });

      // Son 7 gün günlük giriş / çıkış serisi
      const dailySeries = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = formatLocalDateKey(d);
        const label = d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' });
        let inbound = 0;
        let outbound = 0;
        movements.forEach((m) => {
          if (formatLocalDateKey(m.createdAt) === key) {
            if (m.type === 'inbound') inbound += m.quantity;
            else if (m.type === 'outbound') outbound += m.quantity;
            else if (m.type === 'adjustment' || m.type === 'count') {
              if (m.delta > 0) inbound += m.delta;
              else if (m.delta < 0) outbound += Math.abs(m.delta);
            }
          }
        });
        dailySeries.push({ dateKey: key, label, inbound, outbound });
      }

      // Kategori bazlı stok değeri
      const categoryMap = {};
      products.forEach((p) => {
        if (!categoryMap[p.category]) {
          categoryMap[p.category] = { category: p.category, value: 0, units: 0, count: 0 };
        }
        categoryMap[p.category].value += p.totalValue;
        categoryMap[p.category].units += p.totalStock;
        categoryMap[p.category].count += 1;
      });
      const categoryBreakdown = Object.values(categoryMap).sort((a, b) => b.value - a.value);

      // Depo performans özeti (tüm hareketlerden)
      const whPerfMap = {};
      warehouses.forEach((w) => {
        whPerfMap[w.id] = { id: w.id, code: w.code, name: w.name, inbound: 0, outbound: 0, transferIn: 0, transferOut: 0, opsCount: 0 };
      });
      movements.forEach((m) => {
        if (whPerfMap[m.warehouseId]) {
          whPerfMap[m.warehouseId].opsCount += 1;
          if (m.type === 'inbound') whPerfMap[m.warehouseId].inbound += m.quantity;
          else if (m.type === 'outbound') whPerfMap[m.warehouseId].outbound += m.quantity;
          else if (m.type === 'transfer') whPerfMap[m.warehouseId].transferOut += m.quantity;
          else if (m.type === 'count' || m.type === 'adjustment') {
            if (m.delta > 0) whPerfMap[m.warehouseId].inbound += m.delta;
            else if (m.delta < 0) whPerfMap[m.warehouseId].outbound += Math.abs(m.delta);
          }
        }
        if (m.type === 'transfer' && m.targetWarehouseId && whPerfMap[m.targetWarehouseId]) {
          whPerfMap[m.targetWarehouseId].opsCount += 1;
          whPerfMap[m.targetWarehouseId].transferIn += m.quantity;
        }
      });
      const warehousePerformance = Object.values(whPerfMap);

      return {
        totalProductTypes,
        totalStockUnits,
        totalStockValue,
        criticalCount: criticalProducts.length,
        outOfStockCount: products.filter((p) => p.stockStatus === 'out').length,
        overallOccupancy,
        totalCapacity,
        todayInbound,
        todayOutbound,
        todayOpsCount,
        warehouses,
        criticalProducts,
        recentMovements: movements.slice(0, 8),
        dailySeries,
        categoryBreakdown,
        warehousePerformance
      };
    },

    // --- ABC ANALİZİ ---
    getAbcAnalysis(filters = {}) {
      const whId = filters.warehouseId || '';
      const cat = filters.category || '';
      const products = this.getProducts()
        .filter((p) => {
          if (cat && p.category !== cat) return false;
          if (whId && !(p.warehouseStockMap[whId] > 0)) return false;
          return true;
        })
        .map((p) => {
          const qty = whId ? p.warehouseStockMap[whId] || 0 : p.totalStock;
          const val = qty * toNumber(p.unitPrice, 0);
          return {
            ...p,
            scopedQty: qty,
            scopedValue: val
          };
        })
        .sort((a, b) => b.scopedValue - a.scopedValue);

      const grandTotal = products.reduce((s, p) => s + p.scopedValue, 0);
      let cumulative = 0;

      return products.map((p) => {
        const sharePct = grandTotal > 0 ? (p.scopedValue / grandTotal) * 100 : 0;
        const prevCumPct = grandTotal > 0 ? (cumulative / grandTotal) * 100 : 100;
        cumulative += p.scopedValue;
        const cumPct = grandTotal > 0 ? (cumulative / grandTotal) * 100 : 100;

        let abcClass = 'C';
        if (p.scopedValue > 0) {
          if (prevCumPct < 80) abcClass = 'A';
          else if (prevCumPct < 95) abcClass = 'B';
        }

        return {
          ...p,
          sharePct,
          cumPct,
          abcClass
        };
      });
    },

    // --- GLOBAL ARAMA ---
    globalSearch(query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return { products: [], warehouses: [], movements: [] };

      const products = this.getProducts()
        .filter(
          (p) =>
            p.sku.toLowerCase().includes(q) ||
            (p.barcode && p.barcode.toLowerCase().includes(q)) ||
            p.name.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
        )
        .slice(0, 5);

      const warehouses = this.getWarehouses()
        .filter(
          (w) =>
            w.code.toLowerCase().includes(q) ||
            w.name.toLowerCase().includes(q) ||
            w.address.toLowerCase().includes(q)
        )
        .slice(0, 3);

      const movements = this.getMovements({ query: q }).slice(0, 4);

      return { products, warehouses, movements };
    }
  };

  global.StocklyDB = StocklyDB;
  global.StocklyUtils = {
    formatLocalDateKey,
    normalizeCode,
    toNumber
  };
})(window);