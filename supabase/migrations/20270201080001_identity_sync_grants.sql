-- Trigger functions do not need EXECUTE for tenant roles. Keep the new
-- membership-sync definer functions callable only by the definer/service role,
-- matching the rest of the privileged RPC surface.
revoke all on function public.sync_profile_to_membership() from public, anon, authenticated;
revoke all on function public.sync_membership_to_profile() from public, anon, authenticated;
grant execute on function public.sync_profile_to_membership() to service_role;
grant execute on function public.sync_membership_to_profile() to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.sync_profile_to_membership()'::regprocedure, 'execute')
     or has_function_privilege('authenticated', 'public.sync_profile_to_membership()'::regprocedure, 'execute')
     or has_function_privilege('anon', 'public.sync_membership_to_profile()'::regprocedure, 'execute')
     or has_function_privilege('authenticated', 'public.sync_membership_to_profile()'::regprocedure, 'execute') then
    raise exception 'FAIL: membership sync trigger functions are tenant-callable';
  end if;
end $$;
