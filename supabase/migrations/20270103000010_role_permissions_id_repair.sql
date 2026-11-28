-- Forward repair for role_permissions.id drift (BUG-001).
--
-- The restored production table kept its original identity key
-- (org_id, role_key, permission), but trg_roleperm_audit reads NEW.id. This
-- migration guarantees a non-null, populated, unique surrogate id without
-- assuming which layout is live:
--   * add/backfill id when missing;
--   * promote id to the primary key only when the table has no primary key;
--   * otherwise add a UNIQUE(id) constraint while leaving the RBAC identity
--     key untouched (several permission rows legitimately share one role);
--   * only for a single-row-per-role schema with no permission column, add
--     UNIQUE(org_id, role_key) when the existing rows allow it.
-- Duplicate surrogate ids are regenerated before uniqueness is enforced.

do $$
declare
  v_has_id boolean;
  v_has_permission boolean;
  v_id_attnum smallint;
  v_org_attnum smallint;
  v_role_attnum smallint;
  v_has_pk boolean;
  v_pk_is_id boolean;
  v_id_unique boolean;
  v_role_unique boolean;
  v_dupes integer;
begin
  if to_regclass('public.role_permissions') is null then
    raise notice 'role_permissions repair skipped: table is absent';
  else
    select
      exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'role_permissions'
           and column_name = 'id'
      ),
      exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'role_permissions'
           and column_name = 'permission'
      )
    into v_has_id, v_has_permission;

    if not v_has_id then
      alter table public.role_permissions
        add column id uuid not null default gen_random_uuid();
    end if;

    alter table public.role_permissions
      alter column id set default gen_random_uuid();
    update public.role_permissions set id = gen_random_uuid() where id is null;

    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'role_permissions'
         and column_name = 'id' and is_nullable = 'YES'
    ) then
      alter table public.role_permissions alter column id set not null;
    end if;

    update public.role_permissions rp
       set id = gen_random_uuid()
      from (
        select ctid, row_number() over (partition by id order by ctid) as rn
          from public.role_permissions
         where id is not null
      ) d
     where rp.ctid = d.ctid
       and d.rn > 1;

    select a.attnum into v_id_attnum
      from pg_attribute a
     where a.attrelid = 'public.role_permissions'::regclass
       and a.attname = 'id'
       and not a.attisdropped;

    select
      exists (
        select 1 from pg_constraint
         where conrelid = 'public.role_permissions'::regclass
           and contype = 'p'
      ),
      exists (
        select 1 from pg_constraint c
         where c.conrelid = 'public.role_permissions'::regclass
           and c.contype = 'p'
           and c.conkey = array[v_id_attnum]::smallint[]
      )
    into v_has_pk, v_pk_is_id;

    if not v_has_pk then
      alter table public.role_permissions
        add constraint role_permissions_id_pkey primary key (id);
    else
      select exists (
        select 1 from pg_constraint
         where conrelid = 'public.role_permissions'::regclass
           and contype in ('u', 'p')
           and conkey = array[v_id_attnum]::smallint[]
      ) into v_id_unique;

      if not v_id_unique then
        select count(*) into v_dupes
          from (
            select id from public.role_permissions group by id having count(*) > 1
          ) d;
        if v_dupes = 0 then
          alter table public.role_permissions
            add constraint role_permissions_id_uq unique (id);
        else
          raise notice 'role_permissions.id uniqueness skipped: duplicate ids remain';
        end if;
      end if;
    end if;

    -- The composite/PKEY layout is authoritative when permission exists.
    -- Only a genuinely one-row-per-role table may take the org+role key.
    if not v_has_permission then
      select a.attnum into v_org_attnum
        from pg_attribute a
       where a.attrelid = 'public.role_permissions'::regclass
         and a.attname = 'org_id' and not a.attisdropped;
      select a.attnum into v_role_attnum
        from pg_attribute a
       where a.attrelid = 'public.role_permissions'::regclass
         and a.attname = 'role_key' and not a.attisdropped;

      if v_org_attnum is not null and v_role_attnum is not null then
        select exists (
          select 1 from pg_constraint
           where conrelid = 'public.role_permissions'::regclass
             and contype in ('u', 'p')
             and conkey = array[v_org_attnum, v_role_attnum]::smallint[]
        ) into v_role_unique;

        if not v_role_unique then
          select count(*) into v_dupes
            from (
              select org_id, role_key
                from public.role_permissions
               group by org_id, role_key
              having count(*) > 1
            ) d;
          if v_dupes = 0 then
            alter table public.role_permissions
              add constraint role_permissions_org_role_uq unique (org_id, role_key);
          else
            raise notice 'role_permissions org+role uniqueness skipped: duplicate rows exist';
          end if;
        end if;
      end if;
    end if;

    comment on column public.role_permissions.id is
      'Surrogate key used by audit_row(); kept unique even when RBAC identity remains (org_id, role_key, permission).';
  end if;
end $$;
