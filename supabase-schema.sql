-- Chạy script này trong SQL Editor của Supabase để bật đồng bộ Cloud (PC <-> Điện thoại) & tự xóa sau 7 ngày

-- 1. Bảng lưu bộ đáp án
create table if not exists public.answer_keys (
  id text primary key,
  name text not null,
  exam_code text default '',
  part1 jsonb not null,
  part2 jsonb not null,
  part3 jsonb not null,
  created_at timestamptz not null default now()
);

-- 2. Bảng lưu bài đã chấm (hết hạn sau 7 ngày)
create table if not exists public.graded_papers (
  id text primary key,
  session_id text not null,
  class_name text not null,
  exam_date text not null,
  answer_key_id text not null,
  answer_key_name text not null,
  student_name text not null,
  exam_code text default '',
  image_url text not null,
  original_image_url text,
  sheet_column text,
  sheet_sync_status text,
  sheet_sync_message text,
  extraction jsonb not null,
  grade jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

-- Bổ sung cột mới nếu bảng đã tồn tại từ bản trước
alter table public.graded_papers add column if not exists original_image_url text;
alter table public.graded_papers add column if not exists sheet_column text;
alter table public.graded_papers add column if not exists sheet_sync_status text;
alter table public.graded_papers add column if not exists sheet_sync_message text;

create index if not exists idx_graded_papers_expires_at on public.graded_papers (expires_at);
create index if not exists idx_graded_papers_class_date on public.graded_papers (class_name, exam_date);

-- 3. Bảng cấu hình dùng chung giữa PC & Điện thoại (VD: link Google Sheet Webhook)
create table if not exists public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- 4. Bật RLS (cho phép app đọc/ghi bằng anon key - phù hợp app giáo viên nội bộ)
alter table public.answer_keys enable row level security;
alter table public.graded_papers enable row level security;
alter table public.app_config enable row level security;

drop policy if exists "Allow all on answer_keys" on public.answer_keys;
create policy "Allow all on answer_keys" on public.answer_keys
  for all using (true) with check (true);

drop policy if exists "Allow all on graded_papers" on public.graded_papers;
create policy "Allow all on graded_papers" on public.graded_papers
  for all using (true) with check (true);

drop policy if exists "Allow all on app_config" on public.app_config;
create policy "Allow all on app_config" on public.app_config
  for all using (true) with check (true);

-- 5. Bucket lưu ảnh bài thi
insert into storage.buckets (id, name, public)
values ('exam-sheets', 'exam-sheets', true)
on conflict (id) do nothing;

drop policy if exists "Public read exam-sheets" on storage.objects;
create policy "Public read exam-sheets" on storage.objects
  for select using (bucket_id = 'exam-sheets');

drop policy if exists "Allow upload exam-sheets" on storage.objects;
create policy "Allow upload exam-sheets" on storage.objects
  for insert with check (bucket_id = 'exam-sheets');

drop policy if exists "Allow update exam-sheets" on storage.objects;
create policy "Allow update exam-sheets" on storage.objects
  for update using (bucket_id = 'exam-sheets');

drop policy if exists "Allow delete exam-sheets" on storage.objects;
create policy "Allow delete exam-sheets" on storage.objects
  for delete using (bucket_id = 'exam-sheets');

-- 6. Hàm dọn bài quá 7 ngày
create or replace function public.cleanup_expired_papers()
returns void language sql as $$
  delete from public.graded_papers where expires_at < now();
$$;
