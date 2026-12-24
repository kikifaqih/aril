const state = { menus: [], ingredients: [], bundles: [], settings: null, expanded: new Set() };
const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];
const rupiah = value => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
const number = value => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(value || 0));
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const unitLabel = u => ({ g: 'gram (g)', ml: 'mililiter (ml)', pcs: 'pcs' }[u] || u);

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(data?.error || 'Terjadi kesalahan. Coba lagi.');
  return data;
}
function toast(message) {
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2800);
}
function showView(name) {
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  $$('.nav-item[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  const labels = { dashboard: 'Dashboard', menus: 'Menu & HPP', ingredients: 'Data Bahan', bundles: 'Bundling', settings: 'Pengaturan' };
  $('#breadcrumbCurrent').textContent = labels[name] || 'Dashboard';
  $('#sidebar').classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'menus') renderMenus();
  if (name === 'ingredients') renderIngredients();
  if (name === 'bundles') renderBundles();
}
function openModal(title, eyebrow, html) {
  $('#modalTitle').textContent = title; $('#modalEyebrow').textContent = eyebrow;
  $('#modalBody').innerHTML = html; $('#modalBackdrop').classList.add('open'); $('#modalBackdrop').setAttribute('aria-hidden', 'false');
  setTimeout(() => $('#modalBody input, #modalBody select')?.focus(), 40);
}
function closeModal() {
  $('#modalBackdrop').classList.remove('open'); $('#modalBackdrop').setAttribute('aria-hidden', 'true'); $('#modalBody').innerHTML = '';
}
function emptyState(title, description, action, buttonText) {
  return `<div class="empty-state"><div style="font-size:25px;color:#70a783">✦</div><b>${esc(title)}</b><p>${esc(description)}</p>${action ? `<button class="btn btn-primary" data-action="${action}">${esc(buttonText || 'Tambah data')}</button>` : ''}</div>`;
}
async function loadAll() {
  try {
    const [menus, ingredients, settings, bundles] = await Promise.all([
      api('/api/menus'), api('/api/ingredients'), api('/api/settings'), api('/api/bundles')
    ]);
    state.menus = menus; state.ingredients = ingredients; state.settings = settings; state.bundles = bundles;
    renderDashboard(); renderMenus(); renderIngredients(); renderBundles(); renderSettings();
  } catch (err) { toast(err.message); }
}
function renderDashboard() {
  const menus = state.menus;
  const avg = key => menus.length ? menus.reduce((sum, m) => sum + Number(m[key] || 0), 0) / menus.length : 0;
  $('#metricMenus').textContent = menus.length;
  $('#metricMargin').textContent = `${number(avg('margin'))}%`;
  $('#metricHpp').textContent = rupiah(avg('real_hpp'));
  $('#metricPrice').textContent = rupiah(avg('selling_price'));
  $('#menuCount').textContent = menus.length;
  const list = [...menus].sort((a, b) => b.profit - a.profit).slice(0, 5);
  $('#dashboardMenuList').innerHTML = list.length ? list.map(m => {
    const positive = m.profit >= 0;
    const width = Math.max(3, Math.min(100, m.margin));
    return `<div class="performance-row"><div class="performance-name">${esc(m.name)}<span class="performance-sub">HPP ${rupiah(m.real_hpp)}</span></div><div class="progress-track"><div class="progress-fill" style="width:${width}%"></div></div><div class="performance-profit ${positive ? 'profit-good' : 'profit-bad'}">${rupiah(m.profit)}<small>${number(m.margin)}% margin</small></div></div>`;
  }).join('') : emptyState('Belum ada menu', 'Tambahkan menu dan resep untuk mulai menghitung HPP.', 'new-menu', 'Tambah menu');
}
function marketplaceMini(menu) {
  return menu.marketplaces.map(p => `<div class="market-price"><span>${esc(p.label)} <small>fee ${number(p.fee)}%</small></span><strong>${p.recommended == null ? '—' : rupiah(p.recommended)}</strong></div>`).join('');
}
function renderMenus() {
  const term = ($('#menuSearch')?.value || '').toLowerCase().trim();
  const list = state.menus.filter(m => m.name.toLowerCase().includes(term));
  $('#menuSummary').textContent = `${list.length} dari ${state.menus.length} menu`;
  $('#menuCards').innerHTML = list.length ? list.map(m => {
    const expanded = state.expanded.has(m.id);
    const positive = m.profit >= 0;
    const recipeText = m.recipe.length ? m.recipe.map(r => `<span class="chip">${esc(r.name)} · ${number(r.quantity)} ${esc(r.unit)}</span>`).join('') : '<span class="chip">Belum ada bahan resep</span>';
    const market = m.marketplaces.map(p => `<div class="market-price"><span>${esc(p.label)} <small>fee ${number(p.fee)}%</small></span><strong>${p.recommended == null ? 'Tidak tersedia' : rupiah(p.recommended)}</strong><em>Estimasi harga untuk margin target</em></div>`).join('');
    return `<article class="menu-card"><div class="menu-card-main"><div class="menu-primary"><div class="menu-title">${esc(m.name)}</div><div class="menu-notes">${esc(m.notes || 'Belum ada catatan')}</div></div><div class="data-cell"><small>HPP real</small><strong>${rupiah(m.real_hpp)}</strong><em>Dasar ${rupiah(m.base_hpp)}</em></div><div class="data-cell"><small>Harga jual</small><strong>${rupiah(m.selling_price)}</strong><em>Offline</em></div><div class="data-cell"><small>Profit / porsi</small><strong class="${positive ? 'profit-good' : 'profit-bad'}">${rupiah(m.profit)}</strong><em>${number(m.margin)}% margin</em></div><div class="data-cell"><small>Harga aman</small><strong>${m.safe_price == null ? '—' : rupiah(m.safe_price)}</strong><em>Target ${number(state.settings.target_margin)}%</em></div><div class="menu-actions"><button class="icon-btn" title="Edit menu" data-action="edit-menu" data-id="${m.id}">✎</button><button class="icon-btn" title="Hapus menu" data-action="delete-menu" data-id="${m.id}">⌫</button></div></div><div class="menu-card-details"><div class="recipe-chips">${recipeText}</div><button class="expand-link" data-action="toggle-menu" data-id="${m.id}">${expanded ? 'Tutup rincian ↑' : 'Lihat rincian HPP ↓'}</button></div>${expanded ? `<div class="detail-panel"><div class="detail-columns"><div><h4>Rincian biaya per porsi</h4><div class="detail-line"><span>Biaya bahan</span><b>${rupiah(m.ingredient_cost)}</b></div><div class="detail-line"><span>Kemasan</span><b>${rupiah(m.packaging_cost)}</b></div><div class="detail-line"><span>HPP dasar</span><b>${rupiah(m.base_hpp)}</b></div><div class="detail-line"><span>Biaya operasional (${number(state.settings.operational_pct)}%)</span><b>${rupiah(m.operational_cost)}</b></div><div class="detail-line total"><span>HPP real</span><b>${rupiah(m.real_hpp)}</b></div><div class="detail-line"><span>Harga impas (pembulatan)</span><b>${rupiah(m.break_even_price)}</b></div><div class="detail-line"><span>Harga aman</span><b>${m.safe_price == null ? '—' : rupiah(m.safe_price)}</b></div><div class="detail-line"><span>Harga optimal (+20 poin margin)</span><b>${m.optimal_price == null ? '—' : rupiah(m.optimal_price)}</b></div></div><div><h4>Simulasi harga marketplace</h4><div class="market-list">${market}</div><p class="detail-disclaimer">Harga di atas adalah estimasi berdasarkan fee dan target margin pada pengaturan. Periksa ketentuan biaya aktual masing-masing platform.</p></div></div></div>` : ''}</article>`;
  }).join('') : emptyState(term ? 'Menu tidak ditemukan' : 'Belum ada menu', term ? 'Coba kata kunci lain.' : 'Tambahkan produk pertama untuk menghitung biaya dan harga jual.', term ? '' : 'new-menu', 'Tambah menu');
}
function renderIngredients() {
  const term = ($('#ingredientSearch')?.value || '').toLowerCase().trim();
  const list = state.ingredients.filter(i => i.name.toLowerCase().includes(term));
  $('#ingredientSummary').textContent = `${state.ingredients.length} bahan terdaftar`;
  $('#ingredientRows').innerHTML = list.length ? list.map(i => `<tr><td><strong>${esc(i.name)}</strong></td><td>${rupiah(i.purchase_price)}</td><td>${number(i.purchase_quantity)} <span class="unit-badge">${esc(i.unit)}</span></td><td><strong>${rupiah(i.unit_cost)}</strong> <span class="muted-text">/ ${esc(i.unit)}</span></td><td><div class="table-actions"><button class="icon-btn" title="Edit bahan" data-action="edit-ingredient" data-id="${i.id}">✎</button><button class="icon-btn" title="Hapus bahan" data-action="delete-ingredient" data-id="${i.id}">⌫</button></div></td></tr>`).join('') : `<tr><td colspan="5">${term ? 'Bahan tidak ditemukan.' : 'Belum ada data bahan.'}</td></tr>`;
}
function renderBundles() {
  const list = state.bundles;
  $('#bundleList').innerHTML = list.length ? list.map(b => `<article class="bundle-card"><div class="bundle-title"><div><h3>${esc(b.name)}</h3><p>Diskon ${number(b.discount_pct)}% · ${b.items.length} jenis menu</p></div><span class="bundle-badge">${b.margin >= 25 ? 'Margin sehat' : b.margin >= 0 ? 'Perlu dicermati' : 'Rugi'}</span></div><div class="bundle-items">${b.items.map(i => `<div class="bundle-item"><span>${esc(i.name)} × ${i.quantity}</span><strong>${rupiah(i.real_hpp * i.quantity)}</strong></div>`).join('')}</div><div class="bundle-totals"><div><small>Harga normal</small><strong>${rupiah(b.total_price)}</strong></div><div><small>Harga bundle</small><strong>${rupiah(b.bundle_price)}</strong></div><div><small>HPP total</small><strong>${rupiah(b.total_hpp)}</strong></div></div><div class="bundle-bottom"><div><span>Profit paket</span><strong class="${b.profit >= 0 ? 'bundle-profit' : 'bundle-danger'}">${rupiah(b.profit)}</strong><small>Margin ${number(b.margin)}%</small></div><button class="icon-btn" data-action="delete-bundle" data-id="${b.id}" title="Hapus bundling">⌫</button></div></article>`).join('') : emptyState('Belum ada bundling', 'Buat paket dari beberapa menu dan simulasikan diskonnya.', 'new-bundle', 'Buat bundling');
}
function renderSettings() {
  if (!state.settings) return;
  $('#operationalPct').value = state.settings.operational_pct;
  $('#targetMargin').value = state.settings.target_margin;
  $('#roundTo').value = state.settings.round_to;
  $('#gofoodFee').value = state.settings.gofood_fee;
  $('#grabfoodFee').value = state.settings.grabfood_fee;
  $('#shopeefoodFee').value = state.settings.shopeefood_fee;
}
function ingredientOptions(selected = '') {
  return `<option value="">Pilih bahan</option>` + state.ingredients.map(i => `<option value="${i.id}" ${String(i.id) === String(selected) ? 'selected' : ''}>${esc(i.name)} (${esc(i.unit)})</option>`).join('');
}
function recipeLine(item = {}) {
  return `<div class="recipe-line"><select class="recipe-ingredient" aria-label="Bahan resep">${ingredientOptions(item.ingredient_id || '')}</select><input class="recipe-quantity" type="number" min="0.001" step="any" placeholder="Qty" value="${item.quantity ?? ''}" aria-label="Jumlah bahan" /><button type="button" class="remove-recipe" aria-label="Hapus bahan">×</button></div>`;
}
function openIngredientForm(item = null) {
  const editing = !!item;
  openModal(editing ? 'Edit bahan baku' : 'Tambah bahan baku', 'MASTER BAHAN', `<form id="ingredientForm"><div class="form-grid"><div class="form-field full"><label for="ingredientName">Nama bahan</label><input id="ingredientName" name="name" required maxlength="120" placeholder="Contoh: Ayam fillet" value="${esc(item?.name || '')}" /></div><div class="form-field"><label for="purchasePrice">Harga beli (Rp)</label><input id="purchasePrice" name="purchase_price" type="number" min="0" step="1" required placeholder="45000" value="${item?.purchase_price ?? ''}" /></div><div class="form-field"><label for="purchaseQuantity">Jumlah dalam kemasan</label><input id="purchaseQuantity" name="purchase_quantity" type="number" min="0.001" step="any" required placeholder="1000" value="${item?.purchase_quantity ?? ''}" /></div><div class="form-field"><label for="ingredientUnit">Satuan</label><select id="ingredientUnit" name="unit"><option value="g" ${item?.unit === 'g' ? 'selected' : ''}>Gram (g)</option><option value="ml" ${item?.unit === 'ml' ? 'selected' : ''}>Mililiter (ml)</option><option value="pcs" ${item?.unit === 'pcs' ? 'selected' : ''}>Pieces (pcs)</option></select><div class="form-help">Satuan ini dipakai saat memasukkan jumlah bahan ke resep.</div></div></div><div class="modal-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Batal</button><button class="btn btn-primary" type="submit">${editing ? 'Simpan perubahan' : 'Simpan bahan'}</button></div></form>`);
  $('#ingredientForm').addEventListener('submit', async e => {
    e.preventDefault(); const form = Object.fromEntries(new FormData(e.currentTarget).entries());
    form.purchase_price = Number(form.purchase_price); form.purchase_quantity = Number(form.purchase_quantity);
    try {
      await api(editing ? `/api/ingredients/${item.id}` : '/api/ingredients', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(form) });
      closeModal(); await loadAll(); toast(editing ? 'Data bahan diperbarui.' : 'Bahan berhasil ditambahkan.');
    } catch (err) { toast(err.message); }
  });
}
function openMenuForm(menu = null) {
  if (!state.ingredients.length) { toast('Tambahkan data bahan terlebih dahulu.'); openIngredientForm(); return; }
  const editing = !!menu;
  const initialRows = menu?.recipe?.length ? menu.recipe.map(r => ({ ingredient_id: r.ingredient_id, quantity: r.quantity })) : [{}, {}];
  openModal(editing ? 'Edit menu & resep' : 'Tambah menu baru', 'PRODUK & HPP', `<form id="menuForm"><div class="form-grid"><div class="form-field full"><label for="menuName">Nama menu</label><input id="menuName" name="name" maxlength="120" required placeholder="Contoh: Rice bowl ayam" value="${esc(menu?.name || '')}" /></div><div class="form-field"><label for="menuPrice">Harga jual offline (Rp)</label><input id="menuPrice" name="selling_price" type="number" min="0" step="1" required placeholder="18000" value="${menu?.selling_price ?? ''}" /></div><div class="form-field"><label for="menuPackaging">Biaya kemasan / porsi (Rp)</label><input id="menuPackaging" name="packaging_cost" type="number" min="0" step="1" required placeholder="1200" value="${menu?.packaging_cost ?? 0}" /></div><div class="form-field full"><label for="menuNotes">Catatan (opsional)</label><textarea id="menuNotes" name="notes" maxlength="500" placeholder="Catatan menu atau resep...">${esc(menu?.notes || '')}</textarea></div></div><div class="recipe-editor"><div class="recipe-editor-head"><strong>Komposisi resep per porsi</strong><span class="muted-text">${initialRows.length} baris</span></div><div id="recipeLines">${initialRows.map(recipeLine).join('')}</div><button class="add-line" type="button" id="addRecipeLine">＋ Tambah bahan resep</button><div class="recipe-summary"><span>Biaya bahan terpilih (estimasi)</span><strong id="recipeCostPreview">Rp0</strong></div><p class="form-help">Jumlah resep harus memakai satuan bahan yang sama. Contoh: ayam dibeli per 1.000 g dan resep memakai 120 g.</p></div><div class="modal-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Batal</button><button class="btn btn-primary" type="submit">${editing ? 'Simpan perubahan' : 'Simpan menu'}</button></div></form>`);
  const lines = $('#recipeLines');
  const updatePreview = () => {
    let total = 0;
    $$('.recipe-line', lines).forEach(row => {
      const id = Number($('.recipe-ingredient', row).value), qty = Number($('.recipe-quantity', row).value || 0);
      const ing = state.ingredients.find(i => i.id === id); if (ing && qty > 0) total += Number(ing.unit_cost) * qty;
    });
    $('#recipeCostPreview').textContent = rupiah(total);
  };
  $('#addRecipeLine').addEventListener('click', () => { lines.insertAdjacentHTML('beforeend', recipeLine()); updatePreview(); });
  lines.addEventListener('input', updatePreview); lines.addEventListener('change', updatePreview);
  lines.addEventListener('click', e => { if (e.target.classList.contains('remove-recipe')) { e.target.closest('.recipe-line').remove(); updatePreview(); } });
  updatePreview();
  $('#menuForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget).entries());
    form.selling_price = Number(form.selling_price); form.packaging_cost = Number(form.packaging_cost);
    const recipeTotals = new Map();
    $$('.recipe-line', lines).forEach(row => { const ingredient_id = Number($('.recipe-ingredient', row).value), quantity = Number($('.recipe-quantity', row).value); if (ingredient_id && quantity > 0) recipeTotals.set(ingredient_id, (recipeTotals.get(ingredient_id) || 0) + quantity); });
    form.ingredients = [...recipeTotals].map(([ingredient_id, quantity]) => ({ ingredient_id, quantity }));
    try {
      await api(editing ? `/api/menus/${menu.id}` : '/api/menus', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(form) });
      closeModal(); await loadAll(); toast(editing ? 'Menu berhasil diperbarui.' : 'Menu berhasil ditambahkan.');
    } catch (err) { toast(err.message); }
  });
}
function openBundleForm() {
  if (!state.menus.length) { toast('Tambahkan menu terlebih dahulu sebelum membuat bundling.'); showView('menus'); return; }
  openModal('Buat bundling baru', 'PAKET & PROMO', `<form id="bundleForm"><div class="form-grid"><div class="form-field full"><label for="bundleName">Nama bundling</label><input id="bundleName" name="name" required maxlength="120" placeholder="Contoh: Paket Hemat Berdua" /></div><div class="form-field"><label for="bundleDiscount">Diskon (%)</label><input id="bundleDiscount" name="discount_pct" type="number" min="0" max="90" step="0.1" value="10" required /></div></div><div class="recipe-editor"><div class="recipe-editor-head"><strong>Menu dalam paket</strong><span class="muted-text">Jumlah per menu</span></div><div id="bundleLines"><div class="bundle-line"><select class="bundle-menu">${state.menus.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><input class="bundle-quantity" type="number" min="1" step="1" value="1" aria-label="Jumlah menu"/><button type="button" class="remove-bundle" aria-label="Hapus menu">×</button></div></div><button class="add-line" type="button" id="addBundleLine">＋ Tambah menu</button></div><div class="modal-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Batal</button><button class="btn btn-primary" type="submit">Simpan bundling</button></div></form>`);
  const lines = $('#bundleLines');
  const options = state.menus.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  $('#addBundleLine').addEventListener('click', () => lines.insertAdjacentHTML('beforeend', `<div class="bundle-line"><select class="bundle-menu">${options}</select><input class="bundle-quantity" type="number" min="1" step="1" value="1" aria-label="Jumlah menu"/><button type="button" class="remove-bundle" aria-label="Hapus menu">×</button></div>`));
  lines.addEventListener('click', e => { if (e.target.classList.contains('remove-bundle')) e.target.closest('.bundle-line').remove(); });
  $('#bundleForm').addEventListener('submit', async e => {
    e.preventDefault(); const form = new FormData(e.currentTarget);
    const bundleTotals = new Map();
    $$('.bundle-line', lines).forEach(row => { const menu_id = Number($('.bundle-menu', row).value), quantity = Number($('.bundle-quantity', row).value); if (menu_id && quantity > 0) bundleTotals.set(menu_id, (bundleTotals.get(menu_id) || 0) + quantity); });
    const items = [...bundleTotals].map(([menu_id, quantity]) => ({ menu_id, quantity }));
    try {
      await api('/api/bundles', { method: 'POST', body: JSON.stringify({ name: $('#bundleName').value, discount_pct: Number($('#bundleDiscount').value), items }) });
      closeModal(); await loadAll(); toast('Bundling berhasil dibuat.');
    } catch (err) { toast(err.message); }
  });
}

async function handleAction(action, id) {
  const itemId = Number(id);
  if (action === 'new-menu') return openMenuForm();
  if (action === 'new-ingredient') return openIngredientForm();
  if (action === 'new-bundle') return openBundleForm();
  if (action === 'close-modal') return closeModal();
  if (action === 'go-menus') return showView('menus');
  if (action === 'go-bundles') return showView('bundles');
  if (action === 'toggle-menu') { state.expanded.has(itemId) ? state.expanded.delete(itemId) : state.expanded.add(itemId); return renderMenus(); }
  if (action === 'edit-menu') return openMenuForm(state.menus.find(m => m.id === itemId));
  if (action === 'edit-ingredient') return openIngredientForm(state.ingredients.find(i => i.id === itemId));
  if (action === 'delete-menu') {
    const m = state.menus.find(x => x.id === itemId); if (!m || !confirm(`Hapus menu "${m.name}"?`)) return;
    try { await api(`/api/menus/${itemId}`, { method: 'DELETE' }); await loadAll(); toast('Menu dihapus.'); } catch (err) { toast(err.message); }
  }
  if (action === 'delete-ingredient') {
    const i = state.ingredients.find(x => x.id === itemId); if (!i || !confirm(`Hapus bahan "${i.name}"? Bahan yang masih dipakai resep tidak dapat dihapus.`)) return;
    try { await api(`/api/ingredients/${itemId}`, { method: 'DELETE' }); await loadAll(); toast('Bahan dihapus.'); } catch (err) { toast(err.message); }
  }
  if (action === 'delete-bundle') {
    const b = state.bundles.find(x => x.id === itemId); if (!b || !confirm(`Hapus bundling "${b.name}"?`)) return;
    try { await api(`/api/bundles/${itemId}`, { method: 'DELETE' }); await loadAll(); toast('Bundling dihapus.'); } catch (err) { toast(err.message); }
  }
}

document.addEventListener('click', e => {
  const nav = e.target.closest('[data-view]');
  if (nav) return showView(nav.dataset.view);
  const actionEl = e.target.closest('[data-action]');
  if (actionEl) handleAction(actionEl.dataset.action, actionEl.dataset.id);
});
$('#modalClose').addEventListener('click', closeModal);
$('#modalBackdrop').addEventListener('click', e => { if (e.target === $('#modalBackdrop')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#menuSearch').addEventListener('input', renderMenus);
$('#ingredientSearch').addEventListener('input', renderIngredients);
$('#settingsForm').addEventListener('submit', async e => {
  e.preventDefault(); const form = Object.fromEntries(new FormData(e.currentTarget).entries());
  for (const key of Object.keys(form)) form[key] = Number(form[key]);
  try { state.settings = await api('/api/settings', { method: 'PUT', body: JSON.stringify(form) }); await loadAll(); $('#settingsStatus').textContent = 'Pengaturan berhasil disimpan.'; toast('Pengaturan diperbarui.'); }
  catch (err) { toast(err.message); }
});

loadAll();
