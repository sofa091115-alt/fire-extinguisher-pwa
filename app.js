// ============================================================
// БАЗА ДАННЫХ (IndexedDB)
// ============================================================
let db;
let editingExtinguisherId = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("FireExtDB", 2);
    
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };
    
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      
      if (!database.objectStoreNames.contains("extinguishers")) {
        const extStore = database.createObjectStore("extinguishers", { keyPath: "id" });
        extStore.createIndex("inventoryNumber", "inventoryNumber", { unique: true });
        extStore.createIndex("stationId", "stationId");
      }
      
      if (!database.objectStoreNames.contains("inspections")) {
        const inspStore = database.createObjectStore("inspections", { keyPath: "id" });
        inspStore.createIndex("extinguisherId", "extinguisherId");
        inspStore.createIndex("date", "date");
      }
      
      if (event.oldVersion < 2) {
        const extStore = event.target.transaction.objectStore("extinguishers");
        extStore.openCursor().onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            const data = cursor.value;
            if (!data.serialNumber) data.serialNumber = '';
            if (!data.manufactureDate) data.manufactureDate = '';
            if (!data.pressure) data.pressure = '';
            if (!data.lastInspectionDate) data.lastInspectionDate = '';
            if (!data.nextInspectionDate) data.nextInspectionDate = '';
            if (!data.comment) data.comment = '';
            cursor.update(data);
            cursor.continue();
          }
        };
      }
    };
  });
}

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
  
  if (tabName === 'dashboard') updateDashboard();
  if (tabName === 'stations') renderStations();
  if (tabName === 'extinguishers') renderExtinguishers();
  if (tabName === 'journal') {
    initJournalFilter();
    renderJournal();
  }
  if (tabName !== 'scan') stopScanner();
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
  
  const recent = inspections
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 5);
  
  const recentEl = document.getElementById('recent-inspections');
  if (recent.length === 0) {
    recentEl.innerHTML = '<div class="empty"><div class="empty-icon">📋</div>Проверок пока нет</div>';
  } else {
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
  
  const formatDate = (d) => d ? new Date(d).toLocaleDateString('ru-RU') : '—';
  const formatMonth = (m) => m ? m : '—';
  
  let html = `
    <h2>${ext.typeName}</h2>
    <p style="color: #666; margin-bottom: 12px;">Инв. № ${ext.inventoryNumber} ${statusBadge}</p>
    
    <div class="card" style="background: #f5f5f5; box-shadow: none;">
      <p><strong>СЭС:</strong> ${station?.name || '—'}</p>
      <p><strong>Место:</strong> ${ext.location}</p>
      <p><strong>Ответственный:</strong> ${station?.responsible || '—'}</p>
      <p><strong>Заводской номер:</strong> ${ext.serialNumber || '—'}</p>
      <p><strong>Дата изготовления:</strong> ${formatMonth(ext.manufactureDate)}</p>
      <p><strong>Дата последней зарядки:</strong> ${formatMonth(ext.lastRechargeDate)}</p>
      <p><strong>Следующая зарядка:</strong> ${formatDate(ext.nextRechargeDate)}</p>
      <p><strong>Давление/масса:</strong> ${ext.pressure || '—'}</p>
      <p><strong>Следующий осмотр:</strong> ${formatDate(ext.nextInspectionDate)}</p>
      ${ext.comment ? `<p><strong>Примечание:</strong> ${ext.comment}</p>` : ''}
    </div>
    
    <button class="btn btn-info" onclick="editExtinguisher('${ext.id}')" style="margin-top: 12px; width: 100%;">
      ✏️ Редактировать
    </button>
    <button class="btn btn-info" onclick="showQRCode('${ext.id}')" style="margin-top: 8px; width: 100%;">
      📱 Сгенерировать QR-код
    </button>
    <button class="btn btn-success" onclick="showInspectionForm('${ext.id}')" style="margin-top: 8px; width: 100%;">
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
// РЕДАКТИРОВАНИЕ ОГНЕТУШИТЕЛЯ
// ============================================================
async function editExtinguisher(extId) {
  const ext = await dbGet("extinguishers", extId);
  if (!ext) return;
  
  editingExtinguisherId = extId;
  
  const stationSelect = document.getElementById('new-station');
  stationSelect.innerHTML = STATIONS.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
  
  const locationSelect = document.getElementById('new-location');
  locationSelect.innerHTML = LOCATIONS.map(l => `<option value="${l}">${l}</option>`).join('');
  
  const typeSelect = document.getElementById('new-type');
  typeSelect.innerHTML = EXTINGUISHER_TYPES.map(t => `<option value="${t.id}">${t.name} (${t.category})</option>`).join('');
  
  document.getElementById('new-inv-number').value = ext.inventoryNumber || '';
  document.getElementById('new-serial-number').value = ext.serialNumber || '';
  document.getElementById('new-type').value = ext.typeId;
  document.getElementById('new-station').value = ext.stationId;
  document.getElementById('new-location').value = ext.location;
  document.getElementById('new-manufacture-date').value = ext.manufactureDate || '';
  document.getElementById('new-recharge-date').value = ext.lastRechargeDate || '';
  document.getElementById('new-pressure').value = ext.pressure || '';
  document.getElementById('new-next-inspection').value = ext.nextInspectionDate ? ext.nextInspectionDate.split('T')[0] : '';
  document.getElementById('new-comment').value = ext.comment || '';
  
  document.getElementById('modal-add-title').textContent = 'Редактировать огнетушитель';
  document.getElementById('modal-add').classList.add('active');
  closeModal('modal-extinguisher');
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
  
  const ext = await dbGet("extinguishers", extId);
  if (ext) {
    ext.lastInspectionDate = new Date().toISOString().split('T')[0];
    const nextDate = new Date();
    nextDate.setMonth(nextDate.getMonth() + 3);
    ext.nextInspectionDate = nextDate.toISOString().split('T')[0];
    await dbUpdate("extinguishers", ext);
  }
  
  closeModal('modal-inspection');
  closeModal('modal-extinguisher');
  alert('✓ Проверка сохранена. Дата следующего осмотра установлена через 3 месяца.');
  updateDashboard();
}

// ============================================================
// ДОБАВЛЕНИЕ/СОХРАНЕНИЕ ОГНЕТУШИТЕЛЯ
// ============================================================
function showAddExtinguisherModal() {
  editingExtinguisherId = null;
  
  const stationSelect = document.getElementById('new-station');
  stationSelect.innerHTML = STATIONS.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
  
  const locationSelect = document.getElementById('new-location');
  locationSelect.innerHTML = LOCATIONS.map(l => `<option value="${l}">${l}</option>`).join('');
  
  const typeSelect = document.getElementById('new-type');
  typeSelect.innerHTML = EXTINGUISHER_TYPES.map(t => `<option value="${t.id}">${t.name} (${t.category})</option>`).join('');
  
  document.getElementById('new-inv-number').value = '';
  document.getElementById('new-serial-number').value = '';
  document.getElementById('new-manufacture-date').value = '';
  document.getElementById('new-recharge-date').value = new Date().toISOString().slice(0, 7);
  document.getElementById('new-pressure').value = '';
  document.getElementById('new-next-inspection').value = '';
  document.getElementById('new-comment').value = '';
  
  document.getElementById('modal-add-title').textContent = 'Новый огнетушитель';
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
  
  const nextDate = lastRechargeDate ? new Date(lastRechargeDate + '-01') : new Date();
  nextDate.setFullYear(nextDate.getFullYear() + 5);
  const nextRechargeDate = nextDate.toISOString().slice(0, 7) + '-01';
  
  const extinguisher = {
    id: editingExtinguisherId || ('ext_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5)),
    inventoryNumber: invNumber,
    serialNumber: document.getElementById('new-serial-number').value.trim(),
    stationId,
    location,
    typeId,
    typeName: type.name,
    category: type.category,
    manufactureDate: document.getElementById('new-manufacture-date').value,
    lastRechargeDate: lastRechargeDate ? lastRechargeDate + '-01' : new Date().toISOString(),
    nextRechargeDate,
    pressure: document.getElementById('new-pressure').value.trim(),
    nextInspectionDate: document.getElementById('new-next-inspection').value,
    lastInspectionDate: '',
    comment: document.getElementById('new-comment').value.trim(),
    createdAt: editingExtinguisherId ? undefined : new Date().toISOString()
  };
  
  try {
    if (editingExtinguisherId) {
      await dbUpdate("extinguishers", extinguisher);
      alert('✓ Огнетушитель обновлён');
      editingExtinguisherId = null;
    } else {
      await dbAdd("extinguishers", extinguisher);
      alert('✓ Огнетушитель добавлен');
    }
    closeModal('modal-add');
    renderExtinguishers();
    updateDashboard();
  } catch (e) {
    alert('Ошибка: огнетушитель с таким инвентарным номером уже существует');
  }
}

async function deleteExtinguisher(extId) {
  if (!confirm('Удалить огнетушитель и всю историю его проверок?')) return;
  
  await dbDelete("extinguishers", extId);
  
  const inspections = await dbGetAll("inspections");
  for (const insp of inspections.filter(i => i.extinguisherId === extId)) {
    await dbDelete("inspections", insp.id);
  }
  
  closeModal('modal-extinguisher');
  renderExtinguishers();
  updateDashboard();
}

// ============================================================
// ЖУРНАЛ ПО ГОСТ Р 59641-2021
// ============================================================
async function initJournalFilter() {
  const select = document.getElementById('journal-station-filter');
  const currentValue = select.value;
  
  select.innerHTML = '<option value="all">Все СЭС</option>';
  STATIONS.forEach(s => {
    select.innerHTML += `<option value="${s.id}">${s.name}</option>`;
  });
  
  if (currentValue) select.value = currentValue;
  
  select.onchange = () => renderJournal();
}

async function renderJournal() {
  const extinguishers = await dbGetAll("extinguishers");
  const filterValue = document.getElementById('journal-station-filter').value;
  
  let filtered = extinguishers;
  if (filterValue !== 'all') {
    filtered = extinguishers.filter(e => e.stationId === parseInt(filterValue));
  }
  
  filtered.sort((a, b) => {
    if (a.stationId !== b.stationId) return a.stationId - b.stationId;
    return a.location.localeCompare(b.location, 'ru');
  });
  
  const tbody = document.getElementById('journal-tbody');
  
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="11" style="text-align: center; padding: 40px; color: #999;">Нет данных для отображения. Добавьте огнетушители во вкладке "Огнетушители".</td></tr>';
    return;
  }
  
  const formatMonth = (m) => {
    if (!m) return '—';
    const [year, month] = m.split('-');
    return `${month}.${year}`;
  };
  
  const formatDate = (d) => {
    if (!d) return '—';
    const date = new Date(d);
    return date.toLocaleDateString('ru-RU');
  };
  
  let rowNum = 1;
  tbody.innerHTML = filtered.map(ext => {
    const station = STATIONS.find(s => s.id === ext.stationId);
    const type = EXTINGUISHER_TYPES.find(t => t.id === ext.typeId);
    const charge = type ? type.charge : '';
    
    const pressureDisplay = ext.pressure || charge;
    
    return `
      <tr>
        <td>${rowNum++}</td>
        <td>${station?.name || '—'}</td>
        <td>${ext.typeName}</td>
        <td>${ext.serialNumber || '—'}</td>
        <td>${formatMonth(ext.manufactureDate)}</td>
        <td>${formatMonth(ext.lastRechargeDate)}</td>
        <td>${pressureDisplay}</td>
        <td>${ext.location}</td>
        <td>${formatDate(ext.lastInspectionDate)}</td>
        <td>${formatDate(ext.nextInspectionDate)}</td>
        <td>${ext.comment || '—'}</td>
      </tr>
    `;
  }).join('');
  
  const selectedStation = filterValue !== 'all' ? STATIONS.find(s => s.id === parseInt(filterValue)) : null;
  document.getElementById('print-org-name').textContent = ORGANIZATION.fullName;
  document.getElementById('print-station-name').textContent = selectedStation ? selectedStation.name : 'Все объекты';
  document.getElementById('print-responsible').textContent = selectedStation ? selectedStation.responsible : ORGANIZATION.responsibleName;
  document.getElementById('print-start-date').textContent = new Date().toLocaleDateString('ru-RU');
  document.getElementById('print-sign-name').textContent = ORGANIZATION.responsibleName;
}

function printJournal() {
  window.print();
}

async function exportJournalToExcel() {
  const extinguishers = await dbGetAll("extinguishers");
  const filterValue = document.getElementById('journal-station-filter').value;
  
  let filtered = extinguishers;
  if (filterValue !== 'all') {
    filtered = extinguishers.filter(e => e.stationId === parseInt(filterValue));
  }
  
  filtered.sort((a, b) => {
    if (a.stationId !== b.stationId) return a.stationId - b.stationId;
    return a.location.localeCompare(b.location, 'ru');
  });
  
  const formatMonth = (m) => {
    if (!m) return '';
    const [year, month] = m.split('-');
    return `${month}.${year}`;
  };
  
  const formatDate = (d) => {
    if (!d) return '';
    return new Date(d).toLocaleDateString('ru-RU');
  };
  
  let csv = '\uFEFF';
  csv += '№ п/п;Наименование объекта защиты;Марка (модель) огнетушителя;Заводской номер;Дата изготовления (год, месяц);Дата зарядки (год, месяц);Давление по манометру, МПа (масса заряда, кг);Место установки (расположения);Дата последнего осмотра;Дата следующего осмотра;Примечание\n';
  
  let rowNum = 1;
  filtered.forEach(ext => {
    const station = STATIONS.find(s => s.id === ext.stationId);
    const type = EXTINGUISHER_TYPES.find(t => t.id === ext.typeId);
    const charge = type ? type.charge : '';
    const pressureDisplay = ext.pressure || charge;
    
    csv += `${rowNum++};`;
    csv += `${station?.name || ''};`;
    csv += `${ext.typeName};`;
    csv += `${ext.serialNumber || ''};`;
    csv += `${formatMonth(ext.manufactureDate)};`;
    csv += `${formatMonth(ext.lastRechargeDate)};`;
    csv += `${pressureDisplay};`;
    csv += `${ext.location};`;
    csv += `${formatDate(ext.lastInspectionDate)};`;
    csv += `${formatDate(ext.nextInspectionDate)};`;
    csv += `${ext.comment || ''}\n`;
  });
  
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const fileName = filterValue !== 'all' 
    ? `Журнал_огнетушителей_${STATIONS.find(s => s.id === parseInt(filterValue))?.name || 'СЭС'}_${new Date().toISOString().split('T')[0]}.csv`
    : `Журнал_огнетушителей_все_объекты_${new Date().toISOString().split('T')[0]}.csv`;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  
  alert('✓ Журнал экспортирован в формате CSV. Откройте файл в Excel.');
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
  stopScanner();
  findByQR(decodedText);
}

function onScanFailure(error) {}

async function findByQR(qrData) {
  const extinguishers = await dbGetAll("extinguishers");
  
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
// ГЕНЕРАЦИЯ QR-КОДА
// ============================================================
async function showQRCode(extId) {
  const ext = await dbGet("extinguishers", extId);
  if (!ext) return;
  
  const station = STATIONS.find(s => s.id === ext.stationId);
  
  const qrContent = ext.inventoryNumber;
  
  const html = `
    <h2>QR-код огнетушителя</h2>
    <div class="qr-container">
      <div class="qr-info">
        <strong>${ext.typeName}</strong>
        Инв. № ${ext.inventoryNumber}
      </div>
      <div class="qr-code-box" id="qr-code-display"></div>
      <div class="qr-info">
        ${station?.name || '—'}<br>
        ${ext.location}
      </div>
      <div class="qr-buttons no-print">
        <button class="btn btn-primary" onclick="printSingleQR()">
          🖨 Печать
        </button>
        <button class="btn btn-secondary" onclick="downloadQR('${ext.inventoryNumber}')">
          💾 Скачать PNG
        </button>
        <button class="btn btn-secondary" onclick="closeModal('modal-qr')">
          Закрыть
        </button>
      </div>
    </div>
  `;
  
  document.getElementById('modal-qr-content').innerHTML = html;
  document.getElementById('modal-qr').classList.add('active');
  closeModal('modal-extinguisher');
  
  setTimeout(() => {
    const qrContainer = document.getElementById('qr-code-display');
    if (qrContainer) {
      qrContainer.innerHTML = '';
      new QRCode(qrContainer, {
        text: qrContent,
        width: 200,
        height: 200,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.H
      });
    }
  }, 100);
}

function printSingleQR() {
  window.print();
}

async function downloadQR(inventoryNumber) {
  const qrContainer = document.getElementById('qr-code-display');
  const img = qrContainer.querySelector('img');
  const canvas = qrContainer.querySelector('canvas');
  
  let dataUrl;
  if (img && img.src) {
    dataUrl = img.src;
  } else if (canvas) {
    dataUrl = canvas.toDataURL('image/png');
  }
  
  if (dataUrl) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `QR_${inventoryNumber}.png`;
    a.click();
    alert('✓ QR-код сохранён');
  } else {
    alert('Не удалось сохранить QR-код. Попробуйте сделать скриншот.');
  }
}

// ============================================================
// МАССОВАЯ ГЕНЕРАЦИЯ QR-КОДОВ
// ============================================================
async function showBulkQRModal() {
  const extinguishers = await dbGetAll("extinguishers");
  
  if (extinguishers.length === 0) {
    alert('Нет огнетушителей для генерации QR-кодов');
    return;
  }
  
  const html = `
    <h2>Массовая печать QR-кодов</h2>
    <p style="color: #666; margin-bottom: 16px;">
      Будет сгенерировано QR-кодов: ${extinguishers.length} шт.
    </p>
    <div class="qr-buttons no-print" style="margin-bottom: 16px;">
      <button class="btn btn-primary" onclick="printBulkQR()">
        🖨 Печать всех
      </button>
      <button class="btn btn-secondary" onclick="closeModal('modal-bulk-qr')">
        Закрыть
      </button>
    </div>
    <div class="qr-grid" id="bulk-qr-grid">
      <div class="empty">Генерация QR-кодов...</div>
    </div>
  `;
  
  document.getElementById('modal-bulk-qr-content').innerHTML = html;
  document.getElementById('modal-bulk-qr').classList.add('active');
  
  setTimeout(async () => {
    const grid = document.getElementById('bulk-qr-grid');
    grid.innerHTML = '';
    
    for (const ext of extinguishers) {
      const station = STATIONS.find(s => s.id === ext.stationId);
      const card = document.createElement('div');
      card.className = 'qr-card';
      card.innerHTML = `
        <div class="qr-info">
          <strong>${ext.typeName}</strong>
          Инв. № ${ext.inventoryNumber}
        </div>
        <div class="qr-code-box" id="qr-bulk-${ext.id}"></div>
        <div class="qr-info">
          ${ext.location}
        </div>
      `;
      grid.appendChild(card);
      
      setTimeout(() => {
        const qrContainer = document.getElementById(`qr-bulk-${ext.id}`);
        if (qrContainer) {
          new QRCode(qrContainer, {
            text: ext.inventoryNumber,
            width: 150,
            height: 150,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.H
          });
        }
      }, 50);
    }
  }, 200);
}

function printBulkQR() {
  window.print();
}

// ============================================================
// ЭКСПОРТ / ИМПОРТ ДАННЫХ
// ============================================================
async function exportData() {
  const extinguishers = await dbGetAll("extinguishers");
  const inspections = await dbGetAll("inspections");
  
  const data = {
    version: 2,
    exportDate: new Date().toISOString(),
    extinguishers,
    inspections
  };
  
  const jsonBlob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(jsonBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fire-ext-data-${new Date().toISOString().split('T')[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);
  
  alert('✓ Данные экспортированы в JSON');
}

async function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  if (!confirm('Импорт заменит все текущие данные. Продолжить?')) return;
  
  const text = await file.text();
  const data = JSON.parse(text);
  
  const oldExt = await dbGetAll("extinguishers");
  for (const e of oldExt) await dbDelete("extinguishers", e.id);
  
  const oldInsp = await dbGetAll("inspections");
  for (const i of oldInsp) await dbDelete("inspections", i.id);
  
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
  
  const extinguishers = await dbGetAll("extinguishers");
  if (extinguishers.length === 0) {
    setTimeout(() => {
      alert('Добро пожаловать!\n\nПриложение готово к работе.\n\nЧтобы начать:\n1. Перейдите на вкладку "Огнетушители"\n2. Нажмите "+ Добавить огнетушитель"\n3. Заполните данные по вашим огнетушителям\n\nНовые функции:\n- Вкладка "Журнал" — журнал учёта по ГОСТ Р 59641-2021\n- Кнопка "📱 Сгенерировать QR-код" в карточке огнетушителя\n- Кнопка "📱 Печать всех QR-кодов" на вкладке Огнетушители');
    }, 500);
  }
}

initApp();
