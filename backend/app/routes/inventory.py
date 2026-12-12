from fastapi import APIRouter, HTTPException, Query, Depends
from typing import List, Optional
from uuid import UUID
import httpx

from app.core.supabase_client import get_client
from app.schemas.schemas import InventoryCreate, InventoryUpdate, InventoryResponse, StockAdjust
from app.routes.auth import get_current_user

router = APIRouter(prefix="/api/inventory", tags=["庫存管理"])


def _enrich(row: dict) -> dict:
    row["is_low_stock"] = row.get("quantity", 0) <= row.get("min_stock", 0)
    return row


def _load_category_index() -> tuple[dict, dict]:
    """
    一次撈回所有商品分類，整理成兩種索引：
      by_id   : {分類 id: 分類 row}
      by_name : {分類名稱: 分類 row}   ← 給 category_id 為 NULL 的舊資料反查用

    為什麼需要 by_name？
    2026-12-04 主/子項目上線後、12-12 修好「子項目選不了」之前建立的商品，
    category_id 全是 NULL（因為那時選主項目會把 id 清掉），
    只有舊的 category 字串（例如「電腦週邊」）。
    這些商品如果不做 fallback，會在分類篩選時整批消失。
    """
    sb = get_client()
    try:
        cats = sb.select("product_categories", select="*", limit=1000)
    except Exception:
        cats = []

    by_id: dict[str, dict] = {}
    by_name: dict[str, dict] = {}
    for c in (cats or []):
        cid = str(c["id"])
        by_id[cid] = c
        name = (c.get("name") or "").strip()
        # 同名時先到先得（主項目優先，因為後面撈的可能是子項目）
        if name and name not in by_name:
            by_name[name] = c
    return by_id, by_name


def _resolve_category(row: dict, by_id: dict, by_name: dict) -> dict | None:
    """把一筆商品的分類解析成分類 row（category_id 優先，失敗再用舊字串反查）。"""
    cid = row.get("category_id")
    if cid:
        c = by_id.get(str(cid))
        if c:
            return c
    legacy = (row.get("category") or "").strip()
    if legacy:
        return by_name.get(legacy)
    return None


def _attach_category_names(rows: list[dict], index: tuple[dict, dict] | None = None) -> list[dict]:
    """
    把 category_id 對應到「主項目 / 子項目」名稱，附在每筆商品上。
    一次撈全部分類再在 Python 端對應（避免 N+1 query）。
    """
    by_id, by_name = index if index else _load_category_index()

    for r in rows:
        r["category_main"] = None
        r["category_sub"] = None
        r["category_label"] = r.get("category") or ""
        c = _resolve_category(r, by_id, by_name)
        if not c:
            continue
        # ⚠ 2026-12-13：category_id 為 NULL 的舊商品，寫回反查到的分類 id，
        #   這樣編輯頁面才能正確預填主項目/子項目（而不是顯示「未分類」）。
        if not r.get("category_id"):
            r["category_id"] = str(c["id"])
        pid = c.get("parent_id")
        if pid:
            parent = by_id.get(str(pid))
            r["category_sub"] = c.get("name")
            r["category_main"] = parent.get("name") if parent else None
            if parent:
                r["category_label"] = f"{parent['name']} / {c['name']}"
        else:
            # 本身是主項目（沒有子項目）
            r["category_main"] = c.get("name")
            r["category_label"] = c.get("name")
    return rows


def _resolved_category_id_map(rows: list[dict], index: tuple[dict, dict] | None = None) -> dict:
    """
    回傳 {商品 id: 實際對應到的分類 id}。
    category_id 為 NULL 的舊商品，改用舊的 category 字串反查，
    這樣分類篩選時才不會漏掉它們。

    用 row id 當 key 而不是 zip()，避免過濾後 index 錯位。
    """
    by_id, by_name = index if index else _load_category_index()
    out: dict = {}
    for r in rows:
        c = _resolve_category(r, by_id, by_name)
        out[str(r.get("id"))] = str(c["id"]) if c else None
    return out


def _expand_category_ids(category_id: str) -> set:
    """
    把「主項目 id」展開成「主項目自己 + 它底下的所有子項目 id」集合。

    為什麼需要這個？
    商品的 category_id 存的永遠是「子項目」（或直接是主項目，例如
    「軟體 / 軟體」這種主項目本身就是子項目的情況），絕不會是主項目本身。
    所以篩選主項目時，只比對 category_id == 主項目 id 會回傳 0 筆。

    回傳的是 set，用 `in` 比對效率較好。
    """
    cid = str(category_id)
    ids = {cid}
    sb = get_client()
    try:
        children = sb.select(
            "product_categories", select="id", filters={"parent_id": cid}, limit=1000
        )
        for c in (children or []):
            ids.add(str(c["id"]))
    except Exception:
        # 撈不到子項目就退回「只比對自己」，不要讓整個列表掛掉
        pass
    return ids


@router.get("", response_model=List[InventoryResponse])
def get_inventory(
    category: Optional[str] = Query(None),
    category_id: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    low_stock: bool = Query(False),
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=500),
    _current_user: dict = Depends(get_current_user),
):
    sb = get_client()

    # 【重要】過濾條件是在 Python 端做的，所以必須先把「足夠多」的資料抓回來，
    # 否則像 INV-019（排在第 118 名）這種會因為先被 limit 截斷而永遠搜不到。
    # 因此：只要有任一過濾條件，就抓 MAX_FETCH 筆；沒有過濾條件才用呼叫端指定的 limit。
    MAX_FETCH = 500
    needs_full_scan = bool(search or category or category_id or low_stock)
    fetch_limit = MAX_FETCH if needs_full_scan else limit

    try:
        rows = sb.select(
            "inventory",
            select="*",
            order="product_name.asc",
            limit=fetch_limit,
        )
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Supabase 錯誤: {e.response.text}")
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    # category_id 為 NULL 的舊商品要用舊的 category 字串反查分類，
    # 否則分類篩選時整批消失（INV-019 就是這種情況）。
    cat_index = _load_category_index()
    resolved_by_row_id = _resolved_category_id_map(rows, cat_index)

    # client-side過濾
    if category:
        rows = [r for r in rows if r.get("category") == category]
    if category_id:
        # ⚠ 2026-12-12 修復：篩選「主項目」時查不到底下的子項目商品。
        # 商品的 category_id 存的永遠是「子項目」(或直接是主項目)，
        # 絕不會是主項目本身。所以只比對 category_id == 主項目 id 會回傳 0 筆。
        # 正確做法：主項目 → 撈出它底下的所有子項目 id，一起比對。
        target_ids = _expand_category_ids(category_id)
        rows = [r for r in rows if resolved_by_row_id.get(str(r.get("id"))) in target_ids]
    if search:
        q = search.lower()
        rows = [r for r in rows
                if q in (r.get("product_name") or "").lower()
                or q in (r.get("product_code") or "").lower()]
    if low_stock:
        rows = [r for r in rows if r.get("quantity", 0) <= r.get("min_stock", 0)]

    # 過濾完才套用 skip / limit（沒有過濾條件時本來就是全部，直接切）
    rows = rows[skip:skip + limit]

    rows = _attach_category_names(rows, cat_index)
    return [_enrich(r) for r in rows]


@router.get("/{item_id}", response_model=InventoryResponse)
def get_inventory_item(item_id: UUID, _current_user: dict = Depends(get_current_user)):
    sb = get_client()
    try:
        row = sb.select(
            "inventory",
            select="*",
            filters={"id": str(item_id)},
            single=True,
        )
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Supabase 錯誤: {e.response.text}")
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    if not row:
        raise HTTPException(status_code=404, detail="商品不存在")
    # 補上分類名稱 + 反查 NULL 的 category_id（舊資料）
    row = _attach_category_names([row])[0]
    return _enrich(row)


@router.post("", response_model=InventoryResponse, status_code=201)
def create_inventory_item(item: InventoryCreate, _current_user: dict = Depends(get_current_user)):
    sb = get_client()
    payload = item.model_dump()

    # 檢查商品編號是否重複
    try:
        existing = sb.select(
            "inventory",
            select="id,product_code,product_name",
            filters={"product_code": payload["product_code"]},
            single=True,
        )
    except Exception:
        existing = None

    if existing:
        # ⚠ 2026-12-13 改進訊息：
        # 使用者查不到商品（被 limit 截斷）→ 以為沒有 → 按儲存 → 只看到「已存在」很困惑。
        # 這裡直接告訴他這筆商品叫什麼、要去哪裡改。
        raise HTTPException(
            status_code=400,
            detail=(
                f"商品編號 {payload['product_code']} 已存在"
                f"（{existing.get('product_name') or '未命名'}）。"
                "請到庫存管理列表搜尋此編號，點「編輯」來修改，"
                "不要重複新增。"
            ),
        )

    # Decimal -> float
    for float_field in ("cost_price", "selling_price"):
        if payload.get(float_field) is not None:
            payload[float_field] = float(payload[float_field])

    try:
        row = sb.insert("inventory", payload)
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Supabase 錯誤: {e.response.text}")
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    return _enrich(row)


@router.put("/{item_id}", response_model=InventoryResponse)
def update_inventory_item(item_id: UUID, item: InventoryUpdate, _current_user: dict = Depends(get_current_user)):
    sb = get_client()
    payload = item.model_dump(exclude_unset=True)
    if not payload:
        return get_inventory_item(item_id)

    for float_field in ("cost_price", "selling_price"):
        if float_field in payload and payload[float_field] is not None:
            payload[float_field] = float(payload[float_field])

    try:
        row = sb.update(
            "inventory",
            payload,
            filters={"id": str(item_id)},
        )
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Supabase 錯誤: {e.response.text}")
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    if not row:
        raise HTTPException(status_code=404, detail="商品不存在")
    return _enrich(row)


@router.patch("/{item_id}/stock", response_model=InventoryResponse)
def adjust_stock(item_id: UUID, adjustment: StockAdjust, _current_user: dict = Depends(get_current_user)):
    sb = get_client()

    # 先取得目前的 quantity
    try:
        item = sb.select(
            "inventory",
            select="quantity,min_stock",
            filters={"id": str(item_id)},
            single=True,
        )
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Supabase 錯誤: {e.response.text}")
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    if not item:
        raise HTTPException(status_code=404, detail="商品不存在")

    new_quantity = item["quantity"] + adjustment.quantity
    if new_quantity < 0:
        raise HTTPException(status_code=400, detail="庫存不能為負數")

    try:
        row = sb.update(
            "inventory",
            {"quantity": new_quantity},
            filters={"id": str(item_id)},
        )
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Supabase 錯誤: {e.response.text}")
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    return _enrich(row)


@router.delete("/{item_id}", status_code=204)
def delete_inventory_item(item_id: UUID, _current_user: dict = Depends(get_current_user)):
    sb = get_client()
    try:
        sb.delete("inventory", filters={"id": str(item_id)})
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=502, detail=f"Supabase 錯誤: {e.response.text}")
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    return None
