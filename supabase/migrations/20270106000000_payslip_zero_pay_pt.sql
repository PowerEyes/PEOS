-- No professional tax on a month with no pay (gross 0): it was recorded on zero-pay payslips.
create or replace function public.payslip_calc(s public.salary_structures, p_days integer, p_paid numeric, p_other numeric)
returns table(basic numeric, hra numeric, other_allowance numeric, gross numeric, pf numeric, esi numeric, professional_tax numeric, net numeric)
language sql immutable as $$
  with f as (select least(greatest(p_paid, 0), p_days)::numeric / p_days as k),
  c as (select round(s.basic * k, 2) b, round(s.hra * k, 2) h, round(s.other_allowance * k, 2) o from f),
  t as (select b, h, o, b + h + o as g, round(b * s.pf_pct / 100, 2) as pf, round((b + h + o) * s.esi_pct / 100, 2) as esi,
               case when b + h + o > 0 then s.professional_tax else 0 end as pt from c)
  select b, h, o, g, pf, esi, pt, greatest(g - pf - esi - pt - coalesce(p_other, 0), 0) from t $$;
