"""
本地端驗證 inventory 分類反查 + limit 邏輯（不需要連真實 DB）。
用 monkeypatch 取代 get_client()。
"""
import sys
import types

sys.path.insert(0, "/home/yhe01368/chiayou-crm/backend")

# ── 建立假的 app.core.supabase_client ──────────────────────────────
FAKE_CATS = [
    {"id": "M1", "name": "電腦週邊", "parent_id": None},
    {"id": "S1", "name": "維修服務", "parent_id": "M1"},
    {"id": "M2", "name": "其他", "parent_id": None},
]

FAKE_ROWS = [
    {"id": "r1", "product_code": "INV-019", "product_name": "系統重灌",
     "category": "電腦週邊", "category_id": None, "quantity": 10, "min_stock": 5},
    {"id": "r2", "product_code": "INV-020", "product_name": "主機",
     "category": "電腦週邊", "category_id": "S1", "quantity": 3, "min_stock": 5},
    {"id": "r3", "product_code": "A0001", "product_name": "維修費",
     "category": "其他", "category_id": "M2", "quantity": 99, "min_stock": 5},
    {"id": "r4", "product_code": "X1", "product_name": "無分類",
     "category": "怪分類", "category_id": None, "quantity": 1, "min_stock": 5},
]


class FakeClient:
    def select(self, table, *, select="*", filters=None, order=None,
              limit=None, single=False, **kw):
        if table == "product_categories":
            rows = FAKE_CATS
            if filters and "parent_id" in filters:
                rows = [c for c in rows if c["parent_id"] == filters["parent_id"]]
            if filters and "id" in filters:
                ids = filters["id"]
                rows = [c for c in rows if c["id"] in (ids if isinstance(ids, list) else [ids])]
            return rows
        if table == "inventory":
            return list(FAKE_ROWS)
        return []


fake_mod = types.ModuleType("app.core.supabase_client")
fake_mod.get_client = lambda: FakeClient()
sys.modules["app.core.supabase_client"] = fake_mod

from app.routes import inventory as inv  # noqa: E402

# ── 測試 1：_attach_category_names 反查 NULL 的 category_id ─────────
rows = inv._attach_category_names([dict(r) for r in FAKE_ROWS])
got = {r["product_code"]: (r["category_main"], r["category_sub"], r["category_label"], r["category_id"])
       for r in rows}
print("=== 測試 1：分類反查 ===")
print("  INV-019 :", got["INV-019"])
assert got["INV-019"] == ("電腦週邊", None, "電腦週邊", "M1"), got["INV-019"]
print("  INV-020 :", got["INV-020"])
assert got["INV-020"] == ("電腦週邊", "維修服務", "電腦週邊 / 維修服務", "S1"), got["INV-020"]
print("  A0001   :", got["A0001"])
assert got["A0001"] == ("其他", None, "其他", "M2"), got["A0001"]
print("  X1 (無對應分類):", got["X1"])
assert got["X1"] == (None, None, "怪分類", None), got["X1"]
print("  ✓ 全部通過\n")

# ── 測試 2：分類 id map（篩選用）───────────────────────────────────
m = inv._resolved_category_id_map([dict(r) for r in FAKE_ROWS])
print("=== 測試 2：分類 id map ===")
print(" ", m)
assert m["r1"] == "M1"
assert m["r2"] == "S1"
assert m["r4"] is None
print("  ✓ 通過\n")

# ── 測試 3：主項目展開 ─────────────────────────────────────────────
exp = inv._expand_category_ids("M1")
print("=== 測試 3：主項目展開 ===")
print("  M1 ->", exp)
assert exp == {"M1", "S1"}, exp
print("  ✓ 通過\n")

# ── 測試 4：整個 list 端點的篩選邏輯 ────────────────────────────────
print("=== 測試 4：list 端點篩選 ===")
res = inv.get_inventory(category=None, category_id="M1",
                         search=None, low_stock=False, skip=0, limit=500,
                         _current_user={})
codes = [r["product_code"] for r in res]
print("  篩主項目 M1 ->", codes)
assert codes == ["INV-019", "INV-020"], codes
print("  ✓ 通過（INV-019 有回來了！）\n")

print("全部測試通過 ✅")
