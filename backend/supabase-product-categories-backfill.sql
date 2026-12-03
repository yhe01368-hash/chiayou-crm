-- ============================================================
-- 商品分類資料回填（2026-12-03）
-- 1. 建立主項目「電腦週邊」與其子項目
-- 2. 把既有商品依關鍵字自動歸類到對應的子項目
--
-- 執行順序：先跑「步驟 A」（建表 + 建分類），
--           再跑「步驟 B」（回填），或直接整段一起跑。
-- 兩段都可以重複執行（都有 IF NOT EXISTS / ON CONFLICT 保護）。
-- ============================================================

-- ============================================================
-- 步驟 A：建立分類
-- ============================================================

-- 建立「電腦週邊」主項目
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '電腦週邊', NULL, 10
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '電腦週邊' AND parent_id IS NULL
);

-- 建立子項目（parent 指向「電腦週邊」）
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '列印相關', p.id, 10 FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '列印相關' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '不斷電系統', p.id, 20 FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '不斷電系統' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '螢幕相關', p.id, 30 FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '螢幕相關' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '耗材', p.id, 40 FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '耗材' AND c.parent_id = p.id);

-- 建立「電腦零件」主項目（既有硬碟/記憶體/CPU… 這些零件類）
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '電腦零件', NULL, 20
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '電腦零件' AND parent_id IS NULL
);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '儲存裝置', p.id, 10 FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '儲存裝置' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '記憶體', p.id, 20 FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '記憶體' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '顯示卡', p.id, 30 FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '顯示卡' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '主機板', p.id, 40 FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '主機板' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '電源供應器', p.id, 50 FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '電源供應器' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '機殼', p.id, 60 FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '機殼' AND c.parent_id = p.id);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT 'CPU', p.id, 70 FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = 'CPU' AND c.parent_id = p.id);

-- 「電腦主機 / 軟體 / 網路」三個既有一級分類，先建主項目
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '電腦主機', NULL, 30
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '電腦主機' AND parent_id IS NULL
);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '軟體', NULL, 40
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '軟體' AND parent_id IS NULL
);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '網路相關', NULL, 50
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '網路相關' AND parent_id IS NULL
);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '其他', NULL, 99
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '其他' AND parent_id IS NULL
);


-- ============================================================
-- 步驟 B：回填既有商品的 category_id
--
-- 規則依「商品名稱關鍵字」比對，命中就把 category_id 指到對應子項目。
-- 沒命中就維持 NULL（未分類），之後可以從後台慢慢整理。
-- ============================================================

-- 列印相關（含印表機、墨水、碳粉、影印紙）
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '列印相關' AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%印表機%'
    OR i.product_name ILIKE '%墨水%'
    OR i.product_name ILIKE '%墨匣%'
    OR i.product_name ILIKE '%碳粉%'
    OR i.product_name ILIKE '%硒鼓%'
    OR i.product_name ILIKE '%影印紙%'
    OR i.product_name ILIKE '%打印%'
    OR i.product_name ILIKE '%傳真%'
  );

-- 螢幕相關
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '螢幕相關' AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%螢幕%'
    OR i.product_name ILIKE '%顯示器%'
    OR i.product_name ILIKE '%monitor%'
    OR i.product_name ILIKE '%液晶%'
  )
  -- 「GPC BTO-D5電腦主機含螢幕」歸到螢幕相���是因為它主打螢幕；
  -- 若想改成主機，把這行的 ILIKE '%含螢幕%' 條件拿掉即可
  ;

-- 耗材（墨水匣、碳粉匣、影印紙… 先歸到耗材，但列印相關優先，上面已先處理）
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '耗材' AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%墨水匣%'
    OR i.product_name ILIKE '%碳粉匣%'
    OR i.product_name ILIKE '%硒鼓%'
  );

-- 儲存裝置（硬碟 / SSD / 隨身碟）
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '儲存裝置' AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%硬碟%'
    OR i.product_name ILIKE '%ssd%'
    OR i.product_name ILIKE '%hdd%'
    OR i.product_name ILIKE '%隨身碟%'
    OR i.product_name ILIKE '%m.2%'
    OR i.product_name ILIKE '%sata%'
  );

-- 記憶體
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '記憶體' AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%記憶體%'
    OR i.product_name ILIKE '%ram%'
    OR i.product_name ILIKE '%ddr%'
  );

-- 顯示卡
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '顯示卡' AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%顯示卡%'
    OR i.product_name ILIKE '%geforce%'
    OR i.product_name ILIKE '%gtx%'
    OR i.product_name ILIKE '%rtx%'
    OR i.product_name ILIKE '%gpu%'
  );

-- 主機板
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '主機板' AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND i.product_name ILIKE '%主機板%';

-- 電源供應器
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '電源供應器' AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%電源供應器%'
    OR i.product_name ILIKE '%psu%'
  );

-- 機殼
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '機殼' AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND i.product_name ILIKE '%機殼%';

-- 電腦主機（含獨顯主機、BTO 系列、筆電）
UPDATE inventory i SET category_id = c.id
FROM product_categories c
WHERE c.name = '電腦主機' AND c.parent_id IS NULL
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%電腦主機%'
    OR i.product_name ILIKE '%主機%'
    OR i.product_name ILIKE '%bto%'
    OR i.product_name ILIKE '%筆記型電腦%'
  );

-- 軟體
UPDATE inventory i SET category_id = c.id
FROM product_categories c
WHERE c.name = '軟體' AND c.parent_id IS NULL
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%office%'
    OR i.product_name ILIKE '%windows%'
    OR i.product_name ILIKE '%軟體%'
    OR i.product_name ILIKE '%防毒%'
    OR i.product_name ILIKE '%卡巴斯基%'
    OR i.product_name ILIKE '%進銷存%'
  );

-- 網路相關（路由器、交換器、網線、無線…）
UPDATE inventory i SET category_id = c.id
FROM product_categories c
WHERE c.name = '網路相關' AND c.parent_id IS NULL
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%路由%'
    OR i.product_name ILIKE '%router%'
    OR i.product_name ILIKE '%wifi%'
    OR i.product_name ILIKE '%無線%'
    OR i.product_name ILIKE '%交換器%'
    OR i.product_name ILIKE '%switch%'
    OR i.product_name ILIKE '%網路%'
  );

-- CPU / 散熱
UPDATE inventory i SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = 'CPU' AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (
    i.product_name ILIKE '%cpu%'
    OR i.product_name ILIKE '%處理器%'
    OR i.product_name ILIKE '%散熱%'
  );
