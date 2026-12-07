# Supabase 資料庫建置與交接說明

## 1. 執行初始 Migration（建表＋RLS＋管理員白名單＋Storage）
1. 登入 Supabase Dashboard，進入 `all-smiling` 專案。
2. 點左側選單 **SQL Editor** → **New query**。
3. 完整貼上 `migrations/20261207_0001_init_schema.sql` 並點擊 **Run**。

## 2. 將阿棠加入管理員白名單（必要！）
Migration 跑完後，在 SQL Editor 執行以下指令（把 Email 換成阿棠在 Authentication → Users 建的後台登入信箱，**請全部小寫**）：

```sql
INSERT INTO public.admin_users (email, display_name)
VALUES ('atang-admin@example.com', '阿棠（粒沙）')
ON CONFLICT (email) DO NOTHING;
```

## 3. 上線前必確認的資安檢查
- [ ] **移除開發測試管理員帳號**：上線交接前，從 Supabase **Authentication → Users** 刪除阿孟測試帳號（`mengru0503@gmail.com`），並於 SQL Editor 執行 `DELETE FROM public.admin_users WHERE email = 'mengru0503@gmail.com';`（僅保留阿棠帳號）。
- [ ] **Authentication → Sign In / Providers**：確認 `Allow new users to sign up` 為 **OFF（已關閉公開註冊）**。
- [ ] **Table Editor**：確認 `admin_users`、`store_settings`、`products`、`orders`、`order_items` 五張表的 **RLS 皆為 Enabled**。
- [ ] **Storage**：確認 `product-images` bucket 已建立且為 Public read、僅管理員白名單可寫入。
- [ ] **API Keys**：`NEXT_PUBLIC_SUPABASE_URL` 與 `NEXT_PUBLIC_SUPABASE_ANON_KEY` 放公開環境變數；`SUPABASE_SERVICE_ROLE_KEY` 僅放 `.env.local` 與 Vercel 伺服器端環境變數（絕不加 `NEXT_PUBLIC_`）。
