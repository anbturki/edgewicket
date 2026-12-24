create table todos (
  id bigint generated always as identity primary key,
  owner text not null default current_setting('request.jwt.claims', true)::json ->> 'sub',
  title text not null
);
alter table todos enable row level security;
create policy "own rows" on todos to authenticated
  using (owner = current_setting('request.jwt.claims', true)::json ->> 'sub');
grant select, insert on todos to authenticated;
