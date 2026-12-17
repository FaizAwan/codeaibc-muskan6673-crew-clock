-- CrewClock shared backend setup for Supabase
-- Run this once in Supabase Dashboard > SQL Editor.
-- Then disable public sign-ups and create only your 3 team users in
-- Authentication > Users, so only they can access this data.

create extension if not exists pgcrypto;

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'General',
  job_title text,
  phone text,
  salary_type text not null default 'monthly' check (salary_type in ('monthly', 'daily')),
  monthly_salary numeric not null default 0,
  daily_wage numeric not null default 0,
  overtime_rate numeric not null default 0,
  joining_date date,
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.attendance_days (
  date date primary key,
  photo_data text,
  headcount integer,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  date date not null,
  status text not null default 'present'
    check (status in ('present', 'absent', 'leave', 'half_day')),
  overtime_hours numeric not null default 0,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (employee_id, date)
);

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  month integer not null check (month between 1 and 12),
  year integer not null,
  status text not null default 'draft'
    check (status in ('draft', 'verified', 'paid')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (month, year)
);

create table if not exists public.payroll_lines (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  present_days numeric not null default 0,
  half_days numeric not null default 0,
  absent_days numeric not null default 0,
  leave_days numeric not null default 0,
  overtime_hours numeric not null default 0,
  base_amount numeric not null default 0,
  overtime_amount numeric not null default 0,
  deductions numeric not null default 0,
  net_amount numeric not null default 0,
  unique (payroll_run_id, employee_id)
);

create index if not exists employees_category_idx on public.employees(category);
create index if not exists attendance_records_date_idx on public.attendance_records(date);
create index if not exists attendance_records_employee_idx on public.attendance_records(employee_id);

alter table public.employees enable row level security;
alter table public.attendance_days enable row level security;
alter table public.attendance_records enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_lines enable row level security;

-- Only signed-in team members can read or write. Keep public sign-ups OFF
-- and create the 3 team accounts manually in Authentication > Users.
do $$
declare
  t text;
begin
  foreach t in array array[
    'employees', 'attendance_days', 'attendance_records',
    'payroll_runs', 'payroll_lines'
  ] loop
    execute format('drop policy if exists "team full access" on public.%I', t);
    execute format(
      'create policy "team full access" on public.%I
         for all to authenticated using (true) with check (true)', t
    );
  end loop;
end $$;