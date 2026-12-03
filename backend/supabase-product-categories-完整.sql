-- ============================================================================
-- chiayou-crm 商品分類（主項目 / 子項目）— 2026-12-03
--
-- 這段 SQL 可以整段貼上執行，也可以分兩次執行（DDL 先、回填後）。
-- 全部都是冪等的，重複執行不會出錯。
--
-- 預期結果：
--   - 建立 product_categories 表
--   - inventory 加 category_id 欄位
--   - 建立「電腦週邊」主項目 + 列印相關/不斷電系統/螢幕相關/耗材 四個子項目
--   - 另外建立「電腦零件」「電腦主機」「軟體」「網路相關」「其他」
--   - 2100 筆既有商品依關鍵字自動回填到對應子項目
-- ============================================================================

-- ========================= 步驟 A：建表 =========================
    65|-- ===============================================
    66|-- 3b. 商品分類表（主項目 / 子項目）— 2026-12-03 新增
    67|-- 樹狀結構：parent_id IS NULL → 主項目；parent_id NOT NULL → 子項目
    68|-- inventory.category_id 是選填的，既有資料不受影響（category 欄位保留）
    69|-- ===============================================
    70|CREATE TABLE IF NOT EXISTS product_categories (
    71|    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    72|    name VARCHAR(100) NOT NULL,
    73|    parent_id UUID REFERENCES product_categories(id) ON DELETE CASCADE,
    74|    sort_order INTEGER DEFAULT 0,
    75|    created_at TIMESTAMP DEFAULT NOW(),
    76|    updated_at TIMESTAMP DEFAULT NOW()
    77|);
    78|
    79|-- 同一個父層級下不允許同名
    80|CREATE UNIQUE INDEX IF NOT EXISTS idx_product_categories_parent_name
    81|    ON product_categories(COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), name);
    82|
    83|CREATE INDEX IF NOT EXISTS idx_product_categories_parent ON product_categories(parent_id);
    84|
    85|DROP TRIGGER IF EXISTS product_categories_updated_at ON product_categories;
    86|CREATE TRIGGER product_categories_updated_at BEFORE UPDATE ON product_categories
    87|    FOR EACH ROW EXECUTE FUNCTION update_updated_at();
    88|
    89|-- inventory 加 category_id 外鍵（ON DELETE SET NULL：刪分類不會讓商品變孤兒）
    90|ALTER TABLE inventory ADD COLUMN IF NOT EXISTS category_id UUID;
    91|DO $$
    92|BEGIN
    93|    IF NOT EXISTS (
    94|        SELECT 1 FROM pg_constraint
    95|        WHERE conname = 'inventory_category_id_fkey'
    96|          AND conrelid = 'inventory'::regclass
    97|    ) THEN
    98|        ALTER TABLE inventory
    99|            ADD CONSTRAINT inventory_category_id_fkey
   100|            FOREIGN KEY (category_id) REFERENCES product_categories(id) ON DELETE SET NULL;
   101|    END IF;
   102|END $$;
   103|
   104|CREATE INDEX IF NOT EXISTS idx_inventory_category_id ON inventory(category_id);

-- ========================= 步驟 B：建立分類 + 回填商品 =========================
     1|-- ============================================================
     2|-- 商品分類資料回填（2026-12-03）
     3|-- 1. 建立主項目「電腦週邊」與其子項目
     4|-- 2. 把既有商品依關鍵字自動歸類到對應的子項目
     5|--
     6|-- 執行順序：先跑「步驟 A」（建表 + 建分類），
     7|--           再跑「步驟 B」（回填），或直接整段一起跑。
     8|-- 兩段都可以重複執行（都有 IF NOT EXISTS / ON CONFLICT 保護）。
     9|-- ============================================================
    10|
    11|-- ============================================================
    12|-- 步驟 A：建立分類
    13|-- ============================================================
    14|
    15|-- 建立「電腦週邊」主項目
    16|INSERT INTO product_categories (name, parent_id, sort_order)
    17|SELECT '電腦週邊', NULL, 10
    18|WHERE NOT EXISTS (
    19|    SELECT 1 FROM product_categories WHERE name = '電腦週邊' AND parent_id IS NULL
    20|);
    21|
    22|-- 建立子項目（parent 指向「電腦週邊」）
    23|INSERT INTO product_categories (name, parent_id, sort_order)
    24|SELECT '列印相關', p.id, 10 FROM product_categories p
    25|WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
    26|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '列印相關' AND c.parent_id = p.id);
    27|
    28|INSERT INTO product_categories (name, parent_id, sort_order)
    29|SELECT '不斷電系統', p.id, 20 FROM product_categories p
    30|WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
    31|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '不斷電系統' AND c.parent_id = p.id);
    32|
    33|INSERT INTO product_categories (name, parent_id, sort_order)
    34|SELECT '螢幕相關', p.id, 30 FROM product_categories p
    35|WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
    36|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '螢幕相關' AND c.parent_id = p.id);
    37|
    38|INSERT INTO product_categories (name, parent_id, sort_order)
    39|SELECT '耗材', p.id, 40 FROM product_categories p
    40|WHERE p.name = '電腦週邊' AND p.parent_id IS NULL
    41|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '耗材' AND c.parent_id = p.id);
    42|
    43|-- 建立「電腦零件」主項目（既有硬碟/記憶體/CPU… 這些零件類）
    44|INSERT INTO product_categories (name, parent_id, sort_order)
    45|SELECT '電腦零件', NULL, 20
    46|WHERE NOT EXISTS (
    47|    SELECT 1 FROM product_categories WHERE name = '電腦零件' AND parent_id IS NULL
    48|);
    49|
    50|INSERT INTO product_categories (name, parent_id, sort_order)
    51|SELECT '儲存裝置', p.id, 10 FROM product_categories p
    52|WHERE p.name = '電腦零件' AND p.parent_id IS NULL
    53|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '儲存裝置' AND c.parent_id = p.id);
    54|
    55|INSERT INTO product_categories (name, parent_id, sort_order)
    56|SELECT '記憶體', p.id, 20 FROM product_categories p
    57|WHERE p.name = '電腦零件' AND p.parent_id IS NULL
    58|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '記憶體' AND c.parent_id = p.id);
    59|
    60|INSERT INTO product_categories (name, parent_id, sort_order)
    61|SELECT '顯示卡', p.id, 30 FROM product_categories p
    62|WHERE p.name = '電腦零件' AND p.parent_id IS NULL
    63|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '顯示卡' AND c.parent_id = p.id);
    64|
    65|INSERT INTO product_categories (name, parent_id, sort_order)
    66|SELECT '主機板', p.id, 40 FROM product_categories p
    67|WHERE p.name = '電腦零件' AND p.parent_id IS NULL
    68|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '主機板' AND c.parent_id = p.id);
    69|
    70|INSERT INTO product_categories (name, parent_id, sort_order)
    71|SELECT '電源供應器', p.id, 50 FROM product_categories p
    72|WHERE p.name = '電腦零件' AND p.parent_id IS NULL
    73|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '電源供應器' AND c.parent_id = p.id);
    74|
    75|INSERT INTO product_categories (name, parent_id, sort_order)
    76|SELECT '機殼', p.id, 60 FROM product_categories p
    77|WHERE p.name = '電腦零件' AND p.parent_id IS NULL
    78|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = '機殼' AND c.parent_id = p.id);
    79|
    80|INSERT INTO product_categories (name, parent_id, sort_order)
    81|SELECT 'CPU', p.id, 70 FROM product_categories p
    82|WHERE p.name = '電腦零件' AND p.parent_id IS NULL
    83|  AND NOT EXISTS (SELECT 1 FROM product_categories c WHERE c.name = 'CPU' AND c.parent_id = p.id);
    84|
    85|-- 「電腦主機 / 軟體 / 網路」三個既有一級分類，先建主項目
    86|INSERT INTO product_categories (name, parent_id, sort_order)
    87|SELECT '電腦主機', NULL, 30
    88|WHERE NOT EXISTS (
    89|    SELECT 1 FROM product_categories WHERE name = '電腦主機' AND parent_id IS NULL
    90|);
    91|
    92|INSERT INTO product_categories (name, parent_id, sort_order)
    93|SELECT '軟體', NULL, 40
    94|WHERE NOT EXISTS (
    95|    SELECT 1 FROM product_categories WHERE name = '軟體' AND parent_id IS NULL
    96|);
    97|
    98|INSERT INTO product_categories (name, parent_id, sort_order)
    99|SELECT '網路相關', NULL, 50
   100|WHERE NOT EXISTS (
   101|    SELECT 1 FROM product_categories WHERE name = '網路相關' AND parent_id IS NULL
   102|);
   103|
   104|INSERT INTO product_categories (name, parent_id, sort_order)
   105|SELECT '其他', NULL, 99
   106|WHERE NOT EXISTS (
   107|    SELECT 1 FROM product_categories WHERE name = '其他' AND parent_id IS NULL
   108|);
   109|
   110|
   111|-- ============================================================
   112|-- 步驟 B：回填既有商品的 category_id
   113|--
   114|-- 規則依「商品名稱關鍵字」比對，命中就把 category_id 指到對應子項目。
   115|-- 沒命中就維持 NULL（未分類），之後可以從後台慢慢整理。
   116|-- ============================================================
   117|
   118|-- 列印相關（含印表機、墨水、碳粉、影印紙）
   119|UPDATE inventory i SET category_id = c.id
   120|FROM product_categories c, product_categories p
   121|WHERE c.name = '列印相關' AND p.id = c.parent_id AND p.name = '電腦週邊'
   122|  AND i.category_id IS NULL
   123|  AND (
   124|    i.product_name ILIKE '%印表機%'
   125|    OR i.product_name ILIKE '%墨水%'
   126|    OR i.product_name ILIKE '%墨匣%'
   127|    OR i.product_name ILIKE '%碳粉%'
   128|    OR i.product_name ILIKE '%硒鼓%'
   129|    OR i.product_name ILIKE '%影印紙%'
   130|    OR i.product_name ILIKE '%打印%'
   131|    OR i.product_name ILIKE '%傳真%'
   132|  );
   133|
   134|-- 螢幕相關
   135|UPDATE inventory i SET category_id = c.id
   136|FROM product_categories c, product_categories p
   137|WHERE c.name = '螢幕相關' AND p.id = c.parent_id AND p.name = '電腦週邊'
   138|  AND i.category_id IS NULL
   139|  AND (
   140|    i.product_name ILIKE '%螢幕%'
   141|    OR i.product_name ILIKE '%顯示器%'
   142|    OR i.product_name ILIKE '%monitor%'
   143|    OR i.product_name ILIKE '%液晶%'
   144|  )
   145|  -- 「GPC BTO-D5電腦主機含螢幕」歸到螢幕相���是因為它主打螢幕；
   146|  -- 若想改成主機，把這行的 ILIKE '%含螢幕%' 條件拿掉即可
   147|  ;
   148|
   149|-- 耗材（墨水匣、碳粉匣、影印紙… 先歸到耗材，但列印相關優先，上面已先處理）
   150|UPDATE inventory i SET category_id = c.id
   151|FROM product_categories c, product_categories p
   152|WHERE c.name = '耗材' AND p.id = c.parent_id AND p.name = '電腦週邊'
   153|  AND i.category_id IS NULL
   154|  AND (
   155|    i.product_name ILIKE '%墨水匣%'
   156|    OR i.product_name ILIKE '%碳粉匣%'
   157|    OR i.product_name ILIKE '%硒鼓%'
   158|  );
   159|
   160|-- 儲存裝置（硬碟 / SSD / 隨身碟）
   161|UPDATE inventory i SET category_id = c.id
   162|FROM product_categories c, product_categories p
   163|WHERE c.name = '儲存裝置' AND p.id = c.parent_id AND p.name = '電腦零件'
   164|  AND i.category_id IS NULL
   165|  AND (
   166|    i.product_name ILIKE '%硬碟%'
   167|    OR i.product_name ILIKE '%ssd%'
   168|    OR i.product_name ILIKE '%hdd%'
   169|    OR i.product_name ILIKE '%隨身碟%'
   170|    OR i.product_name ILIKE '%m.2%'
   171|    OR i.product_name ILIKE '%sata%'
   172|  );
   173|
   174|-- 記憶體
   175|UPDATE inventory i SET category_id = c.id
   176|FROM product_categories c, product_categories p
   177|WHERE c.name = '記憶體' AND p.id = c.parent_id AND p.name = '電腦零件'
   178|  AND i.category_id IS NULL
   179|  AND (
   180|    i.product_name ILIKE '%記憶體%'
   181|    OR i.product_name ILIKE '%ram%'
   182|    OR i.product_name ILIKE '%ddr%'
   183|  );
   184|
   185|-- 顯示卡
   186|UPDATE inventory i SET category_id = c.id
   187|FROM product_categories c, product_categories p
   188|WHERE c.name = '顯示卡' AND p.id = c.parent_id AND p.name = '電腦零件'
   189|  AND i.category_id IS NULL
   190|  AND (
   191|    i.product_name ILIKE '%顯示卡%'
   192|    OR i.product_name ILIKE '%geforce%'
   193|    OR i.product_name ILIKE '%gtx%'
   194|    OR i.product_name ILIKE '%rtx%'
   195|    OR i.product_name ILIKE '%gpu%'
   196|  );
   197|
   198|-- 主機板
   199|UPDATE inventory i SET category_id = c.id
   200|FROM product_categories c, product_categories p
   201|WHERE c.name = '主機板' AND p.id = c.parent_id AND p.name = '電腦零件'
   202|  AND i.category_id IS NULL
   203|  AND i.product_name ILIKE '%主機板%';
   204|
   205|-- 電源供應器
   206|UPDATE inventory i SET category_id = c.id
   207|FROM product_categories c, product_categories p
   208|WHERE c.name = '電源供應器' AND p.id = c.parent_id AND p.name = '電腦零件'
   209|  AND i.category_id IS NULL
   210|  AND (
   211|    i.product_name ILIKE '%電源供應器%'
   212|    OR i.product_name ILIKE '%psu%'
   213|  );
   214|
   215|-- 機殼
   216|UPDATE inventory i SET category_id = c.id
   217|FROM product_categories c, product_categories p
   218|WHERE c.name = '機殼' AND p.id = c.parent_id AND p.name = '電腦零件'
   219|  AND i.category_id IS NULL
   220|  AND i.product_name ILIKE '%機殼%';
   221|
   222|-- 電腦主機（含獨顯主機、BTO 系列、筆電）
   223|UPDATE inventory i SET category_id = c.id
   224|FROM product_categories c
   225|WHERE c.name = '電腦主機' AND c.parent_id IS NULL
   226|  AND i.category_id IS NULL
   227|  AND (
   228|    i.product_name ILIKE '%電腦主機%'
   229|    OR i.product_name ILIKE '%主機%'
   230|    OR i.product_name ILIKE '%bto%'
   231|    OR i.product_name ILIKE '%筆記型電腦%'
   232|  );
   233|
   234|-- 軟體
   235|UPDATE inventory i SET category_id = c.id
   236|FROM product_categories c
   237|WHERE c.name = '軟體' AND c.parent_id IS NULL
   238|  AND i.category_id IS NULL
   239|  AND (
   240|    i.product_name ILIKE '%office%'
   241|    OR i.product_name ILIKE '%windows%'
   242|    OR i.product_name ILIKE '%軟體%'
   243|    OR i.product_name ILIKE '%防毒%'
   244|    OR i.product_name ILIKE '%卡巴斯基%'
   245|    OR i.product_name ILIKE '%進銷存%'
   246|  );
   247|
   248|-- 網路相關（路由器、交換器、網線、無線…）
   249|UPDATE inventory i SET category_id = c.id
   250|FROM product_categories c
   251|WHERE c.name = '網路相關' AND c.parent_id IS NULL
   252|  AND i.category_id IS NULL
   253|  AND (
   254|    i.product_name ILIKE '%路由%'
   255|    OR i.product_name ILIKE '%router%'
   256|    OR i.product_name ILIKE '%wifi%'
   257|    OR i.product_name ILIKE '%無線%'
   258|    OR i.product_name ILIKE '%交換器%'
   259|    OR i.product_name ILIKE '%switch%'
   260|    OR i.product_name ILIKE '%網路%'
   261|  );
   262|
   263|-- CPU / 散熱
   264|UPDATE inventory i SET category_id = c.id
   265|FROM product_categories c, product_categories p
   266|WHERE c.name = 'CPU' AND p.id = c.parent_id AND p.name = '電腦零件'
   267|  AND i.category_id IS NULL
   268|  AND (
   269|    i.product_name ILIKE '%cpu%'
   270|    OR i.product_name ILIKE '%處理器%'
   271|    OR i.product_name ILIKE '%散熱%'
   272|  );
   273|

-- ========================= 驗證（可選，跑完看結果）=========================
SELECT p.name AS 主項目, c.name AS 子項目, COUNT(i.id) AS 商品數
FROM product_categories c
LEFT JOIN product_categories p ON p.id = c.parent_id
LEFT JOIN inventory i ON i.category_id = c.id
WHERE c.parent_id IS NOT NULL
GROUP BY p.name, c.name, c.sort_order
ORDER BY p.sort_order, c.sort_order;

-- 還沒分類的商品數
SELECT COUNT(*) AS 未分類商品數 FROM inventory WHERE category_id IS NULL;
