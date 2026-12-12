"""
驗證 _jsonable() 修掉 UUID / Decimal 無法 JSON 序列化的 bug。

背景（2026-12-13）：
  Pydantic v2 的 model_dump() 預設 python mode，UUID 欄位保持 UUID 物件。
  丟給 httpx 的 json= 會拋 TypeError: Object of type UUID is not JSON serializable
  → route 端 catch 後回 HTTP 502，錯誤訊息是空的（因為 e.response.text 沒內容）。

  實際症狀：POST /api/inventory 帶 category_id → 502
            POST /api/inventory 不帶 category_id → 正常
"""
import sys
import importlib.util
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

sys.path.insert(0, "/home/yhe01368/chiayou-crm/backend")

# ⚠ 其他測試檔（test_inventory_category_resolve.py）會把
#   sys.modules["app.core.supabase_client"] 換成 fake module，
#   所以這裡用檔案路徑直接載入真正的模組。
_spec = importlib.util.spec_from_file_location(
    "_real_supabase_client",
    "/home/yhe01368/chiayou-crm/backend/app/core/supabase_client.py",
)
_real = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_real)
_jsonable = _real._jsonable


def test_uuid_becomes_string():
    u = UUID("45cae4ab-4005-453b-921d-b16888b02e7e")
    assert _jsonable(u) == "45cae4ab-4005-453b-921d-b16888b02e7e"
    assert isinstance(_jsonable(u), str)


def test_decimal_becomes_float():
    assert _jsonable(Decimal("1200.00")) == 1200.0
    assert isinstance(_jsonable(Decimal("1200.00")), float)


def test_nested_dict_and_list():
    payload = {
        "product_code": "INV-019",
        "category_id": UUID("45cae4ab-4005-453b-921d-b16888b02e7e"),
        "selling_price": Decimal("1200"),
        "items": [{"product_id": UUID("11111111-1111-1111-1111-111111111111")}],
        "note": None,
    }
    out = _jsonable(payload)
    import json
    json.dumps(out)  # 這行不該拋例外
    assert out["category_id"] == "45cae4ab-4005-453b-921d-b16888b02e7e"
    assert out["selling_price"] == 1200.0
    assert out["items"][0]["product_id"] == "11111111-1111-1111-1111-111111111111"
    assert out["note"] is None


def test_datetime_becomes_isoformat():
    d = datetime(2026, 12, 13, 8, 30, 0)
    assert _jsonable(d) == "2026-12-13T08:30:00"
    assert _jsonable(date(2026, 12, 13)) == "2026-12-13"


def test_plain_values_unchanged():
    for v in ["abc", 1, 1.5, True, None, "電腦週邊"]:
        assert _jsonable(v) == v


def test_inventory_create_payload_is_serializable():
    """模擬 route 端：payload = item.model_dump() 之後直接丟給 httpx json="""
    from app.schemas.schemas import InventoryCreate

    item = InventoryCreate(
        product_code="TEST-001",
        product_name="測試",
        category="電腦週邊",
        selling_price=Decimal("1200"),
        category_id=UUID("45cae4ab-4005-453b-921d-b16888b02e7e"),
    )
    payload = item.model_dump()
    import json
    # 沒經過 _jsonable 會爆
    try:
        json.dumps(payload)
        raise AssertionError("model_dump() 應該無法直接 json.dumps（UUID）")
    except TypeError:
        pass
    # 經過 _jsonable 就 OK
    json.dumps(_jsonable(payload))
