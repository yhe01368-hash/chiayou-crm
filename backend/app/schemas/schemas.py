from pydantic import BaseModel, field_validator
from typing import Optional, List, Union
from datetime import datetime, date
from uuid import UUID
from decimal import Decimal
from enum import Enum

# ===== Utility Types =====
StrInt = Union[str, int]  # 接受字串或整數（如統編 tax_id）

# ===== Enums =====
class RepairStatusEnum(str, Enum):
    pending = "pending"
    processing = "processing"
    completed = "completed"
    cancelled = "cancelled"

class ShipmentStatusEnum(str, Enum):
    draft = "draft"
    completed = "completed"
    cancelled = "cancelled"

# ===== Customer =====
class CustomerBase(BaseModel):
    name: str
    phone: str
    phone2: Optional[str] = None
    tax_id: Optional[StrInt] = None
    address: Optional[str] = None
    email: Optional[str] = None
    contact_person: Optional[str] = None
    fax: Optional[str] = None
    note: Optional[str] = None

    @field_validator("tax_id", mode="before")
    @classmethod
    def tax_id_int_to_str(cls, v):
        return str(v) if isinstance(v, int) else v

    @field_validator("phone", "phone2", "fax", mode="before")
    @classmethod
    def phone_int_to_str(cls, v):
        """電話 / 傳真欄位可能是純數字字串被誤轉成 int（例如大陸手機號 13361730638）。

        純數字字串是合法的電話格式，所以要保留前導 0（例如 0422911314），
        這裡不能用 str(int) 轉換（會把 0422911314 變成 422911314）。
        """
        return str(v) if isinstance(v, int) else v

class CustomerCreate(CustomerBase):
    pass

class CustomerUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    phone2: Optional[str] = None
    tax_id: Optional[str] = None
    address: Optional[str] = None
    email: Optional[str] = None
    contact_person: Optional[str] = None
    fax: Optional[str] = None
    note: Optional[str] = None

class CustomerResponse(CustomerBase):
    id: UUID
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

# ===== Repair =====
class RepairBase(BaseModel):
    customer_id: UUID
    device_type: str
    device_brand: Optional[StrInt] = None
    device_model: Optional[StrInt] = None
    serial_number: Optional[StrInt] = None
    problem: str
    status: RepairStatusEnum = RepairStatusEnum.pending
    repair_detail: Optional[StrInt] = None
    cost: Optional[Decimal] = None
    completed_at: Optional[datetime] = None
    parts_used: Optional[List[dict]] = None  # [{product_id, quantity}]

    @field_validator("device_brand", "device_model", "serial_number", "repair_detail", mode="before")
    @classmethod
    def str_int_to_str(cls, v):
        return str(v) if isinstance(v, int) else v

class RepairCreate(RepairBase):
    pass

class RepairUpdate(BaseModel):
    customer_id: Optional[UUID] = None
    device_type: Optional[str] = None
    device_brand: Optional[str] = None
    device_model: Optional[str] = None
    serial_number: Optional[str] = None
    problem: Optional[str] = None
    status: Optional[RepairStatusEnum] = None
    repair_detail: Optional[str] = None
    cost: Optional[Decimal] = None
    completed_at: Optional[datetime] = None
    parts_used: Optional[List[dict]] = None

class RepairResponse(RepairBase):
    id: UUID
    created_at: datetime
    updated_at: datetime
    customer: Optional[CustomerResponse] = None

    class Config:
        from_attributes = True

class RepairStatusUpdate(BaseModel):
    status: RepairStatusEnum

# ===== Product Categories（主項目 / 子項目）=====
class ProductCategoryBase(BaseModel):
    name: str
    parent_id: Optional[UUID] = None
    sort_order: int = 0

class ProductCategoryCreate(ProductCategoryBase):
    pass

class ProductCategoryUpdate(BaseModel):
    name: Optional[str] = None
    parent_id: Optional[UUID] = None
    sort_order: Optional[int] = None

class ProductCategoryResponse(ProductCategoryBase):
    id: UUID
    is_main: bool = False
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True

# ===== Inventory =====
class InventoryBase(BaseModel):
    product_code: str
    product_name: str
    category: str
    quantity: int = 0
    unit: str = "個"
    cost_price: Optional[Decimal] = None
    selling_price: Decimal
    supplier: Optional[str] = None
    min_stock: int = 5
    note: Optional[str] = None
    # 新增：對應 product_categories.id（可為 None = 未分類）
    category_id: Optional[UUID] = None

class InventoryCreate(InventoryBase):
    pass

class InventoryUpdate(BaseModel):
    product_code: Optional[str] = None
    product_name: Optional[str] = None
    category: Optional[str] = None
    quantity: Optional[int] = None
    unit: Optional[str] = None
    cost_price: Optional[Decimal] = None
    selling_price: Optional[Decimal] = None
    supplier: Optional[str] = None
    min_stock: Optional[int] = None
    note: Optional[str] = None
    category_id: Optional[UUID] = None

class InventoryResponse(InventoryBase):
    id: UUID
    created_at: datetime
    updated_at: datetime
    is_low_stock: bool = False
    # 分類名稱（由後端從 category_id 對照出來）
    category_main: Optional[str] = None
    category_sub: Optional[str] = None
    category_label: str = ""

    class Config:
        from_attributes = True

class StockAdjust(BaseModel):
    quantity: int  # positive for add, negative for reduce

# ===== Shipment =====
class ShipmentItemBase(BaseModel):
    product_id: UUID
    quantity: int

class ShipmentItemCreate(ShipmentItemBase):
    pass

class ShipmentItemResponse(BaseModel):
    id: UUID
    product_id: UUID
    product_name: str
    quantity: int
    unit_price: Decimal
    subtotal: Decimal

    class Config:
        from_attributes = True

class ShipmentBase(BaseModel):
    customer_id: UUID
    shipment_date: Optional[date] = None
    tax_included: Optional[bool] = True
    status: ShipmentStatusEnum = ShipmentStatusEnum.draft
    note: Optional[str] = None

class ShipmentCreate(BaseModel):
    customer_id: UUID
    shipment_date: Optional[date] = None
    items: List[ShipmentItemCreate]
    tax_included: Optional[bool] = True
    note: Optional[str] = None

class ShipmentUpdate(BaseModel):
    shipment_date: Optional[date] = None
    status: Optional[ShipmentStatusEnum] = None
    note: Optional[str] = None
    items: Optional[List[ShipmentItemCreate]] = None
    tax_included: Optional[bool] = None

class ShipmentResponse(ShipmentBase):
    id: UUID
    shipment_number: str
    total_amount: Decimal
    created_at: datetime
    updated_at: datetime
    items: List[ShipmentItemResponse] = []
    customer: Optional[CustomerResponse] = None

    class Config:
        from_attributes = True

# ===== Repair Log =====
class RepairLogBase(BaseModel):
    repair_id: Optional[UUID] = None
    customer_id: Optional[UUID] = None
    customer_name: Optional[str] = None
    device_info: Optional[str] = None
    log_date: Optional[date] = None
    title: Optional[str] = None
    problem: Optional[str] = None
    process: Optional[str] = None
    note: Optional[str] = None

class RepairLogCreate(RepairLogBase):
    pass

class RepairLogUpdate(BaseModel):
    customer_id: Optional[UUID] = None
    customer_name: Optional[str] = None
    device_info: Optional[str] = None
    log_date: Optional[date] = None
    title: Optional[str] = None
    problem: Optional[str] = None
    process: Optional[str] = None
    note: Optional[str] = None

class RepairLogResponse(RepairLogBase):
    id: UUID
    created_by: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

# ===== Dashboard =====
class DashboardResponse(BaseModel):
    pending_repairs: int
    low_stock_items: int
    monthly_revenue: Decimal
    monthly_cost: Decimal
    monthly_profit: Decimal
    recent_shipments: List[ShipmentResponse]
