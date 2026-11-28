BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

INSERT INTO auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
VALUES (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-4111-8111-111111111111',
  'authenticated',
  'authenticated',
  'demo@jwl.test',
  crypt('JWL-Demo-2026!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"JWL Demo Staff"}'::jsonb,
  now(),
  now()
)
ON CONFLICT (id) DO UPDATE
SET email = EXCLUDED.email,
    encrypted_password = EXCLUDED.encrypted_password,
    email_confirmed_at = EXCLUDED.email_confirmed_at,
    raw_app_meta_data = EXCLUDED.raw_app_meta_data,
    raw_user_meta_data = EXCLUDED.raw_user_meta_data,
    updated_at = EXCLUDED.updated_at;

INSERT INTO auth.identities (
  provider_id,
  user_id,
  identity_data,
  provider,
  created_at,
  updated_at
)
VALUES (
  '11111111-1111-4111-8111-111111111111',
  '11111111-1111-4111-8111-111111111111',
  '{"sub":"11111111-1111-4111-8111-111111111111","email":"demo@jwl.test","email_verified":true}'::jsonb,
  'email',
  now(),
  now()
)
ON CONFLICT (provider_id, provider) DO UPDATE
SET identity_data = EXCLUDED.identity_data,
    updated_at = EXCLUDED.updated_at;

INSERT INTO public.profiles (id, role_id, full_name)
SELECT auth_user.id, role.id, 'JWL Demo Staff'
FROM auth.users AS auth_user
CROSS JOIN public.roles AS role
WHERE auth_user.id = '11111111-1111-4111-8111-111111111111'
  AND role.name = 'STAFF'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    full_name = EXCLUDED.full_name,
    updated_at = now();

INSERT INTO public.departments (id, code, name, description)
VALUES (
  '22222222-2222-4222-8222-222222222222',
  'demo-admin',
  'Demo Administration',
  'Local-only sample department.'
)
ON CONFLICT (id) DO UPDATE
SET code = EXCLUDED.code,
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    updated_at = now();

INSERT INTO public.centres (id, code, name, timezone)
VALUES (
  '33333333-3333-4333-8333-333333333333',
  'demo-centre',
  'JWL Demo Centre',
  'Africa/Kigali'
)
ON CONFLICT (id) DO UPDATE
SET code = EXCLUDED.code,
    name = EXCLUDED.name,
    timezone = EXCLUDED.timezone,
    updated_at = now();

INSERT INTO public.staff (
  id,
  profile_id,
  employee_number,
  department_id,
  centre_id,
  job_title
)
VALUES (
  '44444444-4444-4444-8444-444444444444',
  '11111111-1111-4111-8111-111111111111',
  'JWL-DEMO-001',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  'Demo Staff Member'
)
ON CONFLICT (id) DO UPDATE
SET profile_id = EXCLUDED.profile_id,
    employee_number = EXCLUDED.employee_number,
    department_id = EXCLUDED.department_id,
    centre_id = EXCLUDED.centre_id,
    job_title = EXCLUDED.job_title,
    employment_status = 'active',
    updated_at = now();

COMMIT;
