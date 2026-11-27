const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const upload = require('../middleware/upload');

const router = express.Router();
const adminOnly = [requireAuth, requireAdmin];

const toInt = (v, def = 0) => {
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? def : n;
};

// Lấy mảng id hợp lệ từ body
function getIds(body) {
  if (!body || !Array.isArray(body.ids)) return [];
  return body.ids.map((x) => toInt(x, 0)).filter((x) => x > 0);
}

// ===== 1 + 6. DANH SÁCH: PHÂN TRANG + TÌM KIẾM =====
// GET /api/products?page=1&limit=10&q=laptop&type=Laptop
router.get('/', (req, res) => {
  const page = Math.max(toInt(req.query.page, 1), 1);
  const limit = Math.min(Math.max(toInt(req.query.limit, 10), 1), 100);
  const q = (req.query.q || '').trim();
  const type = (req.query.type || '').trim();

  const where = [];
  const params = [];
  if (q) {
    where.push('(ProductName LIKE ? OR Description LIKE ? OR CAST(ProductID AS TEXT) LIKE ?)');
    const k = `%${q}%`;
    params.push(k, k, k);
  }
  if (type) {
    where.push('ProductType = ?');
    params.push(type);
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const total = db.prepare(`SELECT COUNT(*) AS c FROM products ${w}`).get(...params).c;
  const data = db
    .prepare(`SELECT * FROM products ${w} ORDER BY ProductID DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);

  res.json({ data, page, limit, total, totalPages: Math.ceil(total / limit) });
});

// ===== 8. SAO CHÉP NHIỀU =====
// POST /api/products/copy-many   body: {"ids":[1,2,3]}
router.post('/copy-many', ...adminOnly, (req, res) => {
  const ids = getIds(req.body);
  if (!ids.length) return res.status(400).json({ error: 'Chua chon ban ghi nao' });

  const select = db.prepare('SELECT * FROM products WHERE ProductID = ?');
  const insert = db.prepare(
    `INSERT INTO products (ProductName, PathImage, ProductType, Quantity, Unit, Price, Description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const created = [];
  db.transaction(() => {
    for (const id of ids) {
      const p = select.get(id);
      if (!p) continue;
      const r = insert.run(
        p.ProductName + ' (Copy)', p.PathImage, p.ProductType,
        p.Quantity, p.Unit, p.Price, p.Description
      );
      created.push(r.lastInsertRowid);
    }
  })();

  res.status(201).json({ copied: created.length, ids: created });
});

// ===== 5b. XÓA NHIỀU =====
// POST /api/products/delete-many   body: {"ids":[1,2,3]}
router.post('/delete-many', ...adminOnly, (req, res) => {
  const ids = getIds(req.body);
  if (!ids.length) return res.status(400).json({ error: 'Chua chon ban ghi nao' });

  try {
    const del = db.prepare('DELETE FROM products WHERE ProductID = ?');
    let deleted = 0;
    db.transaction(() => {
      for (const id of ids) deleted += del.run(id).changes;
    })();
    res.json({ deleted });
  } catch (err) {
    if (String(err.code).startsWith('SQLITE_CONSTRAINT')) {
      return res.status(409).json({ error: 'Co san pham dang duoc su dung, khong the xoa' });
    }
    throw err;
  }
});

// ===== 4. XEM CHI TIẾT =====
// GET /api/products/5
router.get('/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE ProductID = ?').get(toInt(req.params.id));
  if (!p) return res.status(404).json({ error: 'Khong tim thay san pham' });
  res.json({ product: p });
});

// ===== 2. THÊM MỚI =====
// POST /api/products   (multipart/form-data hoặc JSON; ảnh gửi ở trường "image")
router.post('/', ...adminOnly, upload.single('image'), validateBody(['ProductName']), (req, res) => {
  const b = req.body;
  const quantity = toInt(b.Quantity, 0);
  const price = toInt(b.Price, 0);
  if (quantity < 0 || price < 0) {
    return res.status(400).json({ error: 'So luong va gia khong duoc am' });
  }

  const pathImage = req.file ? '/uploads/' + req.file.filename : b.PathImage || null;

  const r = db
    .prepare(
      `INSERT INTO products (ProductName, PathImage, ProductType, Quantity, Unit, Price, Description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(b.ProductName.trim(), pathImage, b.ProductType || null, quantity, b.Unit || null, price, b.Description || null);

  const product = db.prepare('SELECT * FROM products WHERE ProductID = ?').get(r.lastInsertRowid);
  res.status(201).json({ product });
});

// ===== 7. SAO CHÉP 1 BẢN GHI =====
// POST /api/products/5/copy
router.post('/:id/copy', ...adminOnly, (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE ProductID = ?').get(toInt(req.params.id));
  if (!p) return res.status(404).json({ error: 'Khong tim thay san pham' });

  const r = db
    .prepare(
      `INSERT INTO products (ProductName, PathImage, ProductType, Quantity, Unit, Price, Description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(p.ProductName + ' (Copy)', p.PathImage, p.ProductType, p.Quantity, p.Unit, p.Price, p.Description);

  const product = db.prepare('SELECT * FROM products WHERE ProductID = ?').get(r.lastInsertRowid);
  res.status(201).json({ product });
});

// ===== 3. CẬP NHẬT =====
// PUT /api/products/5
router.put('/:id', ...adminOnly, upload.single('image'), (req, res) => {
  const id = toInt(req.params.id);
  const old = db.prepare('SELECT * FROM products WHERE ProductID = ?').get(id);
  if (!old) return res.status(404).json({ error: 'Khong tim thay san pham' });

  const b = req.body;
  const name = b.ProductName !== undefined ? String(b.ProductName).trim() : old.ProductName;
  if (!name) return res.status(400).json({ error: 'ProductName khong duoc de trong' });

  const quantity = b.Quantity !== undefined ? toInt(b.Quantity, old.Quantity) : old.Quantity;
  const price = b.Price !== undefined ? toInt(b.Price, old.Price) : old.Price;
  if (quantity < 0 || price < 0) {
    return res.status(400).json({ error: 'So luong va gia khong duoc am' });
  }

  const pathImage = req.file ? '/uploads/' + req.file.filename : b.PathImage !== undefined ? b.PathImage : old.PathImage;

  db.prepare(
    `UPDATE products SET ProductName = ?, PathImage = ?, ProductType = ?, Quantity = ?, Unit = ?,
       Price = ?, Description = ?, UpdateDate = datetime('now', 'localtime')
     WHERE ProductID = ?`
  ).run(
    name,
    pathImage,
    b.ProductType !== undefined ? b.ProductType : old.ProductType,
    quantity,
    b.Unit !== undefined ? b.Unit : old.Unit,
    price,
    b.Description !== undefined ? b.Description : old.Description,
    id
  );

  const product = db.prepare('SELECT * FROM products WHERE ProductID = ?').get(id);
  res.json({ product });
});

// ===== 5a. XÓA 1 BẢN GHI =====
// DELETE /api/products/5
router.delete('/:id', ...adminOnly, (req, res) => {
  try {
    const r = db.prepare('DELETE FROM products WHERE ProductID = ?').run(toInt(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Khong tim thay san pham' });
    res.json({ message: 'Da xoa' });
  } catch (err) {
    if (String(err.code).startsWith('SQLITE_CONSTRAINT')) {
      return res.status(409).json({ error: 'San pham dang duoc su dung, khong the xoa' });
    }
    throw err;
  }
});

module.exports = router;