// ============================================================
// БАЗА ДАННЫХ (IndexedDB) — локальное хранилище
// ============================================================
let db;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("FireExtDB", 1);
    
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };
    
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      
      // Таблица огнетушителей
      if (!database.objectStoreNames.contains("extinguishers")) {
        const extStore = database.createObjectStore("extinguishers", { keyPath: "id" });
        extStore.createIndex("inventoryNumber", "inventoryNumber", { unique: true });
        extStore.createIndex("stationId", "stationId");
      }
      
      // Таблица проверок
      if (!database.objectStoreNames.contains("inspections")) {
        const inspStore = database.createObjectStore("inspections", { keyPath: "id" });
        inspStore.createIndex("extinguisherId", "extinguisherId");
        inspStore.createIndex("date", "date");
      }
    };
  });
}

// Универсальные функции для работы с БД
function dbAdd(storeName, data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const request = store.add(data);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbGet(storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbUpdate(storeName, data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const request = store.put(data);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbDelete(storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

// ============================================================
// НАВИГАЦИЯ
// ============================================================
function switchTab(tabName) {
  document.querySelectorAll('.tab-content').forEach(el => el.style.display = 'none');
  document.querySelectorAll('.nav button').forEach(btn => btn.classList.remove('active'));
  
  document.getElementById(`tab-${tabName}`).style.display = 'block';
  document.querySelector(`.nav button[data-tab="${tabName}"]`).classList.add('active');
  
  // Обновляем данные при переключении
  if (tabName === 'dashboard') updateDashboard();
  if (tabName === 'stations') renderStations();
  if (tabName === 'extinguishers') renderExtinguishers();
  if (tabName === 'scan') {
    // При входе на вкладку сканера — останавливаем сканер если был запущен
  } else {
    stopScanner();
  }
}

document.querySelectorAll('.nav button').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ============================================================
// ДАШБОРД
// ============================================================
async function updateDashboard() {
  const extinguishers = await dbGetAll("extinguishers");
  const inspections = await dbGetAll("inspections");
  
  const today = new Date();
  const in30days = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);
  
  let okCount = 0, warnCount = 0, dangerCount = 0;
  
  extinguishers.forEach(ext => {
    const nextDate = new Date(ext.nextRechargeDate);
    if (nextDate < today) dangerCount++;
    else if (nextDate < in30days) warnCount++;
    else okCount++;
  });
  
  document.getElementById('kpi-total').textContent = extinguishers.length;
  document.getElementById('kpi-ok').textContent = okCount;
  document.getElementById('kpi-warn').textContent = warnCount;
  document.getElementById('kpi-danger').textContent = dangerCount;
  
  // Последние 5 проверок
  const recent = inspections
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 5);
  
  const recentEl = document.getElementById('recent-inspections');
  if (recent.length === 0) {
    recentEl.innerHTML = '<div class="empty"><div class="empty-icon">📋</div>Проверок пока нет</div>';
  } else {
    recentEl.innerHTML = recent.map(async insp => {
      const ext = await dbGet("extinguishers", insp.extinguisherId);
      const station = STATIONS.find(s => s.id === ext?.stationId);
      return `
        <div class="list-item">
          <div class="main">
            <div class="title">${ext?.typeName || '—'} (инв. № ${ext?.inventoryNumber || '—'})</div>
            <div class="sub">${station?.name || '—'} • ${new Date(insp.date).toLocaleDateString('ru-RU')}</div>
          </div>
          <span class="badge badge-ok">${insp.status === 'ok' ? 'Норма' : 'Дефект'}</span>
        </div>
      `;
    }).join('');
    
    // Так как мы используем async внутри map, нужно перерендерить
    const items = await Promise.all(recent.map(async insp => {
      const ext = await dbGet("extinguishers", insp.extinguisherId);
      const station = STATIONS.find(s => s.id === ext?.stationId);
      return `
        <div class="list-item">
          <div class="main">
            <div class="title">${ext?.typeName || '—'} (инв. № ${ext?.inventoryNumber || '—'})</div>
            <div class="sub">${station?.name || '—'} • ${new Date(insp.date).toLocaleDateString('ru-RU')}</div>
          </div>
          <span class="badge ${insp.status === 'ok' ? 'badge-ok' : 'badge-danger'}">${insp.status === 'ok' ? 'Норма' : 'Дефект'}</span>
        </div>
      `;
    }));
    recentEl.innerHTML = items.join('');
  }
}

// ============================================================
// СПИСОК СЭС
// ============================================================
async function renderStations(filter = '') {
  const extinguishers = await dbGetAll("extinguishers");
  const list = document.getElementById('stations-list');
  
  const filtered = STATIONS.filter(s => 
    s.name.toLowerCase().includes(filter.toLowerCase()) ||
    s.responsible.toLowerCase().includes(filter.toLowerCase())
  );
  
  list.innerHTML = filtered.map(station => {
    const count = extinguishers.filter(e => e.stationId === station.id).length;
    const danger = extinguishers.filter(e => {
      if (e.stationId !== station.id) return false;
      return new Date(e.nextRechargeDate) < new Date();
    }).length;
    
    return `
      <div class="list-item" onclick="showStationDetail(${station.id})">
        <div class="main">
          <div class="title">${station.name}</div>
          <div class="sub">Ответственный: ${station.responsible}</div>
        </div>
        <div style="text-align: right;">
          <div style="font-weight: 600; font-size: 18px;">${count}</div>
          ${danger > 0 ? `<span class="badge badge-danger">${danger} проср.</span>` : ''}
        </div>
      </div>
    `;
  }).join('');
  
  if (filtered.length === 0) {
    list.innerHTML = '<div class="empty"><div class="empty-icon">🔍</div>Ничего не найдено</div>';
  }
}

document.getElementById('station-search').addEventListener('input', (e) => {
  renderStations(e.target.value);
});

async function showStationDetail(stationId) {
  const station = STATIONS.find(s => s.id === stationId);
  const extinguishers = await dbGetAll("extinguishers");
  const stationExtinguishers = extinguishers.filter(e => e.stationId === stationId);
  
  // Группируем по местам
  const byLocation = {};
  stationExtinguishers.forEach(ext => {
    if (!byLocation[ext.location]) byLocation[ext.location] = [];
    byLocation[ext.location].push(ext);
  });
  
  let html = `
    <h2>${station.name}</h2>
    <p style="color: #666; margin-bottom: 16px;">Ответственный: ${station.responsible}</p>
  `;
  
  if (stationExtinguishers.length === 0) {
    html += '<div class="empty"><div class="empty-icon">🧯</div>Огнетушители не добавлены</div>';
  } else {
    html += Object.entries(byLocation).map(([loc, exts]) => `
      <div class="card">
        <h3>${loc} <span class="badge badge-ok">${exts.length} шт.</span></h3>
        ${exts.map(ext => {
          const daysLeft = Math.ceil((new Date(ext.nextRechargeDate) - new Date()) / (1000*60*60*24));
          const badge = daysLeft < 0 ? 'badge-danger' : daysLeft < 30 ? 'badge-warn' : 'badge-ok';
          const text = daysLeft < 0 ? `Просрочено ${Math.abs(daysLeft)} дн.` : `${daysLeft} дн. до ТО`;
          return `
            <div class="list-item" onclick="showExtinguisherCard('${ext.id}')">
              <div class="main">
                <div class="title">${ext.typeName}</div>
                <div class="sub">Инв. № ${ext.inventoryNumber}</div>
              </div>
              <span class="badge ${badge}">${text}</span>
            </div>
          `;
        }).join('')}
      </div>
    `).join('');
  }
  
  html += `<button class="btn btn-secondary" onclick="closeModal('modal-extinguisher')" style="margin-top: 12px; width: 100%;">Закрыть</button>`;
  
  document.getElementById('modal-extinguisher-content').innerHTML = html;
  document.getElementById('modal-extinguisher').classList.add('active');
}

// ============================================================
// СПИСОК ОГНЕТУШИТЕЛЕЙ
// ============================================================
async function renderExtinguishers(filter = '') {
  const extinguishers = await dbGetAll("extinguishers");
  const list = document.getElementById('extinguishers-list');
  
  const filtered = extinguishers.filter(e => 
    e.inventoryNumber.toLowerCase().includes(filter.toLowerCase())
  );
  
  list.innerHTML = filtered.map(ext => {
    const station = STATIONS.find(s => s.id === ext.stationId);
    const daysLeft = Math.ceil((new Date(ext.nextRechargeDate) - new Date()) / (1000*60*60*24));
    const badge = daysLeft < 0 ? 'badge-danger' : daysLeft < 30 ? 'badge-warn' : 'badge-ok';
    const text = daysLeft < 0 ? `Просрочено ${Math.abs(daysLeft)} дн.` : `${daysLeft} дн.`;
    
    return `
      <div class="list-item" onclick="showExtinguisherCard('${ext.id}')">
        <div class="main">
          <div class="title">${ext.typeName} — инв. № ${ext.inventoryNumber}</div>
          <div class="sub">${station?.name || '—'} • ${ext.location}</div>
        </div>
        <span class="badge ${badge}">${text}</span>
      </div>
    `;
  }).join('');
  
  if (filtered.length === 0) {
    list.innerHTML = '<div class="empty"><div class="empty-icon">🧯</div>Огнетушители не добавлены</div>';
  }
}

document.getElementById('ext-search').addEventListener('input', (e) => {
  renderExtinguishers(e.target.value);
});

// ============================================================
// КАРТОЧКА ОГНЕТУШИТЕЛЯ
// ============================================================
async function showExtinguisherCard(extId) {
  const ext = await dbGet("extinguishers", extId);
  if (!ext) return;
  
  const station = STATIONS.find(s => s.id === ext.stationId);
  const inspections = await dbGetAll("inspections");
  const extInspections = inspections
    .filter(i => i.extinguisherId === extId)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  
  const daysLeft = Math.ceil((new Date(ext.nextRechargeDate) - new Date()) / (1000*60*60*24));
  const statusBadge = daysLeft < 0 
    ? `<span class="badge badge-danger">Просрочено ${Math.abs(daysLeft)} дн.</span>`
    : daysLeft < 30 
    ? `<span class="badge badge-warn">Скоро ТО: ${daysLeft} дн.</span>`
    : `<span class="badge badge-ok">В норме: ${daysLeft} дн.</span>`;
  
  let html = `
    <h2>${ext.typeName}</h2>
    <p style="color: #666; margin-bottom: 12px;">Инв. № ${ext.inventoryNumber} ${statusBadge}</p>
    
    <div class="card" style="background: #f5f5f5; box-shadow: none;">
      <p><strong>СЭС:</strong> ${station?.name || '—'}</p>
      <p><strong>Место:</strong> ${ext.location}</p>
      <p><strong>Ответственный:</strong> ${station?.responsible || '—'}</p>
      <p><strong>Последняя перезарядка:</strong> ${new Date(ext.lastRechargeDate).toLocaleDateString('ru-RU')}</p>
      <p><strong>Следующая перезарядка:</strong> ${new Date(ext.nextRechargeDate).toLocaleDateString('ru-RU')}</p>
    </div>
    
    <button class="btn btn-success" onclick="showInspectionForm('${ext.id}')" style="margin-top: 12px; width: 100%;">
      ✓ Провести проверку
    </button>
    
    <h3 style="margin-top: 20px; margin-bottom: 12px;">История проверок</h3>
  `;
  
  if (extInspections.length === 0) {
    html += '<div class="empty" style="padding: 20px;">Проверок ещё не было</div>';
  } else {
    html += extInspections.slice(0, 10).map(insp => `
      <div class="card" style="background: #f9f9f9; box-shadow: none;">
        <p><strong>${new Date(insp.date).toLocaleString('ru-RU')}</strong></p>
        <p>Статус: ${insp.status === 'ok' ? '✅ Норма' : '❌ Дефект'}</p>
        <p>Давление: ${insp.pressureOk ? '✓' : '✗'} | Пломба: ${insp.sealOk ? '✓' : '✗'}</p>
        ${insp.comment ? `<p>Комментарий: ${insp.comment}</p>` : ''}
      </div>
    `).join('');
  }
  
  html += `
    <button class="btn btn-secondary" onclick="closeModal('modal-extinguisher')" style="margin-top: 12px; width: 100%;">Закрыть</button>
    <button class="btn btn-secondary" onclick="deleteExtinguisher('${ext.id}')" style="margin-top: 8px; width: 100%; background: #ffebee; color: #c62828;">
      🗑 Удалить огнетушитель
    </button>
  `;
  
  document.getElementById('modal-extinguisher-content').innerHTML = html;
  document.getElementById('modal-extinguisher').classList.add('active');
}

// ============================================================
// ФОРМА ПРОВЕРКИ
// ============================================================
function showInspectionForm(extId) {
  const html = `
    <h2>Проверка огнетушителя</h2>
    <div class="form-group">
      <label class="checkbox-group">
        <input type="checkbox" id="insp-pressure" checked>
        <span>Давление в норме (манометр в зелёной зоне)</span>
      </label>
      <label class="checkbox-group">
        <input type="checkbox" id="insp-seal" checked>
        <span>Пломба целая</span>
      </label>
      <label class="checkbox-group">
        <input type="checkbox" id="insp-body" checked>
        <span>Корпус без повреждений</span>
      </label>
      <label class="checkbox-group">
        <input type="checkbox" id="insp-place" checked>
        <span>Находится на установленном месте</span>
      </label>
    </div>
    <div class="form-group">
      <label>Комментарий (необязательно)</label>
      <textarea id="insp-comment" rows="3" placeholder="Например: следы коррозии на корпусе"></textarea>
    </div>
    <button class="btn btn-success" onclick="saveInspection('${extId}')" style="width: 100%;">
      ✓ Сохранить проверку
    </button>
    <button class="btn btn-secondary" onclick="closeModal('modal-inspection')" style="margin-top: 8px; width: 100%;">
      Отмена
    </button>
  `;
  
  document.getElementById('modal-inspection-content').innerHTML = html;
  document.getElementById('modal-inspection').classList.add('active');
}

async function saveInspection(extId) {
  const pressureOk = document.getElementById('insp-pressure').checked;
  const sealOk = document.getElementById('insp-seal').checked;
  const bodyOk = document.getElementById('insp-body').checked;
  const placeOk = document.getElementById('insp-place').checked;
  const comment = document.getElementById('insp-comment').value;
  
  const allOk = pressureOk && sealOk && bodyOk && placeOk;
  
  const inspection = {
    id: 'insp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    extinguisherId: extId,
    date: new Date().toISOString(),
    status: allOk ? 'ok' : 'defect',
    pressureOk, sealOk, bodyOk, placeOk,
    comment
  };
  
  await dbAdd("inspections", inspection);
  closeModal('modal-inspection');
  closeModal('modal-extinguisher');
  alert('✓ Проверка сохранена');
  updateDashboard();
}

// ============================================================
// ДОБАВЛЕНИЕ ОГНЕТУШИТЕЛЯ
// ============================================================
function showAddExtinguisherModal() {
  // Заполняем выпадающие списки
  const stationSelect = document.getElementById('new-station');
  stationSelect.innerHTML = STATIONS.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
  
  const locationSelect = document.getElementById('new-location');
  locationSelect.innerHTML = LOCATIONS.map(l => `<option value="${l}">${l}</option>`).join('');
  
  const typeSelect = document.getElementById('new-type');
  typeSelect.innerHTML = EXTINGUISHER_TYPES.map(t => `<option value="${t.id}">${t.name} (${t.category})</option>`).join('');
  
  // По умолчанию — сегодняшняя дата
  document.getElementById('new-recharge-date').value = new Date().toISOString().split('T')[0];
  
  document.getElementById('modal-add').classList.add('active');
}

async function saveNewExtinguisher() {
  const invNumber = document.getElementById('new-inv-number').value.trim();
  if (!invNumber) {
    alert('Введите инвентарный номер');
    return;
  }
  
  const stationId = parseInt(document.getElementById('new-station').value);
  const location = document.getElementById('new-location').value;
  const typeId = parseInt(document.getElementById('new-type').value);
  const lastRechargeDate = document.getElementById('new-recharge-date').value;
  
  const type = EXTINGUISHER_TYPES.find(t => t.id === typeId);
  
  // Рассчитываем следующую перезарядку (5 лет для ОП, 5 лет для ОУ по умолчанию)
  const lastDate = new Date(lastRechargeDate);
  const nextDate = new Date(lastDate);
  nextDate.setFullYear(nextDate.getFullYear() + 5);
  
  const extinguisher = {
    id: 'ext_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    inventoryNumber: invNumber,
    stationId,
    location,
    typeId,
    typeName: type.name,
    category: type.category,
    lastRechargeDate: lastDate.toISOString(),
    nextRechargeDate: nextDate.toISOString(),
    createdAt: new Date().toISOString()
  };
  
  try {
    await dbAdd("extinguishers", extinguisher);
    closeModal('modal-add');
    document.getElementById('new-inv-number').value = '';
    alert('✓ Огнетушитель добавлен');
    renderExtinguishers();
    updateDashboard();
  } catch (e) {
    alert('Ошибка: огнетушитель с таким инвентарным номером уже существует');
  }
}

async function deleteExtinguisher(extId) {
  if (!confirm('Удалить огнетушитель и всю историю его проверок?')) return;
  
  await dbDelete("extinguishers", extId);
  
  // Удаляем связанные проверки
  const inspections = await dbGetAll("inspections");
  for (const insp of inspections.filter(i => i.extinguisherId === extId)) {
    await dbDelete("inspections", insp.id);
  }
  
  closeModal('modal-extinguisher');
  renderExtinguishers();
  updateDashboard();
}

// ============================================================
// QR-СКАНЕР
// ============================================================
let html5QrCode = null;
let scannerRunning = false;

async function toggleScanner() {
  if (scannerRunning) {
    stopScanner();
  } else {
    await startScanner();
  }
}

async function startScanner() {
  html5QrCode = new Html5Qrcode("qr-reader");
  
  try {
    await html5QrCode.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 250 } },
      onScanSuccess,
      onScanFailure
    );
    scannerRunning = true;
    document.getElementById('scan-btn').textContent = '⏹ Остановить сканер';
  } catch (err) {
    alert('Не удалось запустить камеру: ' + err);
  }
}

async function stopScanner() {
  if (html5QrCode && scannerRunning) {
    try {
      await html5QrCode.stop();
      scannerRunning = false;
      document.getElementById('scan-btn').textContent = '📷 Включить камеру';
    } catch (e) {}
  }
}

function onScanSuccess(decodedText) {
  // Останавливаем сканер после успешного считывания
  stopScanner();
  
  // Ищем огнетушитель по QR (в QR может быть инвентарный номер или ID)
  findByQR(decodedText);
}

function onScanFailure(error) {
  // Игнорируем ошибки — это нормальный процесс сканирования
}

async function findByQR(qrData) {
  const extinguishers = await dbGetAll("extinguishers");
  
  // Ищем по инвентарному номеру или ID
  let found = extinguishers.find(e => 
    e.inventoryNumber === qrData || 
    e.id === qrData ||
    qrData.includes(e.inventoryNumber)
  );
  
  if (found) {
    showExtinguisherCard(found.id);
  } else {
    if (confirm(`Огнетушитель с данными "${qrData}" не найден. Создать новый?`)) {
      showAddExtinguisherModal();
      document.getElementById('new-inv-number').value = qrData;
    }
  }
}

async function findByInventoryNumber() {
  const invNumber = document.getElementById('manual-inv').value.trim();
  if (!invNumber) return;
  
  const extinguishers = await dbGetAll("extinguishers");
  const found = extinguishers.find(e => e.inventoryNumber === invNumber);
  
  if (found) {
    showExtinguisherCard(found.id);
  } else {
    alert('Огнетушитель не найден');
  }
}

// ============================================================
// ЭКСПОРТ / ИМПОРТ ДАННЫХ
// ============================================================
async function exportData() {
  const extinguishers = await dbGetAll("extinguishers");
  const inspections = await dbGetAll("inspections");
  
  const data = {
    version: 1,
    exportDate: new Date().toISOString(),
    extinguishers,
    inspections
  };
  
  // Экспорт в JSON (для импорта в другое устройство)
  const jsonBlob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  downloadBlob(jsonBlob, `fire-ext-data-${new Date().toISOString().split('T')[0]}.json`);
  
  // Экспорт в CSV (для Excel)
  const csv = generateCSV(extinguishers, inspections);
  const csvBlob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  downloadBlob(csvBlob, `fire-ext-report-${new Date().toISOString().split('T')[0]}.csv`);
  
  alert('✓ Данные экспортированы (JSON + CSV для Excel)');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function generateCSV(extinguishers, inspections) {
  let csv = 'Инв. номер;Тип;СЭС;Место;Последняя перезарядка;Следующая перезарядка;Статус;Всего проверок\n';
  
  extinguishers.forEach(ext => {
    const station = STATIONS.find(s => s.id === ext.stationId);
    const extInspections = inspections.filter(i => i.extinguisherId === ext.id);
    const daysLeft = Math.ceil((new Date(ext.nextRechargeDate) - new Date()) / (1000*60*60*24));
    const status = daysLeft < 0 ? 'Просрочено' : daysLeft < 30 ? 'Скоро ТО' : 'Норма';
    
    csv += `${ext.inventoryNumber};${ext.typeName};${station?.name || ''};${ext.location};${new Date(ext.lastRechargeDate).toLocaleDateString('ru-RU')};${new Date(ext.nextRechargeDate).toLocaleDateString('ru-RU')};${status};${extInspections.length}\n`;
  });
  
  return csv;
}

async function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  if (!confirm('Импорт заменит все текущие данные. Продолжить?')) return;
  
  const text = await file.text();
  const data = JSON.parse(text);
  
  // Очищаем БД
  const oldExt = await dbGetAll("extinguishers");
  for (const e of oldExt) await dbDelete("extinguishers", e.id);
  
  const oldInsp = await dbGetAll("inspections");
  for (const i of oldInsp) await dbDelete("inspections", i.id);
  
  // Импортируем
  for (const ext of data.extinguishers) await dbAdd("extinguishers", ext);
  for (const insp of data.inspections) await dbAdd("inspections", insp);
  
  alert(`✓ Импортировано: ${data.extinguishers.length} огнетушителей, ${data.inspections.length} проверок`);
  updateDashboard();
  renderExtinguishers();
  renderStations();
}

// ============================================================
// МОДАЛЬНЫЕ ОКНА
// ============================================================
function closeModal(modalId) {
  document.getElementById(modalId).classList.remove('active');
}

// Закрытие по клику на фон
document.querySelectorAll('.modal').forEach(modal => {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('active');
  });
});

// ============================================================
// ОНЛАЙН/ОФФЛАЙН СТАТУС
// ============================================================
function updateOnlineStatus() {
  const el = document.getElementById('sync-status');
  if (navigator.onLine) {
    el.textContent = '● Онлайн';
    el.className = 'sync-status online';
  } else {
    el.textContent = '● Офлайн';
    el.className = 'sync-status offline';
  }
}

window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);

// ============================================================
// ЗАПУСК ПРИЛОЖЕНИЯ
// ============================================================
async function initApp() {
  await openDB();
  updateOnlineStatus();
  updateDashboard();
  
  // Приветствие при первом запуске
  const extinguishers = await dbGetAll("extinguishers");
  if (extinguishers.length === 0) {
    setTimeout(() => {
      alert('Добро пожаловать!\n\nПриложение готово к работе.\n\nЧтобы начать:\n1. Перейдите на вкладку "Огнетушители"\n2. Нажмите "+ Добавить огнетушитель"\n3. Заполните данные по вашим огнетушителям\n\nСовет: для быстрого ввода используйте вкладку "Сканер" — можно сканировать QR-коды или вводить инвентарные номера вручную.');
    }, 500);
  }
}

initApp();