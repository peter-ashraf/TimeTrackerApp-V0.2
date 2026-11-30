-- profiles.break_start_time: the user's break window start ("HH:MM").
-- The live column is TEXT (e.g. '13:30'); this is a no-op where it already exists.
-- The app normalizes "HH:MM:SS" values to "HH:MM" on load.
-- Legacy columns break_window_start / break_window_end are not read by the app.
alter table public.profiles add column if not exists break_start_time text default '13:00';
