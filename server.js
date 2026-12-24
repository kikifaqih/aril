const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const db = require('./src-db');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const num = (v, fallback = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };
const cleanText = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const roundUp = (value, step) => step > 0 ? Math.ceil(value / step) * step : Math.ceil(value);
const rupiah = n => Math.round(num(n));
const transaction = fn => {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
};

function getSettings() { return db.prepare('SELECT * FROM settings WHERE id = 1').get(); }
function getIngredientRows() {
  return db.prepare(`SELECT i.*, (i.purchase_price / i.purchase_quantity) AS unit_cost
    FROM ingredients i ORDER BY i.name COLLATE NOCASE`).all();
}
function calcMenu(menu, settings = getSettings()) {
  const recipe = db.prepare(`SELECT mi.ingredient_id, mi.quantity, i.name, i.unit,
      i.purchase_price, i.purchase_quantity,
      (i.purchase_price / i.purchase_quantity) AS unit_cost,
      (mi.quantity * i.purchase_price / i.purchase_quantity) AS line_cost
    FROM menu_ingredients mi JOIN ingredients i ON i.id = mi.ingredient_id
    WHERE mi.menu_id = ? ORDER BY i.name`).all(menu.id);
  const ingredientCost = recipe.reduce((sum, row) => sum + row.line_cost, 0);
  const baseHpp = ingredientCost + num(menu.packaging_cost);
  const realHpp = baseHpp * (1 + num(settings.operational_pct) / 100);
  const sellingPrice = num(menu.selling_price);
  const profit = sellingPrice - realHpp;
  const margin = sellingPrice > 0 ? profit / sellingPrice * 100 : 0;
  const marketplaces = [
    { key: 'gofood', label: 'GoFood', fee: num(settings.gofood_fee) },
    { key: 'grabfood', label: 'GrabFood', fee: num(settings.grabfood_fee) },
    { key: 'shopeefood', label: 'ShopeeFood', fee: num(settings.shopeefood_fee) }
  ].map(p => {
    const denominator = 1 - p.fee / 100 - num(settings.target_margin) / 100;
    const recommended = denominator > 0 ? roundUp(realHpp / denominator, num(settings.round_to)) : null;
    const netProfit = recommended == null ? null : recommended * (1 - p.fee / 100) - realHpp;
    return { ...p, recommended, netProfit, netMargin: recommended ? netProfit / recommended * 100 : null };
  });
  const safeDenominator = 1 - num(settings.target_margin) / 100;
  const breakEvenPrice = roundUp(realHpp, num(settings.round_to));
  const safePrice = safeDenominator > 0 ? roundUp(realHpp / safeDenominator, num(settings.round_to)) : null;
  const optimalDenominator = 1 - Math.min(80, num(settings.target_margin) + 20) / 100;
  const optimalPrice = optimalDenominator > 0 ? roundUp(realHpp / optimalDenominator, num(settings.round_to)) : null;
  return { ...menu, recipe, ingredient_cost: rupiah(ingredientCost), base_hpp: rupiah(baseHpp),
    operational_cost: rupiah(realHpp - baseHpp), real_hpp: rupiah(realHpp), profit: rupiah(profit),
    margin: Number(margin.toFixed(1)), break_even_price: breakEvenPrice, safe_price: safePrice,
    optimal_price: optimalPrice, marketplaces };
}
function allMenus() {
  const settings = getSettings();
  return db.prepare('SELECT * FROM menus ORDER BY name COLLATE NOCASE').all().map(m => calcMenu(m, settings));
}
function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}
function csv(res, menus) {
  const fields = ['Nama Menu', 'HPP Bahan', 'Kemasan', 'Biaya Operasional', 'HPP Real', 'Harga Offline', 'Profit', 'Margin (%)', 'Harga GoFood', 'Harga GrabFood', 'Harga ShopeeFood'];
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = menus.map(m => [m.name, m.ingredient_cost, m.packaging_cost, m.operational_cost, m.real_hpp, m.selling_price, m.profit, m.margin, ...m.marketplaces.map(p => p.recommended ?? '')]);
  const output = '\uFEFF' + [fields, ...rows].map(row => row.map(esc).join(',')).join('\r\n');
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="usahakalku-laporan.csv"' });
  res.end(output);
}
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1_000_000) throw new Error('Ukuran data terlalu besar.');
  }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new Error('Format data tidak valid.'); }
}
function serveStatic(pathname, res) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return json(res, 400, { error: 'Alamat file tidak valid.' }); }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== path.join(PUBLIC_DIR, 'index.html')) return json(res, 403, { error: 'Akses ditolak.' });
  fs.readFile(filePath, (err, buffer) => {
    if (err) return json(res, 404, { error: 'Halaman tidak ditemukan.' });
    const ext = path.extname(filePath).toLowerCase();
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' });
    res.end(buffer);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';
  let body;
  try {
    if (pathname.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') body = await readBody(req);
      if (method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true, app: 'UsahaKalku' });
      if (method === 'GET' && pathname === '/api/settings') return json(res, 200, getSettings());
      if (method === 'PUT' && pathname === '/api/settings') {
        const s = body || {};
        const values = {
          operational_pct: Math.max(0, Math.min(500, num(s.operational_pct))),
          target_margin: Math.max(0, Math.min(90, num(s.target_margin, 30))),
          round_to: Math.max(1, Math.min(100000, num(s.round_to, 500))),
          gofood_fee: Math.max(0, Math.min(95, num(s.gofood_fee, 20))),
          grabfood_fee: Math.max(0, Math.min(95, num(s.grabfood_fee, 20))),
          shopeefood_fee: Math.max(0, Math.min(95, num(s.shopeefood_fee, 20)))
        };
        db.prepare(`UPDATE settings SET operational_pct=@operational_pct, target_margin=@target_margin,
          round_to=@round_to, gofood_fee=@gofood_fee, grabfood_fee=@grabfood_fee,
          shopeefood_fee=@shopeefood_fee WHERE id=1`).run(values);
        return json(res, 200, getSettings());
      }
      if (method === 'GET' && pathname === '/api/ingredients') return json(res, 200, getIngredientRows());
      if (method === 'POST' && pathname === '/api/ingredients') {
        const b = body || {}, name = cleanText(b.name), price = num(b.purchase_price, -1), quantity = num(b.purchase_quantity, -1);
        const unit = ['g', 'ml', 'pcs'].includes(b.unit) ? b.unit : 'g';
        if (!name || price < 0 || quantity <= 0) return json(res, 400, { error: 'Nama, harga beli, dan jumlah pembelian harus diisi dengan benar.' });
        try {
          const info = db.prepare('INSERT INTO ingredients (name, purchase_price, purchase_quantity, unit) VALUES (?, ?, ?, ?)').run(name, price, quantity, unit);
          return json(res, 201, db.prepare('SELECT *, purchase_price / purchase_quantity AS unit_cost FROM ingredients WHERE id=?').get(info.lastInsertRowid));
        } catch { return json(res, 409, { error: 'Nama bahan sudah digunakan.' }); }
      }
      let ingredientMatch = pathname.match(/^\/api\/ingredients\/(\d+)$/);
      if (ingredientMatch && method === 'PUT') {
        const b = body || {}, name = cleanText(b.name), price = num(b.purchase_price, -1), quantity = num(b.purchase_quantity, -1);
        const unit = ['g', 'ml', 'pcs'].includes(b.unit) ? b.unit : 'g';
        if (!name || price < 0 || quantity <= 0) return json(res, 400, { error: 'Periksa kembali data bahan.' });
        try {
          const info = db.prepare('UPDATE ingredients SET name=?, purchase_price=?, purchase_quantity=?, unit=? WHERE id=?').run(name, price, quantity, unit, Number(ingredientMatch[1]));
          if (!info.changes) return json(res, 404, { error: 'Bahan tidak ditemukan.' });
          return json(res, 200, db.prepare('SELECT *, purchase_price / purchase_quantity AS unit_cost FROM ingredients WHERE id=?').get(Number(ingredientMatch[1])));
        } catch { return json(res, 409, { error: 'Nama bahan sudah digunakan.' }); }
      }
      if (ingredientMatch && method === 'DELETE') {
        try {
          const info = db.prepare('DELETE FROM ingredients WHERE id=?').run(Number(ingredientMatch[1]));
          if (!info.changes) return json(res, 404, { error: 'Bahan tidak ditemukan.' });
          return json(res, 200, { ok: true });
        } catch { return json(res, 409, { error: 'Bahan masih dipakai dalam resep. Hapus dari resep terlebih dahulu.' }); }
      }
      if (method === 'GET' && pathname === '/api/menus') return json(res, 200, allMenus());
      if (method === 'POST' && pathname === '/api/menus') {
        const b = body || {}, name = cleanText(b.name), selling = num(b.selling_price, -1), packaging = num(b.packaging_cost, -1);
        if (!name || selling < 0 || packaging < 0) return json(res, 400, { error: 'Nama menu, harga jual, dan biaya kemasan wajib valid.' });
        const items = Array.isArray(b.ingredients) ? b.ingredients : [];
        const id = transaction(() => {
          const info = db.prepare('INSERT INTO menus (name, selling_price, packaging_cost, notes) VALUES (?, ?, ?, ?)').run(name, selling, packaging, cleanText(b.notes, 500));
          const insert = db.prepare('INSERT INTO menu_ingredients (menu_id, ingredient_id, quantity) VALUES (?, ?, ?)');
          for (const item of items) {
            const iid = num(item.ingredient_id), qty = num(item.quantity);
            if (iid > 0 && qty > 0 && db.prepare('SELECT id FROM ingredients WHERE id=?').get(iid)) insert.run(info.lastInsertRowid, iid, qty);
          }
          return info.lastInsertRowid;
        });
        return json(res, 201, calcMenu(db.prepare('SELECT * FROM menus WHERE id=?').get(id)));
      }
      let menuMatch = pathname.match(/^\/api\/menus\/(\d+)$/);
      if (menuMatch && method === 'PUT') {
        const b = body || {}, id = Number(menuMatch[1]), name = cleanText(b.name), selling = num(b.selling_price, -1), packaging = num(b.packaging_cost, -1);
        if (!name || selling < 0 || packaging < 0) return json(res, 400, { error: 'Periksa kembali nama menu, harga jual, dan kemasan.' });
        const items = Array.isArray(b.ingredients) ? b.ingredients : [];
        transaction(() => {
          const info = db.prepare('UPDATE menus SET name=?, selling_price=?, packaging_cost=?, notes=? WHERE id=?').run(name, selling, packaging, cleanText(b.notes, 500), id);
          if (!info.changes) throw new Error('Menu tidak ditemukan.');
          db.prepare('DELETE FROM menu_ingredients WHERE menu_id=?').run(id);
          const insert = db.prepare('INSERT INTO menu_ingredients (menu_id, ingredient_id, quantity) VALUES (?, ?, ?)');
          for (const item of items) {
            const iid = num(item.ingredient_id), qty = num(item.quantity);
            if (iid > 0 && qty > 0 && db.prepare('SELECT id FROM ingredients WHERE id=?').get(iid)) insert.run(id, iid, qty);
          }
        });
        return json(res, 200, calcMenu(db.prepare('SELECT * FROM menus WHERE id=?').get(id)));
      }
      if (menuMatch && method === 'DELETE') {
        const info = db.prepare('DELETE FROM menus WHERE id=?').run(Number(menuMatch[1]));
        if (!info.changes) return json(res, 404, { error: 'Menu tidak ditemukan.' });
        return json(res, 200, { ok: true });
      }
      if (method === 'GET' && pathname === '/api/bundles') {
        const rows = db.prepare('SELECT * FROM bundles ORDER BY created_at DESC').all();
        const menus = allMenus(), menuMap = new Map(menus.map(m => [m.id, m]));
        const result = rows.map(bundle => {
          const items = db.prepare(`SELECT bi.menu_id, bi.quantity, m.name, m.selling_price FROM bundle_items bi JOIN menus m ON m.id=bi.menu_id WHERE bi.bundle_id=?`).all(bundle.id);
          const totalPrice = items.reduce((sum, it) => sum + num(menuMap.get(it.menu_id)?.selling_price) * it.quantity, 0);
          const totalHpp = items.reduce((sum, it) => sum + num(menuMap.get(it.menu_id)?.real_hpp) * it.quantity, 0);
          const bundlePrice = totalPrice * (1 - num(bundle.discount_pct) / 100), profit = bundlePrice - totalHpp;
          return { ...bundle, items: items.map(it => ({ ...it, real_hpp: menuMap.get(it.menu_id)?.real_hpp || 0 })), total_price: rupiah(totalPrice), bundle_price: rupiah(bundlePrice), total_hpp: rupiah(totalHpp), profit: rupiah(profit), margin: bundlePrice ? Number((profit / bundlePrice * 100).toFixed(1)) : 0 };
        });
        return json(res, 200, result);
      }
      if (method === 'POST' && pathname === '/api/bundles') {
        const b = body || {}, name = cleanText(b.name);
        const items = Array.isArray(b.items) ? b.items.filter(i => num(i.menu_id) > 0 && num(i.quantity) > 0) : [];
        const discount = Math.max(0, Math.min(90, num(b.discount_pct)));
        if (!name || !items.length) return json(res, 400, { error: 'Nama bundling dan minimal satu menu harus diisi.' });
        transaction(() => {
          const info = db.prepare('INSERT INTO bundles (name, discount_pct) VALUES (?, ?)').run(name, discount);
          const insert = db.prepare('INSERT INTO bundle_items (bundle_id, menu_id, quantity) VALUES (?, ?, ?)');
          for (const it of items) {
            if (!db.prepare('SELECT id FROM menus WHERE id=?').get(num(it.menu_id))) throw new Error('Menu tidak ditemukan.');
            insert.run(info.lastInsertRowid, num(it.menu_id), num(it.quantity));
          }
        });
        return json(res, 201, { ok: true });
      }
      let bundleMatch = pathname.match(/^\/api\/bundles\/(\d+)$/);
      if (bundleMatch && method === 'DELETE') {
        const info = db.prepare('DELETE FROM bundles WHERE id=?').run(Number(bundleMatch[1]));
        if (!info.changes) return json(res, 404, { error: 'Bundling tidak ditemukan.' });
        return json(res, 200, { ok: true });
      }
      if (method === 'GET' && pathname === '/api/dashboard') {
        const menus = allMenus(), ingredients = getIngredientRows(), total = menus.length;
        const avg = key => total ? menus.reduce((s, m) => s + num(m[key]), 0) / total : 0;
        return json(res, 200, { total_menus: total, total_ingredients: ingredients.length, avg_margin: Number(avg('margin').toFixed(1)), avg_hpp: rupiah(avg('real_hpp')), avg_price: rupiah(avg('selling_price')), avg_profit: rupiah(avg('profit')), profitable_menus: menus.filter(m => m.profit >= 0).length, menus: menus.slice(0, 6) });
      }
      if (method === 'GET' && pathname === '/api/export.csv') return csv(res, allMenus());
      return json(res, 404, { error: 'Endpoint tidak ditemukan.' });
    }
    if (method === 'GET' || method === 'HEAD') return serveStatic(pathname, res);
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  } catch (error) {
    console.error(error);
    const status = /Menu tidak ditemukan/.test(error.message) ? 404 : /Ukuran data|Format data/.test(error.message) ? 400 : 500;
    return json(res, status, { error: status === 500 ? 'Terjadi kesalahan pada server. Periksa log aplikasi.' : error.message });
  }
}

const server = http.createServer((req, res) => { handle(req, res); });
server.listen(PORT, '0.0.0.0', () => console.log(`UsahaKalku berjalan di http://localhost:${PORT}`));
