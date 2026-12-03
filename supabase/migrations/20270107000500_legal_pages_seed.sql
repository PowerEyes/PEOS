-- Public legal pages required by the PRD (W23 Shipping, W25 Warranty, W27 Prescription disclaimer).
-- Neutral template wording — each shop edits it in Website Studio and must have it reviewed by its own counsel.
create or replace function public.seed_legal_pages(p_org uuid) returns void language plpgsql security definer set search_path = public as $fn$
begin
  insert into site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order, is_system)
  select p_org, v.slug, 'page', v.title, v.subtitle, v.body::jsonb, false, v.ord, true from (values
    ('shipping', 'Shipping & Delivery', 'How and when your order reaches you', $j${"sections":[
      {"icon":"🏬","heading":"Store pickup","body":"Choose pickup at checkout and we will notify you when your order has passed quality checks and is ready. Please bring your order number and a photo ID."},
      {"icon":"🚚","heading":"Home delivery","body":"Delivery is available only to the pin codes shown at checkout. Delivery charges, if any, are shown before you pay. Spectacles made to your prescription take longer than ready-to-ship items; the estimated date is shown on your order."},
      {"icon":"📦","heading":"Receiving your order","body":"Please check the package on delivery. Report any damage within 48 hours with photos so we can arrange a replacement."},
      {"icon":"🔒","heading":"Release conditions","body":"Prescription eyewear is released only after quality check, full payment and handover sign-off."}]}$j$, 95),
    ('warranty', 'Warranty', 'What is covered and how to claim', $j${"sections":[
      {"icon":"🛡️","heading":"What is covered","body":"Manufacturing defects in frames and lenses for the period stated on your invoice. Cover starts on the date your eyewear is handed over."},
      {"icon":"⚠️","heading":"What is not covered","items":["Accidental damage, scratches and loss","Damage from misuse, heat or chemicals","Normal wear of nose pads, coatings and finishes","Products altered or repaired elsewhere"]},
      {"icon":"📝","heading":"How to claim","body":"Visit any branch with your invoice, or raise a repair request from your account. We will inspect the item and confirm cover before any work is done."}]}$j$, 96),
    ('prescription-disclaimer', 'Prescription Disclaimer', 'Important information about prescriptions and online orders', $j${"sections":[
      {"icon":"👁️","heading":"Prescriptions are verified by an optometrist","body":"A prescription you type or upload is treated as a draft. An optometrist must verify it before we make lenses. We may contact you if something is unclear or looks unusual."},
      {"icon":"🤖","heading":"Automatic reading of uploaded prescriptions","body":"If you choose to upload a photo, the image may be read by an automated service run by a third-party provider to pre-fill values. This only happens with your explicit consent, the reading is never treated as verified, and you can enter values manually instead."},
      {"icon":"⚕️","heading":"Not medical advice","body":"Information on this website, including any vision check, is for general guidance only and does not replace an eye examination. If you have pain, sudden vision changes or an eye injury, seek medical care immediately."},
      {"icon":"⏳","heading":"Validity","body":"We may ask for a recent eye test before making lenses if your prescription is old, or for contact lenses, which need a fitting."}]}$j$, 97)
  ) as v(slug, title, subtitle, body, ord)
  on conflict (org_id, slug) do nothing;
end $fn$;
revoke execute on function public.seed_legal_pages(uuid) from public, anon, authenticated;

create or replace function public.trg_org_seed_legal() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.seed_legal_pages(new.id); return new; end $$;
drop trigger if exists trg_org_seed_legal on organizations;
create trigger trg_org_seed_legal after insert on organizations for each row execute function public.trg_org_seed_legal();

select public.seed_legal_pages(id) from organizations;
