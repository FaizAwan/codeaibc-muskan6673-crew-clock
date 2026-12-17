# CrewClock — Smart Attendance & Payroll

A shared team web app for crew attendance and monthly payroll, built with plain
HTML/CSS/JavaScript and Supabase (PostgreSQL + Auth + Row Level Security).
2–3 team members can log in from different devices and see the same synced data.

## Files

- `index.html` — app shell (login + dashboard tabs)
- `css/style.css` — design system and responsive layout
- `js/config.js` — **your Supabase URL + publishable (anon) key**
- `js/supabase.js` — shared Supabase client wrapper
- `js/util.js` — toasts, confirm dialog, money/date/CSV helpers
- `js/app.js` — auth, logout, tab routing
- `js/pages/crew.js` — employees: add/edit/deactivate, search, category filter, pagination
- `js/pages/today.js` — daily attendance: photo proof, headcount, fast marking, upsert saves
- `js/pages/records.js` — monthly per-employee summary + day-by-day detail, CSV export
- `js/pages/payroll.js` — payroll generation, deductions, verify/paid, CSV + printable sheet
- `schema.sql` — the Supabase tables, indexes and RLS policies (already run)

## Setup

1. Make sure `schema.sql` has been run once in Supabase → SQL Editor.
2. In Supabase → Authentication → Providers, disable public sign-up.
3. In Supabase → Authentication → Users, create your 2–3 team accounts.
4. Open `js/config.js` and paste your **Project URL** and **publishable (anon) key**
   (Settings → API). Never put the service-role/secret key in the front end.
5. Open `index.html` (or publish the project) and sign in with a team account.

## How the app works

- **Crew**: employees are entered once at appointment time; deactivating hides
  them from attendance but keeps history. Search + category filter + pagination
  keep 300+ employees fast.
- **Today**: pick a date, upload/attach a group photo (compressed in the browser),
  record headcount, then mark Present / Absent / Half day / Leave with big tap
  targets, per-person overtime hours, "Mark all shown as Present", and upsert
  saves on `(employee_id, date)` — saving twice never duplicates.
- **Records**: filter by month/year, see per-employee totals, click a name for
  the day-by-day list, export CSV.
- **Payroll**: generate a run from attendance (monthly salary pro-rated on days
  worked ÷ days in month; daily wage × days worked; half day = 0.5; overtime
  hours × rate), edit deductions, verify, then confirm and mark paid (locked).
  Export CSV or print the salary sheet.

## Security notes

- All data access goes through Supabase RLS: only signed-in `authenticated`
  users can read/write.
- Only the publishable anon key is used in the browser.