# Campus Lost & Found Core API

Core phục vụ Android qua REST v1 trên HTTPS. Dịch vụ phát hành dùng Render và Supabase hiện tại. [Runbook triển khai](render-staging.md) · [OpenAPI](../api/core/v1/openapi.yaml) · [Phạm vi bàn giao](scope.md)

```sh
npm ci --prefix apps/core
npm run build --prefix apps/core
```

Điểm khởi động [API](../../apps/core/src/api.ts) và [Worker](../../apps/core/src/worker.ts) dùng biến môi trường trên dịch vụ triển khai. Migration do `db/init-local.sql` áp theo thứ tự và ghi vào `schema_migrations`.
