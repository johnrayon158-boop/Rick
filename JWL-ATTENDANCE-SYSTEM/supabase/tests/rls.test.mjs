import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const ids = {
  admin: "10000000-0000-4000-8000-000000000001",
  hr: "10000000-0000-4000-8000-000000000002",
  manager: "10000000-0000-4000-8000-000000000003",
  staffA: "10000000-0000-4000-8000-000000000004",
  staffB: "10000000-0000-4000-8000-000000000005",
  centreA: "30000000-0000-4000-8000-000000000001",
  centreB: "30000000-0000-4000-8000-000000000002",
  department: "20000000-0000-4000-8000-000000000001",
  staffRecordA: "40000000-0000-4000-8000-000000000001",
  staffRecordB: "40000000-0000-4000-8000-000000000002",
  attendanceDayA: "50000000-0000-4000-8000-000000000001",
  attendanceDayB: "50000000-0000-4000-8000-000000000002",
};
const exposedTables = [
  "roles",
  "profiles",
  "staff",
  "departments",
  "centres",
  "work_schedules",
  "attendance_days",
  "attendance_events",
  "daily_access_codes",
  "attendance_corrections",
  "audit_logs",
  "system_settings",
  "notifications",
];
const permissionError =
  /permission denied|row-level security|violates row-level security|42501/i;

let database;
let correctionAId;
let correctionBId;
let staffCorrectionId;
let scheduleAId;
let notificationAId;
let notificationBId;

function stripPGliteUnsupportedScheduleExclusion(sql) {
  const extensionSql =
    "CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;";
  const exclusionConstraint =
    /,\s*CONSTRAINT work_schedules_no_overlapping_effective_periods[\s\S]*?\n\s*\);/;

  if (!sql.includes(extensionSql) || !exclusionConstraint.test(sql)) {
    throw new Error(
      "The initial migration no longer matches the PGlite btree_gist test fixture.",
    );
  }

  return sql
    .replace(extensionSql, "")
    .replace(exclusionConstraint, "\n);");
}

async function applyMigration(fileName) {
  const sql = await readFile(
    join(projectRoot, "supabase", "migrations", fileName),
    "utf8",
  );
  await database.exec(sql);
}

async function asRole(userId, databaseRole, action) {
  await database.query(
    "SELECT set_config('request.jwt.claim.sub', $1, false)",
    [userId],
  );
  await database.exec(`SET ROLE ${databaseRole}`);

  try {
    return await action();
  } finally {
    await database.exec("RESET ROLE");
  }
}

async function rowsAs(userId, databaseRole, sql, values = []) {
  return asRole(userId, databaseRole, async () => {
    const result = await database.query(sql, values);
    return result.rows;
  });
}

async function expectDenied(userId, databaseRole, action) {
  await assert.rejects(
    asRole(userId, databaseRole, action),
    permissionError,
  );
}

async function setupDatabase() {
  database = new PGlite();
  await database.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE SCHEMA extensions;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      instance_id uuid,
      aud text,
      role text,
      email text,
      encrypted_password text,
      email_confirmed_at timestamptz,
      phone text,
      raw_app_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE auth.identities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider_id text NOT NULL,
      user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
      identity_data jsonb NOT NULL,
      provider text NOT NULL,
      last_sign_in_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (provider_id, provider)
    );
    CREATE FUNCTION extensions.gen_salt(text)
    RETURNS text LANGUAGE sql IMMUTABLE
    AS $function$ SELECT 'fixture-salt'::text $function$;
    CREATE FUNCTION extensions.crypt(text, text)
    RETURNS text LANGUAGE sql IMMUTABLE
    AS $function$ SELECT 'fixture-hash'::text $function$;
    CREATE FUNCTION auth.uid()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $function$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $function$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    GRANT USAGE ON SCHEMA extensions TO anon, authenticated;
  `);

  const initialSchema = await readFile(
    join(
      projectRoot,
      "supabase",
      "migrations",
      "20261128104000_initial_attendance_schema.sql",
    ),
    "utf8",
  );
  await database.exec(
    stripPGliteUnsupportedScheduleExclusion(initialSchema),
  );
  await applyMigration("20261128105600_auth_role_names.sql");
  await applyMigration("20261128120000_role_based_access_control.sql");
  await applyMigration("20261128120000_role_based_access_control.sql");
  await applyMigration("20261128150000_staff_management.sql");
  await applyMigration("20261128150000_staff_management.sql");

  await database.query(
    `INSERT INTO auth.users (id, email) VALUES
      ($1, 'admin@example.invalid'),
      ($2, 'hr@example.invalid'),
      ($3, 'manager@example.invalid'),
      ($4, 'staff-a@example.invalid'),
      ($5, 'staff-b@example.invalid')`,
    [ids.admin, ids.hr, ids.manager, ids.staffA, ids.staffB],
  );
  await database.query(
    `UPDATE public.profiles AS profile
     SET role_id = role.id
     FROM public.roles AS role
     WHERE (profile.id = $1 AND role.name = 'SUPER_ADMIN')
        OR (profile.id = $2 AND role.name = 'HR_MANAGER')
        OR (profile.id = $3 AND role.name = 'CENTRE_MANAGER')`,
    [ids.admin, ids.hr, ids.manager],
  );
  await database.query(
    `INSERT INTO public.departments (id, code, name)
     VALUES ($1, 'ops', 'Operations')`,
    [ids.department],
  );
  await database.query(
    `INSERT INTO public.centres (id, code, name, manager_profile_id)
     VALUES ($1, 'north', 'North', $3), ($2, 'south', 'South', NULL)`,
    [ids.centreA, ids.centreB, ids.manager],
  );
  await database.query(
    `INSERT INTO public.staff
       (id, profile_id, employee_number, department_id, centre_id, job_title)
     VALUES
       ($1, $2, 'A-001', $3, $4, 'Officer'),
       ($5, $6, 'B-001', $3, $7, 'Officer')`,
    [
      ids.staffRecordA,
      ids.staffA,
      ids.department,
      ids.centreA,
      ids.staffRecordB,
      ids.staffB,
      ids.centreB,
    ],
  );
  const schedules = await database.query(
    `INSERT INTO public.work_schedules
       (staff_id, centre_id, day_of_week, start_time, end_time, effective_from)
     VALUES
       ($1, $2, extract(dow FROM current_date)::smallint, '09:00', '17:00', current_date),
       ($3, $4, extract(dow FROM current_date)::smallint, '09:00', '17:00', current_date)
     RETURNING id, staff_id`,
    [ids.staffRecordA, ids.centreA, ids.staffRecordB, ids.centreB],
  );
  scheduleAId = schedules.rows.find(
    (row) => row.staff_id === ids.staffRecordA,
  ).id;
  await database.query(
    `INSERT INTO public.attendance_days
       (id, staff_id, centre_id, work_date, schedule_id, status)
     VALUES ($1, $2, $3, current_date, $4, 'in_progress'),
            ($5, $6, $7, current_date - 1, NULL, 'review_required')`,
    [
      ids.attendanceDayA,
      ids.staffRecordA,
      ids.centreA,
      scheduleAId,
      ids.attendanceDayB,
      ids.staffRecordB,
      ids.centreB,
    ],
  );
  await database.query(
    `INSERT INTO public.attendance_events
       (attendance_day_id, staff_id, centre_id, event_type, occurred_at,
        source, recorded_by_profile_id)
     VALUES ($1, $2, $3, 'check_in', now() - interval '1 day',
             'correction', $4)`,
    [ids.attendanceDayB, ids.staffRecordB, ids.centreB, ids.staffB],
  );
  const corrections = await database.query(
    `INSERT INTO public.attendance_corrections
       (attendance_day_id, requested_by_staff_id, action,
        proposed_event_type, proposed_occurred_at, reason)
     VALUES ($1, $2, 'insert', 'check_in', now(), 'Missed check-in'),
            ($3, $4, 'insert', 'check_in', now(), 'Missed check-in')
     RETURNING id, requested_by_staff_id`,
    [
      ids.attendanceDayA,
      ids.staffRecordA,
      ids.attendanceDayB,
      ids.staffRecordB,
    ],
  );
  correctionAId = corrections.rows.find(
    (row) => row.requested_by_staff_id === ids.staffRecordA,
  ).id;
  correctionBId = corrections.rows.find(
    (row) => row.requested_by_staff_id === ids.staffRecordB,
  ).id;
  await database.query(
    `INSERT INTO public.daily_access_codes
       (centre_id, valid_on, code_hash, valid_from, expires_at)
     VALUES
       ($1, current_date,
        encode(sha256(convert_to('test-access-123', 'UTF8')), 'hex'),
        now() - interval '1 hour', now() + interval '1 hour'),
       ($2, current_date,
        encode(sha256(convert_to('other-access-123', 'UTF8')), 'hex'),
        now() - interval '1 hour', now() + interval '1 hour')`,
    [ids.centreA, ids.centreB],
  );
  await database.query(
    `INSERT INTO public.system_settings (setting_key, setting_value)
     VALUES ('attendance.test', '{"enabled":true}'::jsonb)`,
  );
  const notifications = await database.query(
    `INSERT INTO public.notifications
       (recipient_profile_id, category, title, body)
     VALUES ($1, 'test', 'Staff A', 'A notification'),
            ($2, 'test', 'Staff B', 'Another notification'),
            ($3, 'test', 'Manager', 'Manager notification')
     RETURNING id, recipient_profile_id`,
    [ids.staffA, ids.staffB, ids.manager],
  );
  notificationAId = notifications.rows.find(
    (row) => row.recipient_profile_id === ids.staffA,
  ).id;
  notificationBId = notifications.rows.find(
    (row) => row.recipient_profile_id === ids.staffB,
  ).id;
}

before(setupDatabase);
after(async () => {
  await database?.close();
});

test("staff management RPCs enforce roles, uniqueness, and auditing", async () => {
  await assert.rejects(
    asRole(ids.staffA, "authenticated", () =>
      database.query(
        `SELECT public.admin_save_staff_record(
          NULL, NULL, 'UNAUTHORIZED', $1, $2, 'Officer', 'Unauthorized Staff',
          NULL, 'active', current_date + 1, '[]'::jsonb
        )`,
        [ids.department, ids.centreA],
      ),
    ),
    (error) => error.code === "42501",
  );

  const profileId = "10000000-0000-4000-8000-000000000006";
  const duplicateProfileId = "10000000-0000-4000-8000-000000000007";
  const missingProfileId = "10000000-0000-4000-8000-000000000008";
  let staffId;

  try {
    await database.query(
      `INSERT INTO auth.users (id, email) VALUES
        ($1, 'staff-c@example.invalid'),
        ($2, 'staff-d@example.invalid'),
        ($3, 'missing-profile@example.invalid')`,
      [profileId, duplicateProfileId, missingProfileId],
    );
    await database.query(
      "DELETE FROM public.profiles WHERE id = $1",
      [missingProfileId],
    );

    await assert.rejects(
      asRole(missingProfileId, "authenticated", () =>
        database.query(
          `SELECT * FROM public.admin_search_staff(NULL, NULL, NULL, NULL, 1, 25)`,
        ),
      ),
      (error) => error.code === "42501",
    );
    await assert.rejects(
      asRole(missingProfileId, "authenticated", () =>
        database.query(
          `SELECT public.admin_save_staff_record(
            NULL, NULL, 'UNASSIGNED', $1, $2, 'Officer', 'Unassigned',
            NULL, 'active', current_date + 1,
            '[{"day_of_week":1,"start_time":"09:00","end_time":"17:00",
               "ends_next_day":false,"unpaid_break_minutes":30}]'::jsonb
          )`,
          [ids.department, ids.centreA],
        ),
      ),
      (error) => error.code === "42501",
    );

    const saveStaff = () =>
      asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT public.admin_save_staff_record(
            NULL, $1, $2, $3, $4, 'Officer', 'Staff C', NULL, 'active',
            current_date + 1, $5::jsonb
          ) AS id`,
          [
            profileId,
            "C-001",
            ids.department,
            ids.centreA,
            JSON.stringify([
              {
                day_of_week: 1,
                start_time: "09:00",
                end_time: "17:00",
                ends_next_day: false,
                unpaid_break_minutes: 30,
              },
            ]),
          ],
        ),
      );

    staffId = (await saveStaff()).rows[0].id;

    const searchResult = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          `SELECT staff_data, total_count
           FROM public.admin_search_staff('Staff C', NULL, NULL, NULL, 1, 25)`,
        ),
    );
    assert.equal(searchResult.rows.length, 1);
    assert.equal(searchResult.rows[0].staff_data.employee_number, "C-001");
    assert.equal(Number(searchResult.rows[0].total_count), 1);

    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          `SELECT * FROM public.admin_search_staff(NULL, NULL, NULL, NULL, 1, 25)`,
        ),
      ),
      (error) => error.code === "42501",
    );

    await assert.rejects(
      asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT public.admin_save_staff_record(
            NULL, $1, 'a-001', $2, $3, 'Officer', 'Duplicate Staff', NULL,
              'active', current_date + 1,
              '[{"day_of_week":1,"start_time":"09:00","end_time":"17:00",
                 "ends_next_day":false,"unpaid_break_minutes":30}]'::jsonb
          )`,
          [duplicateProfileId, ids.department, ids.centreA],
        ),
      ),
      (error) => error.code === "23505",
    );

    await asRole(ids.hr, "authenticated", () =>
      database.query(
        `SELECT public.admin_save_staff_record(
          $1, NULL, 'C-001', $2, $3, 'Senior Officer', 'Staff C Updated',
          NULL, 'active', current_date + 2,
          '[{"day_of_week":2,"start_time":"08:00","end_time":"16:00",
             "ends_next_day":false,"unpaid_break_minutes":30}]'::jsonb
        )`,
        [staffId, ids.department, ids.centreA],
      ),
    );

    const updatedStatus = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          "SELECT public.admin_set_staff_status($1, 'inactive') AS status",
          [staffId],
        ),
    );
    assert.equal(updatedStatus.rows[0].status, "inactive");

    await asRole(ids.hr, "authenticated", () =>
      database.query(
        "SELECT public.audit_staff_password_reset_request($1)",
        [staffId],
      ),
    );
    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          "SELECT public.audit_staff_password_reset_request($1)",
          [staffId],
        ),
      ),
      (error) => error.code === "42501",
    );

    const audit = await database.query(
      `SELECT action, entity_table, actor_profile_id
       FROM public.audit_logs
       WHERE entity_id = $1
          OR (
            entity_table = 'work_schedules'
            AND coalesce(after_data, before_data) ->> 'staff_id' = $2
          )`,
      [staffId, staffId],
    );
    const auditEntries = audit.rows.map((row) => [
      row.action,
      row.entity_table,
      row.actor_profile_id,
    ]);
    assert.deepEqual(
      auditEntries.filter(([, entity]) => entity === "staff").sort(),
      [
        ["insert", "staff", ids.hr],
        ["password_reset_requested", "staff", ids.hr],
        ["update", "staff", ids.hr],
        ["update", "staff", ids.hr],
      ],
    );
    assert.deepEqual(
      auditEntries.filter(([, entity]) => entity === "work_schedules").sort(),
      [
        ["insert", "work_schedules", ids.hr],
        ["insert", "work_schedules", ids.hr],
        ["update", "work_schedules", ids.hr],
      ],
    );
  } finally {
    if (staffId) {
      await database.query(
        "DELETE FROM public.work_schedules WHERE staff_id = $1",
        [staffId],
      );
      await database.query("DELETE FROM public.staff WHERE id = $1", [staffId]);
    }

    await database.query(
      "DELETE FROM auth.users WHERE id IN ($1, $2, $3)",
      [profileId, duplicateProfileId, missingProfileId],
    );
  }
});

test("local Supabase seed provisions the demo account idempotently", async () => {
  const seedSql = await readFile(
    join(projectRoot, "supabase", "seed.sql"),
    "utf8",
  );

  try {
    await database.exec(seedSql);
    await database.exec(seedSql);

    const result = await database.query(
      `SELECT auth_user.email, auth_user.encrypted_password,
              profile.full_name, role.name AS application_role,
              staff.employee_number
       FROM auth.users AS auth_user
       JOIN public.profiles AS profile ON profile.id = auth_user.id
       JOIN public.roles AS role ON role.id = profile.role_id
       JOIN public.staff AS staff ON staff.profile_id = profile.id
       WHERE auth_user.id = '11111111-1111-4111-8111-111111111111'`,
    );

    assert.deepEqual(result.rows, [
      {
        email: "demo@jwl.test",
        encrypted_password: "fixture-hash",
        full_name: "JWL Demo Staff",
        application_role: "STAFF",
        employee_number: "JWL-DEMO-001",
      },
    ]);

    const identities = await database.query(
      `SELECT count(*)::integer AS count
       FROM auth.identities
       WHERE user_id = '11111111-1111-4111-8111-111111111111'`,
    );
    assert.equal(identities.rows[0].count, 1);
  } finally {
    await database.exec(`
      DELETE FROM public.staff
      WHERE profile_id = '11111111-1111-4111-8111-111111111111';
      DELETE FROM public.profiles
      WHERE id = '11111111-1111-4111-8111-111111111111';
      DELETE FROM auth.users
      WHERE id = '11111111-1111-4111-8111-111111111111';
      DELETE FROM public.centres
      WHERE id = '33333333-3333-4333-8333-333333333333';
      DELETE FROM public.departments
      WHERE id = '22222222-2222-4222-8222-222222222222';
    `);
  }
});

test("Supabase RLS policies enforce role and row scopes", async (t) => {
  await t.test("RLS is enabled on every exposed application table", async () => {
    const result = await database.query(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class AS c
       JOIN pg_namespace AS n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
       ORDER BY c.relname`,
    );

    const tableNames = new Set(result.rows.map((row) => row.relname));
    for (const tableName of exposedTables) {
      assert.ok(tableNames.has(tableName), `Missing exposed table ${tableName}`);
    }
    assert.ok(result.rows.every((row) => row.relrowsecurity));
  });

  await t.test("STAFF can read only their own rows and use approved workflows", async () => {
    const profiles = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT id FROM public.profiles ORDER BY id",
    );
    assert.deepEqual(profiles.map((row) => row.id), [ids.staffA]);

    const roles = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT name FROM public.roles ORDER BY name",
    );
    assert.deepEqual(
      roles.map((row) => row.name),
      ["CENTRE_MANAGER", "HR_MANAGER", "STAFF", "SUPER_ADMIN"],
    );

    const staff = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT employee_number FROM public.staff ORDER BY employee_number",
    );
    assert.deepEqual(staff.map((row) => row.employee_number), ["A-001"]);

    const schedules = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT staff_id FROM public.work_schedules",
    );
    assert.deepEqual(
      schedules.map((row) => row.staff_id),
      [ids.staffRecordA],
    );

    const days = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT id FROM public.attendance_days",
    );
    assert.deepEqual(days.map((row) => row.id), [ids.attendanceDayA]);

    const events = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT staff_id FROM public.attendance_events",
    );
    assert.deepEqual(events, []);

    const corrections = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT requested_by_staff_id FROM public.attendance_corrections",
    );
    assert.deepEqual(
      corrections.map((row) => row.requested_by_staff_id),
      [ids.staffRecordA],
    );

    const codes = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT id FROM public.daily_access_codes",
    );
    assert.deepEqual(codes, []);
    const auditLogs = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT id FROM public.audit_logs",
    );
    assert.deepEqual(auditLogs, []);
    const settings = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT id FROM public.system_settings",
    );
    assert.deepEqual(settings, []);

    const ownNotification = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.notifications SET read_at = now() WHERE id = $1",
          [notificationAId],
        ),
    );
    assert.equal(ownNotification.rowCount, 1);
    const otherNotification = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.notifications SET read_at = now() WHERE id = $1",
          [notificationBId],
        ),
    );
    assert.equal(otherNotification.rowCount, 0);

    const ownCorrection = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          `INSERT INTO public.attendance_corrections
             (attendance_day_id, requested_by_staff_id, action,
              proposed_event_type, proposed_occurred_at, reason)
           VALUES ($1, $2, 'insert', 'break_start', now(), 'Missed break')`,
          [ids.attendanceDayA, ids.staffRecordA],
        ),
    );
    assert.equal(ownCorrection.rowCount, 1);
    const ownCorrectionRows = await database.query(
      "SELECT id FROM public.attendance_corrections WHERE attendance_day_id = $1 AND reason = 'Missed break'",
      [ids.attendanceDayA],
    );
    staffCorrectionId = ownCorrectionRows.rows[0].id;

    const staffCannotReview = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          `UPDATE public.attendance_corrections
           SET status = 'approved', reviewed_by_profile_id = $1, reviewed_at = now()
           WHERE id = $2`,
          [ids.staffA, staffCorrectionId],
        ),
    );
    assert.equal(staffCannotReview.rowCount, 0);

    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        `INSERT INTO public.attendance_corrections
           (attendance_day_id, requested_by_staff_id, action,
            proposed_event_type, proposed_occurred_at, reason)
         VALUES ($1, $2, 'insert', 'break_start', now(), 'Cross-staff request')`,
        [ids.attendanceDayB, ids.staffRecordB],
      ),
    );

    const attendanceEvent = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in') AS id",
          ["test-access-123"],
        ),
    );
    assert.ok(attendanceEvent.rows[0].id);
    const ownEventsAfterRpc = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT staff_id FROM public.attendance_events",
    );
    assert.deepEqual(
      ownEventsAfterRpc.map((row) => row.staff_id),
      [ids.staffRecordA],
    );

    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        `INSERT INTO public.attendance_events
           (attendance_day_id, staff_id, centre_id, event_type, source)
         VALUES ($1, $2, $3, 'check_in', 'system')`,
        [ids.attendanceDayA, ids.staffRecordA, ids.centreA],
      ),
    );
    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        "UPDATE public.attendance_events SET notes = 'changed'",
      ),
    );
    await expectDenied(ids.staffA, "authenticated", () =>
      database.query("DELETE FROM public.attendance_events"),
    );
    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        "UPDATE public.attendance_days SET status = 'complete' WHERE id = $1",
        [ids.attendanceDayA],
      ),
    );
    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        "DELETE FROM public.attendance_days WHERE id = $1",
        [ids.attendanceDayA],
      ),
    );
    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        "UPDATE public.daily_access_codes SET revoked_at = now()",
      ),
    );

    await expectDenied(ids.staffA, "authenticated", () =>
        database.query(
          "UPDATE public.staff SET job_title = 'Changed' WHERE id = $1",
          [ids.staffRecordA],
        ),
    );

    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        "UPDATE public.profiles SET role_id = (SELECT id FROM public.roles WHERE name = 'HR_MANAGER') WHERE id = $1",
        [ids.staffA],
      ),
    );
  });

  await t.test("CENTRE_MANAGER is scoped to the assigned centre", async () => {
    const profiles = await rowsAs(
      ids.manager,
      "authenticated",
      "SELECT id FROM public.profiles ORDER BY id",
    );
    assert.deepEqual(
      profiles.map((row) => row.id),
      [ids.manager, ids.staffA],
    );

    const staff = await rowsAs(
      ids.manager,
      "authenticated",
      "SELECT employee_number FROM public.staff ORDER BY employee_number",
    );
    assert.deepEqual(staff.map((row) => row.employee_number), ["A-001"]);

    const days = await rowsAs(
      ids.manager,
      "authenticated",
      "SELECT id FROM public.attendance_days",
    );
    assert.deepEqual(days.map((row) => row.id), [ids.attendanceDayA]);

    const events = await rowsAs(
      ids.manager,
      "authenticated",
      "SELECT id, staff_id, centre_id FROM public.attendance_events",
    );
    assert.equal(
      events.length,
      1,
      `Unexpected manager-visible attendance events: ${JSON.stringify(events)}`,
    );
    assert.equal(
      events[0].staff_id,
      ids.staffRecordA,
    );

    const corrections = await rowsAs(
      ids.manager,
      "authenticated",
      "SELECT requested_by_staff_id FROM public.attendance_corrections ORDER BY requested_by_staff_id",
    );
    assert.equal(corrections.length, 2);
    assert.ok(
      corrections.every(
        (row) => row.requested_by_staff_id === ids.staffRecordA,
      ),
    );

    const codes = await rowsAs(
      ids.manager,
      "authenticated",
      "SELECT id FROM public.daily_access_codes",
    );
    assert.deepEqual(codes, []);

    const approveOwnCentre = await asRole(
      ids.manager,
      "authenticated",
      () =>
        database.query(
          `UPDATE public.attendance_corrections
           SET status = 'approved', reviewed_by_profile_id = $1, reviewed_at = now()
           WHERE id = $2`,
          [ids.manager, correctionAId],
        ),
    );
    assert.equal(approveOwnCentre.rowCount, 1);

    const approveOtherCentre = await asRole(
      ids.manager,
      "authenticated",
      () =>
        database.query(
          `UPDATE public.attendance_corrections
           SET status = 'approved', reviewed_by_profile_id = $1, reviewed_at = now()
           WHERE id = $2`,
          [ids.manager, correctionBId],
        ),
    );
    assert.equal(approveOtherCentre.rowCount, 0);

    await expectDenied(ids.manager, "authenticated", () =>
        database.query(
          "UPDATE public.work_schedules SET end_time = '16:00' WHERE id = $1",
          [scheduleAId],
        ),
    );

    await expectDenied(ids.manager, "authenticated", () =>
        database.query(
          "UPDATE public.staff SET job_title = 'Changed' WHERE id = $1",
          [ids.staffRecordA],
        ),
    );

    await assert.rejects(
      asRole(ids.manager, "authenticated", () =>
        database.query("SELECT * FROM public.create_daily_access_code($1)", [
          ids.centreA,
        ]),
      ),
      /Not authorized to create an access code/,
    );
    await expectDenied(ids.manager, "authenticated", () =>
      database.query(
        `INSERT INTO public.departments (code, name)
         VALUES ('manager-test', 'Manager Test')`,
      ),
    );
  });

  await t.test("HR_MANAGER can manage authorized staff and attendance", async () => {
    const staff = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT employee_number FROM public.staff ORDER BY employee_number",
    );
    assert.deepEqual(staff.map((row) => row.employee_number), ["A-001", "B-001"]);

    const profiles = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT id FROM public.profiles ORDER BY id",
    );
    assert.equal(profiles.length, 5);

    const days = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT id FROM public.attendance_days ORDER BY id",
    );
    assert.equal(days.length, 2);
    const exceptions = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT id FROM public.attendance_days WHERE status = 'review_required'",
    );
    assert.equal(exceptions.length, 1);

    const events = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT staff_id FROM public.attendance_events ORDER BY staff_id",
    );
    assert.equal(events.length, 2);

    const codes = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT id FROM public.daily_access_codes",
    );
    assert.equal(codes.length, 2);

    await expectDenied(ids.hr, "authenticated", () =>
        database.query(
          "UPDATE public.staff SET job_title = 'Senior Officer' WHERE id = $1",
          [ids.staffRecordB],
        ),
    );

    await expectDenied(ids.hr, "authenticated", () =>
        database.query(
          "UPDATE public.work_schedules SET end_time = '16:00' WHERE staff_id = $1",
          [ids.staffRecordB],
        ),
    );

    const correctionReview = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          `UPDATE public.attendance_corrections
           SET status = 'rejected', reviewed_by_profile_id = $1, reviewed_at = now()
           WHERE id = $2`,
          [ids.hr, correctionBId],
        ),
    );
    assert.equal(correctionReview.rowCount, 1);

    const code = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          "SELECT code_id FROM public.create_daily_access_code($1)",
          [ids.centreB],
        ),
    );
    assert.equal(code.rows.length, 1);

    const department = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          `INSERT INTO public.departments (code, name)
           VALUES ('hr-test', 'HR Test')`,
        ),
    );
    assert.equal(department.rowCount, 1);

    const centreUpdate = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.centres SET name = 'Changed' WHERE id = $1",
          [ids.centreA],
        ),
    );
    assert.equal(centreUpdate.rowCount, 0);

    const settingsUpdate = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.system_settings SET setting_value = '{}'::jsonb",
        ),
    );
    assert.equal(settingsUpdate.rowCount, 0);

    const auditLogs = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT id FROM public.audit_logs",
    );
    assert.deepEqual(auditLogs, []);

    await expectDenied(ids.hr, "authenticated", () =>
      database.query(
        "UPDATE public.roles SET display_name = 'Changed' WHERE name = 'STAFF'",
      ),
    );
  });

  await t.test("SUPER_ADMIN has administrative access without mutable role definitions", async () => {
    const staff = await rowsAs(
      ids.admin,
      "authenticated",
      "SELECT employee_number FROM public.staff ORDER BY employee_number",
    );
    assert.deepEqual(staff.map((row) => row.employee_number), ["A-001", "B-001"]);
    const attendanceDays = await rowsAs(
      ids.admin,
      "authenticated",
      "SELECT id FROM public.attendance_days",
    );
    assert.equal(attendanceDays.length, 2);
    const attendanceEvents = await rowsAs(
      ids.admin,
      "authenticated",
      "SELECT id FROM public.attendance_events",
    );
    assert.equal(attendanceEvents.length, 2);

    const auditLogs = await rowsAs(
      ids.admin,
      "authenticated",
      "SELECT id FROM public.audit_logs",
    );
    assert.ok(auditLogs.length > 0);

    const centreUpdate = await asRole(
      ids.admin,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.centres SET name = 'North HQ' WHERE id = $1",
          [ids.centreA],
        ),
    );
    assert.equal(centreUpdate.rowCount, 1);

    const settingsUpdate = await asRole(
      ids.admin,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.system_settings SET setting_value = '{\"enabled\":false}'::jsonb",
        ),
    );
    assert.equal(settingsUpdate.rowCount, 1);

    const profileUpdate = await asRole(
      ids.admin,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.profiles SET full_name = 'Updated Staff' WHERE id = $1",
          [ids.staffB],
        ),
    );
    assert.equal(profileUpdate.rowCount, 1);

    await expectDenied(ids.admin, "authenticated", () =>
        database.query(
          "UPDATE public.work_schedules SET end_time = '15:00' WHERE id = $1",
          [scheduleAId],
        ),
    );

    const roleAssignment = await asRole(
      ids.admin,
      "authenticated",
      () =>
        database.query(
          "UPDATE public.profiles SET role_id = (SELECT id FROM public.roles WHERE name = 'HR_MANAGER') WHERE id = $1",
          [ids.staffB],
        ),
    );
    assert.equal(roleAssignment.rowCount, 1);

    await expectDenied(ids.admin, "authenticated", () =>
      database.query(
        "UPDATE public.roles SET display_name = 'Changed' WHERE name = 'STAFF'",
      ),
    );

    const review = await asRole(
      ids.admin,
      "authenticated",
      () =>
        database.query(
          `UPDATE public.attendance_corrections
           SET status = 'approved', reviewed_by_profile_id = $1, reviewed_at = now()
           WHERE id = $2`,
          [ids.admin, staffCorrectionId],
        ),
    );
    assert.equal(review.rowCount, 1);
  });

  await t.test("notifications remain recipient-scoped and anonymous access is denied", async () => {
    const ownNotifications = await rowsAs(
      ids.manager,
      "authenticated",
      "SELECT recipient_profile_id FROM public.notifications",
    );
    assert.deepEqual(
      ownNotifications.map((row) => row.recipient_profile_id),
      [ids.manager],
    );

    const hrNotifications = await rowsAs(
      ids.hr,
      "authenticated",
      "SELECT recipient_profile_id FROM public.notifications",
    );
    assert.equal(hrNotifications.length, 3);

    const inserted = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          `INSERT INTO public.notifications
             (recipient_profile_id, category, title, body)
           VALUES ($1, 'test', 'HR notice', 'Created by HR')`,
          [ids.staffA],
        ),
    );
    assert.equal(inserted.rowCount, 1);

    await expectDenied(ids.staffA, "authenticated", () =>
      database.query(
        `INSERT INTO public.notifications
           (recipient_profile_id, category, title, body)
         VALUES ($1, 'test', 'Unauthorized', 'Not allowed')`,
        [ids.staffB],
      ),
    );
    await expectDenied(ids.staffA, "anon", () =>
      database.query("SELECT id FROM public.profiles"),
    );
    await expectDenied(ids.staffA, "anon", () =>
      database.query("SELECT id FROM public.attendance_events"),
    );
    await expectDenied(ids.staffA, "anon", () =>
      database.query(
        "SELECT * FROM public.record_attendance_event('test-access-123', 'check_in')",
      ),
    );
  });
});
