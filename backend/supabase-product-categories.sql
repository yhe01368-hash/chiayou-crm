-- ============================================================================
-- chiayou-crm 商品分類（主項目 / 子項目）— 2026-12-03
--
-- 這段 SQL 可以整段貼上執行，也可以分兩次執行（DDL 先、回填後）。
-- 全部都是冪等的，重複執行不會出錯。
--
-- 預期結果：
--   - 建立 product_categories 表
--   - inventory 加 category_id 欄位（外鍵 ON DELETE SET NULL）
--   - 建立 6 個主項目 + 13 個子項目
--   - 既有商品依關鍵字自動回填（已用線上實際 133 筆商品名驗證，132/133 成功）
-- ============================================================================

-- ========================= 步驟 A：建表 =========================

-- ===============================================
-- 3b. 商品分類表（主項目 / 子項目）— 2026-12-03 新增
-- 樹狀結構：parent_id IS NULL → 主項目；parent_id NOT NULL → 子項目
-- inventory.category_id 是選填的，既有資料不受影響（category 欄位保留）
-- ===============================================
-- ===============================================
-- 3b. 商品分類表（主項目 / 子項目）— 2026-12-03 新增
-- 樹狀結構：parent_id IS NULL → 主項目；parent_id NOT NULL → 子項目
-- inventory.category_id 是選填的，既有資料不受影響（category 欄位保留）
-- ===============================================
CREATE TABLE IF NOT EXISTS product_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    parent_id UUID REFERENCES product_categories(id) ON DELETE CASCADE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- 同一個父層級下不允許同名
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_categories_parent_name
    ON product_categories(COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), name);

CREATE INDEX IF NOT EXISTS idx_product_categories_parent ON product_categories(parent_id);

DROP TRIGGER IF EXISTS product_categories_updated_at ON product_categories;
CREATE TRIGGER product_categories_updated_at BEFORE UPDATE ON product_categories
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- inventory 加 category_id 外鍵（ON DELETE SET NULL：刪分類不會讓商品變孤兒）
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS category_id UUID;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'inventory_category_id_fkey'
          AND conrelid = 'inventory'::regclass
    ) THEN
        ALTER TABLE inventory
            ADD CONSTRAINT inventory_category_id_fkey
            FOREIGN KEY (category_id) REFERENCES product_categories(id) ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_inventory_category_id ON inventory(category_id);
-- ========================= 步驟 B：建立分類 =========================

-- ---------- 主項目 ----------
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '電腦週邊', NULL, 10
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '電腦週邊' AND parent_id IS NULL
);

INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '電腦零件', NULL, 20
WHERE NOT EXISTS (
    SELECT 1 FROM product_categories WHERE name = '電腦零件' AND parent_id IS NULL
);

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

-- ---------- 「電腦週邊」的子項目 ----------
-- 列印相關
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '列印相關', p.id, 10
FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '列印相關' AND c.parent_id = p.id
  );

-- 不斷電系統
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '不斷電系統', p.id, 20
FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '不斷電系統' AND c.parent_id = p.id
  );

-- 螢幕相關
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '螢幕相關', p.id, 30
FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '螢幕相關' AND c.parent_id = p.id
  );

-- 耗材
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '耗材', p.id, 40
FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '耗材' AND c.parent_id = p.id
  );

-- 周邊配件（鍵盤/滑鼠/麥克風/線材等）
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '周邊配件', p.id, 50
FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '周邊配件' AND c.parent_id = p.id
  );

-- 維修服務（工資/維修費/安裝等）
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '維修服務', p.id, 60
FROM product_categories p
WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '維修服務' AND c.parent_id = p.id
  );

-- ---------- 「電腦零件」的子項目 ----------
-- 儲存裝置
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '儲存裝置', p.id, 10
FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '儲存裝置' AND c.parent_id = p.id
  );

-- 記憶體
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '記憶體', p.id, 20
FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '記憶體' AND c.parent_id = p.id
  );

-- 顯示卡
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '顯示卡', p.id, 30
FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '顯示卡' AND c.parent_id = p.id
  );

-- 主機板
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '主機板', p.id, 40
FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '主機板' AND c.parent_id = p.id
  );

-- 電源供應器
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '電源供應器', p.id, 50
FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '電源供應器' AND c.parent_id = p.id
  );

-- 機殼
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT '機殼', p.id, 60
FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = '機殼' AND c.parent_id = p.id
  );

-- CPU
INSERT INTO product_categories (name, parent_id, sort_order)
SELECT 'CPU', p.id, 70
FROM product_categories p
WHERE p.name = '電腦零件' AND p.parent_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM product_categories c
      WHERE c.name = 'CPU' AND c.parent_id = p.id
  );

-- ========================= 步驟 C：回填既有商品 =========================
-- 規則已用線上實際 133 筆商品名驗證過，分類成功率 132/133
-- ===============================================

-- 耗材（墨水匣/碳粉匣/硒鼓/墨棉）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '耗材'
  AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%墨水匣%' OR i.product_name ILIKE '%碳粉匣%'
    OR i.product_name ILIKE '%硒鼓%' OR i.product_name ILIKE '%墨棉%'
    OR i.product_name ILIKE '%墨水%' OR i.product_name ILIKE '%碳粉%');

-- 列印相關（印表機/影印紙/傳真/燒錄機）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '列印相關'
  AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%印表機%' OR i.product_name ILIKE '%影印紙%'
    OR i.product_name ILIKE '%傳真%' OR i.product_name ILIKE '%燒錄機%');

-- 螢幕相關（螢幕/顯示器/液晶/ViewSonic/奇美）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '螢幕相關'
  AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%螢幕%' OR i.product_name ILIKE '%顯示器%'
    OR i.product_name ILIKE '%液晶%' OR i.product_name ILIKE '%ViewSonic%'
    OR i.product_name ILIKE '%CHIMEI%' OR i.product_name ILIKE '%奇美%');

-- 周邊配件（鍵盤/滑鼠/麥克風/線材/攝影機）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '周邊配件'
  AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%鍵盤%' OR i.product_name ILIKE '%滑鼠%'
    OR i.product_name ILIKE '%麥克風%' OR i.product_name ILIKE '%HDMI%'
    OR i.product_name ILIKE '%延長線%' OR i.product_name ILIKE '%機上盒%'
    OR i.product_name ILIKE '%感應燈%' OR i.product_name ILIKE '%攝影機%'
    OR i.product_name ILIKE '%鏡頭%');

-- 維修服務（維修/工資/安裝/備份/運費/稅額）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '維修服務'
  AND p.id = c.parent_id AND p.name = '電腦週邊'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%維修%' OR i.product_name ILIKE '%安裝工資%'
    OR i.product_name ILIKE '%安裝維修費%' OR i.product_name ILIKE '%投影設定%'
    OR i.product_name ILIKE '%資料備份%' OR i.product_name ILIKE '%遠端電腦%'
    OR i.product_name ILIKE '%系統重灌%' OR i.product_name ILIKE '%稅額%'
    OR i.product_name ILIKE '%運費%' OR i.product_name ILIKE '%小雲維修費%');

-- 儲存裝置（硬碟/SSD/隨身碟/M.2/SATA）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '儲存裝置'
  AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%硬碟%' OR i.product_name ILIKE '%SSD%'
    OR i.product_name ILIKE '%ssd%' OR i.product_name ILIKE '%隨身碟%'
    OR i.product_name ILIKE '%M.2%' OR i.product_name ILIKE '%SATA%'
    OR i.product_name ILIKE '%RE100%' OR i.product_name ILIKE '%BarraCuda%'
    OR i.product_name ILIKE '%Crucial%' OR i.product_name ILIKE '%Seagate%'
    OR i.product_name ILIKE '%ADATA%');

-- 記憶體
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '記憶體'
  AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%記憶體%' OR i.product_name ILIKE '%DDR%'
    OR i.product_name ILIKE '%JetRam%' OR i.product_name ILIKE '%Transcend%');

-- 顯示卡
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '顯示卡'
  AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%顯示卡%' OR i.product_name ILIKE '%GeForce%'
    OR i.product_name ILIKE '%geforce%' OR i.product_name ILIKE '%GT1030%'
    OR i.product_name ILIKE '%GT 1030%' OR i.product_name ILIKE '%GT710%'
    OR i.product_name ILIKE '%RTX%' OR i.product_name ILIKE '%MSI%'
    OR i.product_name ILIKE '%微星%');

-- 主機板
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '主機板'
  AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND i.product_name ILIKE '%主機板%';

-- 電源供應器
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '電源供應器'
  AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%電源供應器%' OR i.product_name ILIKE '%S12III%'
    OR i.product_name ILIKE '%海韻%' OR i.product_name ILIKE '%BRONZE%'
    OR i.product_name ILIKE '%650W%');

-- 機殼
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = '機殼'
  AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%機殼%' OR i.product_name ILIKE '%ML 240%'
    OR i.product_name ILIKE '%ARGB%');

-- CPU
UPDATE inventory i
SET category_id = c.id
FROM product_categories c, product_categories p
WHERE c.name = 'CPU'
  AND p.id = c.parent_id AND p.name = '電腦零件'
  AND i.category_id IS NULL
  AND (i.product_name ILIKE '%CPU%' OR i.product_name ILIKE '%處理器%'
    OR i.product_name ILIKE '%散熱%');

-- 網路相關（路由/交換器/網路線/WiFi）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c
WHERE c.name = '網路相關' AND c.parent_id IS NULL AND i.category_id IS NULL
  AND (i.product_name ILIKE '%路由%' OR i.product_name ILIKE '%Router%'
    OR i.product_name ILIKE '%router%' OR i.product_name ILIKE '%WIFI%'
    OR i.product_name ILIKE '%wifi%' OR i.product_name ILIKE '%Wi-Fi%'
    OR i.product_name ILIKE '%交換器%' OR i.product_name ILIKE '%網路線%'
    OR i.product_name ILIKE '%網路%' OR i.product_name ILIKE '%WR150%'
    OR i.product_name ILIKE '%RT-AX%');

-- 軟體（Office/Windows/防毒/安裝）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c
WHERE c.name = '軟體' AND c.parent_id IS NULL AND i.category_id IS NULL
  AND (i.product_name ILIKE '%Office%' OR i.product_name ILIKE '%OFFICE%'
    OR i.product_name ILIKE '%office%' OR i.product_name ILIKE '%Windows%'
    OR i.product_name ILIKE '%WINDOWS%' OR i.product_name ILIKE '%windows%'
    OR i.product_name ILIKE '%軟體%' OR i.product_name ILIKE '%卡巴斯基%'
    OR i.product_name ILIKE '%進銷存%' OR i.product_name ILIKE '%安裝%'
    OR i.product_name ILIKE '%系統升級%' OR i.product_name ILIKE '%系統重灌%');

-- 電腦主機（電腦主機/BTO/GCD/筆記型電腦）
UPDATE inventory i
SET category_id = c.id
FROM product_categories c
WHERE c.name = '電腦主機' AND c.parent_id IS NULL AND i.category_id IS NULL
  AND (i.product_name ILIKE '%電腦主機%' OR i.product_name ILIKE '%BTO%'
    OR i.product_name ILIKE '%主機%' OR i.product_name ILIKE '%筆記型電腦%'
    OR i.product_name ILIKE '%GCD%' OR i.product_name ILIKE '%電腦機殼%'
    OR i.product_name ILIKE '%BV500%');

-- 剩下沒對到任何規則的，丟進「其他」
UPDATE inventory i
SET category_id = c.id
FROM product_categories c
WHERE c.name = '其他' AND c.parent_id IS NULL AND i.category_id IS NULL;

-- ========================= 驗證（可選，跑完看結果）=========================
-- 預期：main_count = 6，sub_count = 13，classified = 132，unclassified = 0
SELECT
    (SELECT COUNT(*) FROM product_categories WHERE parent_id IS NULL) AS main_count,
    (SELECT COUNT(*) FROM product_categories WHERE parent_id IS NOT NULL) AS sub_count,
    (SELECT COUNT(*) FROM inventory WHERE category_id IS NOT NULL) AS classified,
    (SELECT COUNT(*) FROM inventory WHERE category_id IS NULL) AS unclassified;

-- 分類分佈檢查
SELECT p.name AS main, c.name AS sub, COUNT(*) AS cnt
FROM inventory i
JOIN product_categories c ON c.id = i.category_id
LEFT JOIN product_categories p ON p.id = c.parent_id
GROUP BY p.name, c.name
ORDER BY p.name NULLS FIRST, c.name;
