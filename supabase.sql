-- 生活操练点名：资料库设置
-- 在 Supabase 后台 → SQL Editor → New query，整段贴上，按 Run。重复执行也不会出错。

-- 1. 资料表 -------------------------------------------------------------
create table if not exists public.groups (
  id      text primary key,
  name    text not null,
  gender  text not null check (gender in ('brother','sister')),
  sort    int  not null default 0,
  members jsonb not null default '[]'::jsonb
);

-- 一行 = 某人某周做到某一项（有这行就是打勾）
create table if not exists public.marks (
  week_id   date not null,           -- 那一周的周一日期（一周 = 周一到周日）
  member_id text not null,
  item      text not null check (item in ('zr','xp','cx','smdj','dj','slsb','smgz','cq','dg','tf')),
  created_at timestamptz not null default now(),
  primary key (week_id, member_id, item)
);

create table if not exists public.notes (
  week_id   date not null,
  member_id text not null,
  text      text not null default '' check (char_length(text) <= 500),
  updated_at timestamptz not null default now(),
  primary key (week_id, member_id)
);

-- 2. 权限：完全开放（不用密码，知道网址的人都能看和勾选） -----------------
grant select, update on public.groups to anon, authenticated;
grant select, insert, delete on public.marks to anon, authenticated;
grant select, insert, update, delete on public.notes to anon, authenticated;

alter table public.groups enable row level security;
alter table public.marks  enable row level security;
alter table public.notes  enable row level security;

drop policy if exists "groups read"   on public.groups;
drop policy if exists "groups update" on public.groups;
create policy "groups read"   on public.groups for select to anon, authenticated using (true);
create policy "groups update" on public.groups for update to anon, authenticated using (true) with check (true);

drop policy if exists "marks read"   on public.marks;
drop policy if exists "marks insert" on public.marks;
drop policy if exists "marks delete" on public.marks;
create policy "marks read"   on public.marks for select to anon, authenticated using (true);
create policy "marks insert" on public.marks for insert to anon, authenticated with check (true);
create policy "marks delete" on public.marks for delete to anon, authenticated using (true);

drop policy if exists "notes read"   on public.notes;
drop policy if exists "notes insert" on public.notes;
drop policy if exists "notes update" on public.notes;
drop policy if exists "notes delete" on public.notes;
create policy "notes read"   on public.notes for select to anon, authenticated using (true);
create policy "notes insert" on public.notes for insert to anon, authenticated with check (true);
create policy "notes update" on public.notes for update to anon, authenticated using (true) with check (true);
create policy "notes delete" on public.notes for delete to anon, authenticated using (true);

-- 3. 即时同步（别人勾选时，你的画面会自动更新） ---------------------------
alter table public.marks replica identity full;
alter table public.notes replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.groups; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.marks;  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.notes;  exception when duplicate_object then null; end;
end $$;

-- 4. 名单 ---------------------------------------------------------------
insert into public.groups (id, name, gender, sort, members) values
('b1','第一组弟兄','brother',1,'[
  {"id":"b1m01","name":"谭克毅"},{"id":"b1m02","name":"林迦勒"},{"id":"b1m03","name":"周富鑫"},
  {"id":"b1m04","name":"张宏励"},{"id":"b1m05","name":"劉景家"},{"id":"b1m06","name":"林孔強"},
  {"id":"b1m07","name":"李孝恩"}]'),
('b2','第二组弟兄','brother',2,'[
  {"id":"b2m01","name":"林大卫"},{"id":"b2m02","name":"谢传川"},{"id":"b2m03","name":"劉紹哲"},
  {"id":"b2m04","name":"周富磊"},{"id":"b2m05","name":"楊智宇"},{"id":"b2m06","name":"劉文沦"}]'),
('b3','第三组弟兄','brother',3,'[
  {"id":"b3m01","name":"梁星伟"},{"id":"b3m02","name":"林以诺"},{"id":"b3m03","name":"鄭鴻富"},
  {"id":"b3m04","name":"譚恩聖"},{"id":"b3m05","name":"張宏謙"},{"id":"b3m06","name":"黃依峰"},
  {"id":"b3m07","name":"姚和兴"}]'),
('s1','第一组姊妹','sister',4,'[
  {"id":"s1m01","name":"黄瑀嫣"},{"id":"s1m02","name":"张家宜"},{"id":"s1m03","name":"郑微妮"},
  {"id":"s1m04","name":"陈妙姿"},{"id":"s1m05","name":"Angel"},{"id":"s1m06","name":"Esther"},
  {"id":"s1m07","name":"萧紫伊"},{"id":"s1m08","name":"劉祖儿"}]'),
('s2','第二组姊妹','sister',5,'[
  {"id":"s2m01","name":"莉荔"},{"id":"s2m02","name":"忆欣"},{"id":"s2m03","name":"钰祺"},
  {"id":"s2m04","name":"可芯"},{"id":"s2m05","name":"以埴"},{"id":"s2m06","name":"惠清"},
  {"id":"s2m07","name":"佳美"}]')
on conflict (id) do nothing;
