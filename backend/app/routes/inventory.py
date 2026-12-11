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


def _attach_category_names(rows: list[dict]) -> list[dict]:
    """
    把 category_id 對應到「主項目 / 子項目」名稱，附在每筆商品上。
    一次撈全部分類再在 Python 端對應（避免 N+1 query）。
    """
    ids = {str(r.get("category_id")) for r in rows if r.get("category_id")}
    if not ids:
        for r in rows:
            r["category_main"] = None
            r["category_sub"] = None
            r["category_label"] = r.get("category") or ""
        return rows

    sb = get_client()
    try:
        cats = sb.select("product_categories", select="*")
    except Exception:
        cats = []

    by_id = {str(c["id"]): c for c in (cats or [])}
    # 收集所有父層 id（要再撈一次父層的名稱）
    parent_ids = {str(c.get("parent_id")) for c in by_id.values() if c.get("parent_id")}
    missing = parent_ids - set(by_id.keys())
    if missing:
        try:
            parents = sb.select(
                "product_categories", select="*", filters={"id": list(missing)}
            )
            for p in (parents or []):
                by_id[str(p["id"])] = p
        except Exception:
            pass

    for r in rows:
        cid = r.get("category_id")
        r["category_main"] = None
        r["category_sub"] = None
        r["category_label"] = r.get("category") or ""
        if not cid:
            continue
        c = by_id.get(str(cid))
        if not c:
            continue
        r["category_sub"] = c.get("name")
        pid = c.get("parent_id")
        if pid:
            parent = by_id.get(str(pid))
            r["category_main"] = parent.get("name") if parent else None
            if parent:
                r["category_label"] = f"{parent['name']} / {c['name']}"
        else:
            # 本身是主項目（沒有子項目）
            r["category_main"] = c.get("name")
            r["category_label"] = c.get("name")
    return rows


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
            "product_categories", select="id", filters={"parent_id": cid}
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
    limit: int = Query(100, ge=1, le=500),
    _current_user: dict = Depends(get_current_user),
):
    sb = get_client()

    # 【重要】過濾條件是在 Python 端做的，所以必須先把「足夠多」的資料抓回來，
    # 否則像 INV-A002（排在第 111 名）這種會因為先被 limit 截斷而永遠搜不到。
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

    # client-side過濾
    if category:
        rows = [r for r in rows if r.get("category") == category]
    if category_id:
        # ⚠ 2026-12-12 修復：篩選「主項目」時查不到底下的子項目商品。
        # 商品的 category_id 存的永遠是「子項目」(或直接是主項目)，
        # 絕不會是主項目本身。所以只比對 category_id == 主項目 id 會回傳 0 筆。
        # 正確做法：主項目 → 撈出它底下的所有子項目 id，一起比對。
        target_ids = _expand_category_ids(category_id)
        rows = [r for r in rows if str(r.get("category_id") or "") in target_ids]
    if search:
        q = search.lower()
        rows = [r for r in rows
                if q in (r.get("product_name") or "").lower()
                or q in (r.get("product_code") or "").lower()]
    if low_stock:
        rows = [r for r in rows if r.get("quantity", 0) <= r.get("min_stock", 0)]

    # 過濾完才套用 skip / limit（沒有過濾條件時本來就是全部，直接切）
    rows = rows[skip:skip + limit]

    rows = _attach_category_names(rows)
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
    return _enrich(row)


@router.post("", response_model=InventoryResponse, status_code=201)
def create_inventory_item(item: InventoryCreate, _current_user: dict = Depends(get_current_user)):
    sb = get_client()
    payload = item.model_dump()

    # 檢查商品編號是否重複
    try:
        existing = sb.select(
            "inventory",
            select="id",
            filters={"product_code": payload["product_code"]},
            single=True,
        )
    except Exception:
        existing = None

    if existing:
        raise HTTPException(status_code=400, detail="商品編號已存在")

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
