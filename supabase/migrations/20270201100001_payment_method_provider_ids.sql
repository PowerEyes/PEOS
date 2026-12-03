-- Resolve provider identifiers for a vaulted method so the website can delete
-- the token at Razorpay before removing the local row. Service role only.

create or replace function public.billing_get_payment_method_provider_ids(
  p_org_id uuid,
  p_method_id uuid
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
           'provider_customer_id', provider_customer_id,
           'provider_token_id', provider_token_id
         )
    into v_result
    from public.vaulted_payment_methods
   where id = p_method_id and org_id = p_org_id;
  return coalesce(v_result, '{}'::jsonb);
end $$;

revoke all on function public.billing_get_payment_method_provider_ids(uuid, uuid) from public, anon, authenticated;
grant execute on function public.billing_get_payment_method_provider_ids(uuid, uuid) to service_role;

comment on function public.billing_get_payment_method_provider_ids(uuid, uuid) is 'Returns provider token identifiers to the service-role website only.';
