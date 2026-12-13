-- Chạy script này trong SQL Editor của Supabase để bật đồng bộ Cloud & tự xóa sau 7 ngày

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
  extraction jsonb not null,
  grade jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

create index if not exists idx_graded_papers_expires_at on public.graded_papers (expires_at);
create index if not exists idx_graded_papers_class_date on public.graded_papers (class_name, exam_date);

-- 3. Bật RLS (cho phép app đọc/ghi bằng anon key - phù hợp app giáo viên nội bộ)
alter table public.answer_keys enable row level security;
alter table public.graded_papers enable row level security;

create policy "Allow all on answer_keys" on public.answer_keys
  for all using (true) with check (true);

create policy "Allow all on graded_papers" on public.graded_papers
  for all using (true) with check (true);

-- 4. Bucket lưu ảnh bài thi
insert into storage.buckets (id, name, public)
values ('exam-sheets', 'exam-sheets', true)
on conflict (id) do nothing;

create policy "Public read exam-sheets" on storage.objects
  for select using (bucket_id = 'exam-sheets');

create policy "Allow upload exam-sheets" on storage.objects
  for insert with check (bucket_id = 'exam-sheets');

create policy "Allow delete exam-sheets" on storage.objects
  for delete using (bucket_id = 'exam-sheets');

-- 5. Hàm dọn bài quá 7 ngày (có thể gọi định kỳ bằng pg_cron nếu bật)
create or replace function public.cleanup_expired_papers()
returns void language sql as $$
  delete from public.graded_papers where expires_at < now();
$$;
