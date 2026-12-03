-- Platform session inventory. Service role only: the browser never reads
-- auth.sessions directly. No tenant or platform user rows are seeded.

create or replace function public.platform_list_auth_sessions()
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'id', s.id,
               'user_id', s.user_id,
               'email', pu.email,
               'platform_role', pu.platform_role,
               'created_at', s.created_at,
               'updated_at', s.updated_at,
               'not_after', s.not_after,
               'user_agent', s.user_agent,
               'ip', s.ip::text,
               'aal', s.aal::text,
               'tag', s.tag
             )
             order by s.created_at desc
           )
      from auth.sessions s
      join public.platform_users pu on pu.user_id = s.user_id
     where pu.is_active
       and s.not_after > now()
  ), '[]'::jsonb);
end $$;

create or replace function public.platform_revoke_auth_session(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_deleted integer;
begin
  select s.user_id into v_user_id
    from auth.sessions s
   where s.id = p_session_id;
  if v_user_id is null then
    raise exception 'Session not found';
  end if;
  if not exists (
    select 1 from public.platform_users
     where user_id = v_user_id and is_active
  ) then
    raise exception 'Session does not belong to an active platform user';
  end if;

  delete from auth.sessions where id = p_session_id;
  get diagnostics v_deleted := row_count;
  return v_deleted = 1;
end $$;

revoke all on function public.platform_list_auth_sessions() from public, anon, authenticated;
revoke all on function public.platform_revoke_auth_session(uuid) from public, anon, authenticated;
grant execute on function public.platform_list_auth_sessions() to service_role;
grant execute on function public.platform_revoke_auth_session(uuid) to service_role;

comment on function public.platform_list_auth_sessions() is 'Returns active Supabase Auth sessions belonging to platform staff.';
comment on function public.platform_revoke_auth_session(uuid) is 'Revokes one Supabase Auth session for an active platform staff member.';
