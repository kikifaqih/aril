const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'usahakalku.sqlite'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;')

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  operational_pct REAL NOT NULL DEFAULT 15,
  target_margin REAL NOT NULL DEFAULT 30,
  round_to INTEGER NOT NULL DEFAULT 500,
  gofood_fee REAL NOT NULL DEFAULT 20,
  grabfood_fee REAL NOT NULL DEFAULT 20,
  shopeefood_fee REAL NOT NULL DEFAULT 20
);
CREATE TABLE IF NOT EXISTS ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  purchase_price REAL NOT NULL CHECK (purchase_price >= 0),
  purchase_quantity REAL NOT NULL CHECK (purchase_quantity > 0),
  unit TEXT NOT NULL CHECK (unit IN ('g','ml','pcs')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS menus (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  selling_price REAL NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  packaging_cost REAL NOT NULL DEFAULT 0 CHECK (packaging_cost >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS menu_ingredients (
  menu_id INTEGER NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  quantity REAL NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (menu_id, ingredient_id)
);
CREATE TABLE IF NOT EXISTS bundles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  discount_pct REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS bundle_items (
  bundle_id INTEGER NOT NULL REFERENCES bundles(id) ON DELETE CASCADE,
  menu_id INTEGER NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  PRIMARY KEY (bundle_id, menu_id)
);
`);

const settingsCount = db.prepare('SELECT COUNT(*) AS c FROM settings').get().c;
if (!settingsCount) db.prepare(`INSERT INTO settings (id, operational_pct, target_margin, round_to, gofood_fee, grabfood_fee, shopeefood_fee)
  VALUES (1, 15, 30, 500, 20, 22, 25)`).run();

const ingredientCount = db.prepare('SELECT COUNT(*) AS c FROM ingredients').get().c;
if (!ingredientCount) {
  const add = db.prepare('INSERT INTO ingredients (name, purchase_price, purchase_quantity, unit) VALUES (?, ?, ?, ?)');
  const seed = () => {
    const ids = {};
    [
      ['Beras', 15000, 1000, 'g'],
      ['Ayam fillet', 45000, 1000, 'g'],
      ['Telur', 28000, 1000, 'g'],
      ['Tepung bumbu', 12000, 500, 'g'],
      ['Minyak goreng', 18000, 1000, 'ml'],
      ['Sambal', 20000, 500, 'g'],
      ['Sayuran', 12000, 1000, 'g'],
      ['Keju slice', 18000, 10, 'pcs']
    ].forEach(row => { ids[row[0]] = add.run(...row).lastInsertRowid; });
    const addMenu = db.prepare('INSERT INTO menus (name, selling_price, packaging_cost, notes) VALUES (?, ?, ?, ?)');
    const addRecipe = db.prepare('INSERT INTO menu_ingredients (menu_id, ingredient_id, quantity) VALUES (?, ?, ?)');
    const m1 = addMenu.run('Nasi Ayam Sambal', 18000, 1200, 'Contoh menu awal, silakan sesuaikan resep.').lastInsertRowid;
    [[ids['Beras'], 150], [ids['Ayam fillet'], 120], [ids['Sambal'], 30], [ids['Sayuran'], 40], [ids['Minyak goreng'], 15]].forEach(r => addRecipe.run(m1, ...r));
    const m2 = addMenu.run('Ayam Krispi Rice Bowl', 22000, 1500, 'Contoh menu awal.').lastInsertRowid;
    [[ids['Beras'], 160], [ids['Ayam fillet'], 130], [ids['Tepung bumbu'], 35], [ids['Minyak goreng'], 25], [ids['Sambal'], 20]].forEach(r => addRecipe.run(m2, ...r));
    const m3 = addMenu.run('Telur Krispi Sambal', 15000, 1000, 'Contoh menu awal.').lastInsertRowid;
    [[ids['Beras'], 150], [ids['Telur'], 60], [ids['Tepung bumbu'], 25], [ids['Minyak goreng'], 20], [ids['Sambal'], 25]].forEach(r => addRecipe.run(m3, ...r));
  };
  db.exec('BEGIN IMMEDIATE');
  try { seed(); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
}
module.exports = db;
