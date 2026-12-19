-- Run once in the project's SQL Editor. No API role receives access.
begin;
create role fogguard_runtime login noinherit nobypassrls;
create schema fogguard;
revoke all on schema fogguard from public, anon, authenticated, service_role;
create table fogguard.records (
  uid text not null check (uid ~ '^sb#[0-9a-f]{24}#[0-9a-f-]{36}$'),
  id text not null check (id = 'profile' or id ~ '^j#[0-9a-f-]{36}$'),
  owner_id uuid generated always as (split_part(uid, '#', 3)::uuid) stored
    references auth.users(id) on delete cascade,
  body jsonb not null check (
    body ?& array['uid','id','version'] and body->>'uid' = uid and body->>'id' = id
    and (body->>'version')::int > 0
  ),
  primary key(uid,id)
);
create index records_owner on fogguard.records(owner_id);
revoke all on fogguard.records from public, anon, authenticated, service_role;
alter table fogguard.records enable row level security;
alter table fogguard.records force row level security;
create policy own_records on fogguard.records for all to fogguard_runtime
  using (uid = current_setting('fogguard.uid', true))
  with check (uid = current_setting('fogguard.uid', true));
grant usage on schema fogguard to fogguard_runtime;
grant select, insert, update(body), delete on fogguard.records to fogguard_runtime;
commit;
