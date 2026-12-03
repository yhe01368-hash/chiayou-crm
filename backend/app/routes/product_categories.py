"""
商品分類（主項目 / 子項目）API

資料結構：
- product_categories 表：自參照的樹狀結構
    parent_id IS NULL  → 主項目（例如「電腦週邊」）
    parent_id NOT NULL → 子項目（例如「列印相關」）

既有 inventory.category（單層字串）完全保留不動，
新欄位 category_id 指向 product_categories.id（可為 NULL = 未分類）。
這樣既有資料與既有篩選都不會被破壞。
"""
from fastapi import APIRouter, HTTPException, Depends
from typing import List, Optional
from uuid import UUID

from app.core.supabase_client import get_client
from app.schemas.schemas import ProductCategoryCreate, ProductCategoryUpdate, ProductCategoryResponse
from app.routes.auth import get_current_user

router = APIRouter(prefix="/api/product-categories", tags=["商品分類"])


def _enrich(row: dict) -> dict:
    """補上 is_main（是否主項目）與 children 數量。"""
    row["is_main"] = row.get("parent_id") is None
    return row


@router.get("", response_model=List[ProductCategoryResponse])
def list_categories(
    main_only: bool = False,
    _current_user: dict = Depends(get_current_user),
):
    """
    回傳所有分類，依 sort_order、name 排序。
    main_only=True 時只回傳主項目（parent_id IS NULL）。
    """
    sb = get_client()
    try:
        rows = sb.select(
            "product_categories",
            select="*",
            order="sort_order.asc,name.asc",
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    rows = rows or []
    if main_only:
        rows = [r for r in rows if r.get("parent_id") is None]
    return [_enrich(r) for r in rows]


@router.get("/tree", response_model=List[dict])
def list_category_tree(_current_user: dict = Depends(get_current_user)):
    """
    回傳巢狀樹結構，前端可直接渲染兩層下拉選單。
    [{id, name, sort_order, children: [{id, name, parent_id, sort_order}]}]
    """
    sb = get_client()
    try:
        rows = sb.select(
            "product_categories",
            select="*",
            order="sort_order.asc,name.asc",
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    rows = rows or []
    mains = [r for r in rows if r.get("parent_id") is None]
    children_by_parent = {}
    for r in rows:
        pid = r.get("parent_id")
        if pid:
            children_by_parent.setdefault(str(pid), []).append(r)

    tree = []
    for m in mains:
        tree.append({
            "id": str(m["id"]),
            "name": m["name"],
            "sort_order": m.get("sort_order", 0),
            "is_main": True,
            "children": [
                {
                    "id": str(c["id"]),
                    "name": c["name"],
                    "parent_id": str(c["parent_id"]),
                    "sort_order": c.get("sort_order", 0),
                    "is_main": False,
                }
                for c in children_by_parent.get(str(m["id"]), [])
            ],
        })
    return tree


@router.post("", response_model=ProductCategoryResponse, status_code=201)
def create_category(
    payload: ProductCategoryCreate,
    _current_user: dict = Depends(get_current_user),
):
    sb = get_client()
    data = payload.model_dump()
    if data.get("parent_id") is not None:
        data["parent_id"] = str(data["parent_id"])
    try:
        row = sb.insert("product_categories", data)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"新增分類失敗: {e}")

    if not row:
        raise HTTPException(status_code=500, detail="新增分類失敗：資料庫沒有回傳資料")
    return _enrich(row)


@router.put("/{category_id}", response_model=ProductCategoryResponse)
def update_category(
    category_id: UUID,
    payload: ProductCategoryUpdate,
    _current_user: dict = Depends(get_current_user),
):
    sb = get_client()
    data = {k: v for k, v in payload.model_dump().items() if v is not None}
    if "parent_id" in data:
        data["parent_id"] = str(data["parent_id"]) if data["parent_id"] is not None else None
    if not data:
        raise HTTPException(status_code=400, detail="沒有要更新的欄位")

    try:
        row = sb.update("product_categories", data, filters={"id": str(category_id)})
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"更新分類失敗: {e}")

    if not row:
        raise HTTPException(status_code=404, detail="分類不存在")
    return _enrich(row)


@router.delete("/{category_id}", status_code=204)
def delete_category(
    category_id: UUID,
    _current_user: dict = Depends(get_current_user),
):
    """
    刪除分類。若該分類底下有商品，會先把商品的 category_id 清空
    （不會刪掉商品，也不會讓商品變成孤兒）。
    """
    sb = get_client()
    cid = str(category_id)
    try:
        # 先檢查有沒有子項目
        children = sb.select(
            "product_categories", select="id", filters={"parent_id": cid}
        )
        if children:
            raise HTTPException(
                status_code=400,
                detail="這個主項目底下還有子項目，請先刪除子項目"
            )

        # 引用此分類的商品的 category_id 會自動清空 ——
        # 因為 DDL 裡 inventory.category_id 是
        #   REFERENCES product_categories(id) ON DELETE SET NULL
        # 所以刪除分類時，商品不會變成孤兒，只會變成「未分類」。
        #
        # ⚠ 不要手動寫 sb.update("inventory", {"category_id": None}, ...)
        #   update() 會過濾掉 None 的值（`if v is not None`），什麼都不會改。

        row = sb.delete("product_categories", filters={"id": cid})
        if not row:
            raise HTTPException(status_code=404, detail="分類不存在")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"刪除分類失敗: {e}")
