# Database

```mermaid
erDiagram
  users ||--o{ loans : student_id
  users ||--o{ audit_logs : actor_user_id
  equipment ||--o{ loan_items : equipment_id
  loans ||--|{ loan_items : loan_id
```

UUID primary keys; UTC timestamptz; `Numeric(12,2)` prices. Check constraints enforce nonnegative stock, `reserved <= total`, positive loan line quantities and valid states. Inventory reserve/release uses conditional SQL updates in the same transaction as loan state and audit logging. Lock loans first and inventory in ascending UUID order.

Product mapping: `ProductID=id`, `ProductName=name`, `PathImage=image_path`, `ProductType=product_type`, `Quantity=quantity_total`, `Unit=unit`, `Price=price`, `Description=description`, `CreateDate=created_at`, `UpdateDate=updated_at`. `quantity_available` is computed from `total - reserved`; client cannot set reserved/available.

Alembic revisions are explicit, reversible migration files; no runtime `create_all`. Tests use a dedicated `*_test` database and truncate only there; they never clear the demo DB.
