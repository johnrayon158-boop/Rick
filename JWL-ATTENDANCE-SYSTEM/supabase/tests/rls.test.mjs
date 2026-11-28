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
  "attendance_exceptions",
  "audit_logs",
  "system_settings",
  "notifications",
  "workplace_locations",
  "attendance_event_location_checks",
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
    [userId ?? ""],
  );
  await database.query(
    "SELECT set_config('request.jwt.claim.role', $1, false)",
    [databaseRole],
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
    CREATE ROLE service_role BYPASSRLS;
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
    CREATE FUNCTION auth.role()
    RETURNS text
    LANGUAGE sql
    STABLE
    AS $function$
      SELECT nullif(current_setting('request.jwt.claim.role', true), '')
    $function$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
    GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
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
  await applyMigration("20261128161000_secure_daily_access_codes.sql");
  await applyMigration("20261128161000_secure_daily_access_codes.sql");
  await applyMigration("20261128170000_attendance_state_machine.sql");
  await applyMigration("20261128170000_attendance_state_machine.sql");
  await applyMigration("20261128180000_configurable_work_schedules.sql");
  await applyMigration("20261128180000_configurable_work_schedules.sql");
  await applyMigration("20261128190000_centre_local_schedule_effective_dates.sql");
  await applyMigration("20261128190000_centre_local_schedule_effective_dates.sql");
  await applyMigration("20261128191000_hr_attendance_dashboard.sql");
  await applyMigration("20261128191000_hr_attendance_dashboard.sql");
  await applyMigration("20261128192000_attendance_reports.sql");
  await applyMigration("20261128192000_attendance_reports.sql");
  await applyMigration("20261128193000_attendance_correction_workflow.sql");
  await applyMigration("20261128193000_attendance_correction_workflow.sql");
  await applyMigration("20261128195000_complete_audit_logging.sql");
  await applyMigration("20261128195000_complete_audit_logging.sql");
  await applyMigration("20261128201000_background_automation.sql");
  await applyMigration("20261128201000_background_automation.sql");
  await applyMigration("20261128210000_workplace_location_verification.sql");
  await applyMigration("20261128210000_workplace_location_verification.sql");
  await applyMigration("20261128213000_scope_attendance_correction_requests.sql");
  await applyMigration("20261128213000_scope_attendance_correction_requests.sql");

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
        proposed_event_type, proposed_occurred_at, reason,
        supporting_explanation)
     VALUES ($1, $2, 'insert', 'check_in', now(), 'Missed check-in',
             'The original attendance action was forgotten.'),
            ($3, $4, 'insert', 'check_in', now(), 'Missed check-in',
             'The original attendance action was forgotten.')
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
        ["password_reset_requested", "staff", ids.hr],
        ["staff_created", "staff", ids.hr],
        ["staff_deactivated", "staff", ids.hr],
        ["staff_modified", "staff", ids.hr],
      ],
    );
    assert.deepEqual(
      auditEntries.filter(([, entity]) => entity === "work_schedules").sort(),
      [
        ["schedule_changed", "work_schedules", ids.hr],
        ["schedule_changed", "work_schedules", ids.hr],
        ["schedule_changed", "work_schedules", ids.hr],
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

test("workplace location verification is optional, scoped, and privacy-minimizing", async () => {
  async function executeAsRole(userId, action, expectFailure = false) {
    await database.exec("SAVEPOINT location_role_action");
    await database.query(
      "SELECT set_config('request.jwt.claim.sub', $1, false)",
      [userId],
    );
    await database.query(
      "SELECT set_config('request.jwt.claim.role', $1, false)",
      ["authenticated"],
    );
    await database.exec("SET ROLE authenticated");
    let result;
    try {
      result = await action();
    } catch (error) {
      await database.exec("ROLLBACK TO SAVEPOINT location_role_action");
      await database.exec("RELEASE SAVEPOINT location_role_action");
      if (expectFailure) return error;
      throw error;
    }
    await database.exec("RESET ROLE");
    await database.exec("RELEASE SAVEPOINT location_role_action");
    if (expectFailure) assert.fail("Expected the location action to be rejected.");
    return result;
  }

  async function rowsAsRole(userId, sql, values = []) {
    const result = await executeAsRole(userId, () =>
      database.query(sql, values),
    );
    return result.rows;
  }

  await database.exec("BEGIN");
  try {
    const disabledSettings = await rowsAsRole(
      ids.staffA,
      "SELECT * FROM public.get_attendance_location_settings()",
    );
    assert.deepEqual(disabledSettings, [
      { enabled: false, outside_behavior: "prevent" },
    ]);

    const unauthorizedSettingsError = await executeAsRole(
      ids.staffA,
      () =>
        database.query(
          `SELECT public.admin_save_location_verification(
            true, 'prevent', '[]'::jsonb
          )`,
        ),
      true,
    );
    assert.match(
      unauthorizedSettingsError.message,
      /Only Super Admin|permission denied|row-level security|42501/i,
    );

    const locations = [
      {
        centre_id: ids.centreA,
        latitude: 0,
        longitude: 0,
        radius_meters: 150,
      },
      {
        centre_id: ids.centreB,
        latitude: 0,
        longitude: 0,
        radius_meters: 150,
      },
    ];
    await executeAsRole(ids.admin, () =>
      database.query(
        `SELECT public.admin_save_location_verification(
          true, 'prevent', $1::jsonb
        )`,
        [JSON.stringify(locations)],
      ),
    );

    const hiddenLocations = await rowsAsRole(
      ids.staffA,
      "SELECT centre_id FROM public.workplace_locations",
    );
    assert.deepEqual(hiddenLocations, []);
    const configuredLocations = await rowsAsRole(
      ids.admin,
      "SELECT centre_id FROM public.workplace_locations ORDER BY centre_id",
    );
    assert.equal(configuredLocations.length, 2);

    const insideRequestId = "91000000-0000-4000-8000-000000000001";
    const inside = await executeAsRole(ids.staffA, () =>
      database.query(
        `SELECT * FROM public.record_attendance_event_with_location(
          $1, 'check_in', $2, 0, 0, 5
        )`,
        ["test-access-123", insideRequestId],
      ),
    );
    assert.equal(inside.rows[0].location_status, "inside");

    const retriedInside = await executeAsRole(ids.staffA, () =>
      database.query(
        `SELECT * FROM public.record_attendance_event_with_location(
          $1, 'check_in', $2, 1, 1, 5
        )`,
        ["test-access-123", insideRequestId],
      ),
    );
    assert.deepEqual(retriedInside.rows, inside.rows);

    const rejectedAttempts = [
      {
        requestId: "91000000-0000-4000-8000-000000000002",
        latitude: 1,
        longitude: 1,
        accuracy: 10,
        message: /could not be verified within the authorised workplace area/,
      },
      {
        requestId: "91000000-0000-4000-8000-000000000003",
        latitude: 0,
        longitude: 0.0015,
        accuracy: 30,
        message: /could not be verified within the authorised workplace area/,
      },
      {
        requestId: "91000000-0000-4000-8000-000000000004",
        latitude: null,
        longitude: null,
        accuracy: null,
        message: /could not be verified within the authorised workplace area/,
      },
    ];
    for (const attempt of rejectedAttempts) {
      const locationError = await executeAsRole(
        ids.staffB,
        () =>
          database.query(
            `SELECT * FROM public.record_attendance_event_with_location(
              $1, 'check_in', $2, $3, $4, $5
            )`,
            [
              "other-access-123",
              attempt.requestId,
              attempt.latitude,
              attempt.longitude,
              attempt.accuracy,
            ],
          ),
        true,
      );
      assert.match(locationError.message, attempt.message);
    }
    const rejectedEventCount = await database.query(
      `SELECT count(*)::integer AS count
       FROM public.attendance_events
       WHERE request_id = ANY($1::uuid[])`,
      [rejectedAttempts.map((attempt) => attempt.requestId)],
    );
    assert.equal(rejectedEventCount.rows[0].count, 0);

    await executeAsRole(ids.admin, () =>
      database.query(
        `SELECT public.admin_save_location_verification(
          true, 'flag', $1::jsonb
        )`,
        [JSON.stringify(locations)],
      ),
    );
    const flaggedRequestId = "91000000-0000-4000-8000-000000000005";
    const flagged = await executeAsRole(ids.staffB, () =>
      database.query(
        `SELECT * FROM public.record_attendance_event_with_location(
          $1, 'check_in', $2, 1, 1, 5
        )`,
        ["other-access-123", flaggedRequestId],
      ),
    );
    assert.equal(flagged.rows[0].location_status, "outside");

    const hrFlags = await executeAsRole(ids.hr, () =>
      database.query(
        `SELECT public.admin_get_attendance_location_flags(
          current_date, NULL
        ) AS flags`,
      ),
    );
    assert.equal(hrFlags.rows[0].flags.length, 1);
    assert.equal(hrFlags.rows[0].flags[0].staff_id, ids.staffRecordB);
    assert.equal(hrFlags.rows[0].flags[0].location_status, "outside");
    const managerFlags = await executeAsRole(ids.manager, () =>
      database.query(
        `SELECT public.admin_get_attendance_location_flags(
          current_date, NULL
        ) AS flags`,
      ),
    );
    assert.deepEqual(managerFlags.rows[0].flags, []);
    const unauthorizedCentreFlags = await executeAsRole(
      ids.manager,
      () =>
        database.query(
          `SELECT public.admin_get_attendance_location_flags(
            current_date, $1
          )`,
          [ids.centreB],
        ),
      true,
    );
    assert.match(
      unauthorizedCentreFlags.message,
      /not authorized to view this centre/i,
    );

    const ownChecks = await rowsAsRole(
      ids.staffA,
      "SELECT location_status FROM public.attendance_event_location_checks WHERE attendance_event_id = $1",
      [inside.rows[0].event_id],
    );
    assert.deepEqual(ownChecks, [{ location_status: "inside" }]);
    const otherStaffChecks = await rowsAsRole(
      ids.staffB,
      "SELECT location_status FROM public.attendance_event_location_checks WHERE attendance_event_id = $1",
      [inside.rows[0].event_id],
    );
    assert.deepEqual(otherStaffChecks, []);

    const storedColumns = await database.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'attendance_event_location_checks'`,
    );
    assert.deepEqual(
      storedColumns.rows.map((row) => row.column_name).sort(),
      ["attendance_event_id", "checked_at", "id", "location_status", "radius_meters"],
    );
  } finally {
    await database.exec("ROLLBACK");
  }
});

test("STAFF session completes the end-to-end access-code attendance workflow", async () => {
  await database.exec("BEGIN");
  try {
    await database.query(
      `UPDATE public.daily_access_codes
       SET expires_at = now() - interval '1 minute'
       WHERE centre_id = $1 AND valid_on = current_date AND revoked_at IS NULL`,
      [ids.centreA],
    );

    const expiredCode = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
          ["test-access-123", "92000000-0000-4000-8000-000000000001"],
        ),
    );
    assert.equal(expiredCode.rows[0].id, null);

    await database.query(
      `UPDATE public.daily_access_codes
       SET expires_at = now() + interval '1 hour'
       WHERE centre_id = $1 AND valid_on = current_date AND revoked_at IS NULL`,
      [ids.centreA],
    );

    await asRole(ids.staffA, "authenticated", async () => {
      const session = await database.query("SELECT auth.uid() AS user_id");
      assert.equal(session.rows[0].user_id, ids.staffA);

      const invalidCode = await database.query(
        "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
        ["invalid-code-123", "92000000-0000-4000-8000-000000000002"],
      );
      assert.equal(invalidCode.rows[0].id, null);

      const transitions = [
        ["check_in", "92000000-0000-4000-8000-000000000003"],
        ["break_start", "92000000-0000-4000-8000-000000000004"],
        ["break_end", "92000000-0000-4000-8000-000000000005"],
        ["break_start", "92000000-0000-4000-8000-000000000006"],
        ["break_end", "92000000-0000-4000-8000-000000000007"],
        ["check_out", "92000000-0000-4000-8000-000000000008"],
      ];
      const eventIds = [];
      for (const [eventType, requestId] of transitions) {
        const event = await database.query(
          "SELECT public.record_attendance_event($1, $2, $3) AS id",
          ["test-access-123", eventType, requestId],
        );
        assert.ok(event.rows[0].id, `Failed to record ${eventType}`);
        eventIds.push(event.rows[0].id);
      }

      const retry = await database.query(
        "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
        ["test-access-123", transitions[0][1]],
      );
      assert.equal(retry.rows[0].id, eventIds[0]);

      const timeline = await database.query(
        `SELECT event_type
         FROM public.attendance_events
         WHERE attendance_day_id = $1
         ORDER BY occurred_at, created_at, id`,
        [ids.attendanceDayA],
      );
      assert.deepEqual(
        timeline.rows.map((event) => event.event_type),
        transitions.map(([eventType]) => eventType),
      );
      const completedDay = await database.query(
        "SELECT status FROM public.attendance_days WHERE id = $1",
        [ids.attendanceDayA],
      );
      assert.equal(completedDay.rows[0].status, "complete");
    });

    const hiddenOtherStaffEvents = await rowsAs(
      ids.staffB,
      "authenticated",
      "SELECT id FROM public.attendance_events WHERE attendance_day_id = $1",
      [ids.attendanceDayA],
    );
    assert.deepEqual(hiddenOtherStaffEvents, []);
  } finally {
    await database.exec("ROLLBACK");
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
              proposed_event_type, proposed_occurred_at, reason,
              supporting_explanation)
           VALUES ($1, $2, 'insert', 'break_start', now(), 'Missed break',
                   'The break event was not recorded at the time.')`,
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
            proposed_event_type, proposed_occurred_at, reason,
            supporting_explanation)
         VALUES ($1, $2, 'insert', 'break_start', now(), 'Cross-staff request',
                 'This request must not be allowed for another staff member.')`,
        [ids.attendanceDayB, ids.staffRecordB],
      ),
    );
    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          `INSERT INTO public.attendance_corrections
             (attendance_day_id, requested_by_staff_id, action,
              proposed_event_type, proposed_occurred_at, reason,
              supporting_explanation)
           VALUES ($1, $2, 'insert', 'break_start', now(), 'Foreign attendance day',
                   'A staff member cannot reference another employee attendance day.')`,
          [ids.attendanceDayB, ids.staffRecordA],
        ),
      ),
      /row-level security|violates (?:check|foreign key) constraint/i,
    );
    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          `INSERT INTO public.attendance_corrections
             (attendance_day_id, attendance_event_id, requested_by_staff_id,
              action, proposed_event_type, proposed_occurred_at, reason,
              supporting_explanation)
           VALUES (
             $1,
             (SELECT id FROM public.attendance_events
              WHERE attendance_day_id = $2 LIMIT 1),
             $3, 'update', 'check_in', now(), 'Foreign attendance event',
             'A staff member cannot reference another employee attendance event.'
           )`,
          [ids.attendanceDayA, ids.attendanceDayB, ids.staffRecordA],
        ),
      ),
      /row-level security|violates (?:check|foreign key) constraint/i,
    );

    const requestId = "90000000-0000-4000-8000-000000000001";
    const attendanceEvent = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
          ["test-access-123", requestId],
        ),
    );
    assert.ok(attendanceEvent.rows[0].id);
    const retriedAttendanceEvent = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
          ["test-access-123", requestId],
        ),
    );
    assert.equal(retriedAttendanceEvent.rows[0].id, attendanceEvent.rows[0].id);
    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_out', $2) AS id",
          ["test-access-123", requestId],
        ),
      ),
      (error) => error.code === "23505",
    );

    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
          ["test-access-123", "90000000-0000-4000-8000-000000000002"],
        ),
      ),
      /Work has already started for this workday/,
    );
    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'break_end', $2) AS id",
          ["test-access-123", "90000000-0000-4000-8000-000000000003"],
        ),
      ),
      /You are not currently on a break/,
    );
    const wrongCentreCode = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'break_start', $2) AS id",
          ["other-access-123", "90000000-0000-4000-8000-000000000004"],
        ),
    );
    assert.equal(wrongCentreCode.rows[0].id, null);
    await assert.rejects(
      asRole(ids.staffB, "authenticated", () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_out', $2) AS id",
          ["other-access-123", "90000000-0000-4000-8000-000000000005"],
        ),
      ),
      /Start work before ending work/,
    );

    const transitions = [
      ["break_start", "90000000-0000-4000-8000-000000000006"],
      ["break_end", "90000000-0000-4000-8000-000000000009"],
      ["break_start", "90000000-0000-4000-8000-000000000010"],
      ["break_end", "90000000-0000-4000-8000-000000000011"],
      ["check_out", "90000000-0000-4000-8000-000000000012"],
    ];
    let testedBreakRestrictions = false;
    for (const [eventType, eventRequestId] of transitions) {
      const event = await asRole(
        ids.staffA,
        "authenticated",
        () =>
          database.query(
            "SELECT public.record_attendance_event($1, $2, $3) AS id",
            ["test-access-123", eventType, eventRequestId],
          ),
      );
      assert.ok(event.rows[0].id);
      if (eventType === "break_start" && !testedBreakRestrictions) {
          testedBreakRestrictions = true;
          await assert.rejects(
            asRole(ids.staffA, "authenticated", () =>
              database.query(
                "SELECT public.record_attendance_event($1, 'check_out', $2) AS id",
                [
                  "test-access-123",
                  "90000000-0000-4000-8000-000000000007",
                ],
              ),
            ),
            /Return from your break before ending work/,
          );
          await assert.rejects(
            asRole(ids.staffA, "authenticated", () =>
              database.query(
                "SELECT public.record_attendance_event($1, 'break_start', $2) AS id",
                [
                  "test-access-123",
                  "90000000-0000-4000-8000-000000000008",
                ],
              ),
            ),
            /You are already on a break/,
          );
      }
    }

    await assert.rejects(
      asRole(ids.staffA, "authenticated", () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
          ["test-access-123", "90000000-0000-4000-8000-000000000013"],
        ),
      ),
      /Work has already ended for this workday/,
    );

    const ownEventsAfterRpc = await rowsAs(
      ids.staffA,
      "authenticated",
      "SELECT staff_id FROM public.attendance_events",
    );
    assert.equal(ownEventsAfterRpc.length, 6);
    assert.ok(
      ownEventsAfterRpc.every((row) => row.staff_id === ids.staffRecordA),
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
    await assert.rejects(
      database.query(
        "UPDATE public.attendance_events SET occurred_at = now() + interval '1 minute' WHERE id = $1",
        [attendanceEvent.rows[0].id],
      ),
      (error) => error.code === "55000",
    );
    await assert.rejects(
      database.query("DELETE FROM public.attendance_events WHERE id = $1", [
        attendanceEvent.rows[0].id,
      ]),
      (error) => error.code === "55000",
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
      6,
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
        database.query(
          `SELECT * FROM public.issue_daily_access_code(
            $1, repeat('a', 64), $2, false
          )`,
          [
            ids.centreA,
            "v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          ],
        ),
      ),
      /Not authorized to issue an access code/,
    );
    await assert.rejects(
      asRole(ids.manager, "authenticated", () =>
        database.query("SELECT * FROM public.get_daily_access_code($1)", [
          ids.centreA,
        ]),
      ),
      /Not authorized to view daily access codes/,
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
    assert.equal(events.length, 7);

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
          `SELECT code_id, issued FROM public.issue_daily_access_code(
            $1,
            encode(sha256(convert_to('hr-generated-code', 'UTF8')), 'hex'),
            $2,
            true
          )`,
          [
            ids.centreB,
            "v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          ],
        ),
    );
    assert.equal(code.rows.length, 1);
    assert.equal(code.rows[0].issued, true);

    await assert.rejects(
      asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT * FROM public.issue_daily_access_code(
            $1,
            encode(sha256(convert_to('hr-generated-code', 'UTF8')), 'hex'),
            $2,
            true
          )`,
          [
            ids.centreB,
            "v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          ],
        ),
      ),
      (error) => error.code === "23505",
    );

    const storedCode = await asRole(
      ids.hr,
      "authenticated",
      () =>
        database.query(
          `SELECT code_id, encrypted_code
           FROM public.get_daily_access_code($1)`,
          [ids.centreB],
        ),
    );
    assert.equal(storedCode.rows.length, 1);
    assert.equal(storedCode.rows[0].encrypted_code.startsWith("v1."), true);

    const revokedOldCode = await asRole(
      ids.staffB,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
          [
            "other-access-123",
            "90000000-0000-4000-8000-000000000012",
          ],
        ),
    );
    assert.equal(revokedOldCode.rows[0].id, null);

    const generatedCodeAttendance = await asRole(
      ids.staffB,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
          [
            "hr-generated-code",
            "90000000-0000-4000-8000-000000000013",
          ],
        ),
    );
    assert.ok(generatedCodeAttendance.rows[0].id);

    const codeAudit = await rowsAs(
      ids.admin,
      "authenticated",
      `SELECT action FROM public.audit_logs
       WHERE entity_table = 'daily_access_codes'
         AND action IN ('daily_code_generated', 'daily_code_regenerated')`,
    );
    assert.ok(codeAudit.some((row) => row.action === "daily_code_regenerated"));
    const auditPayload = await database.query(
      `SELECT coalesce(before_data::text, '') || coalesce(after_data::text, '')
       AS payload
       FROM public.audit_logs
       WHERE entity_table = 'daily_access_codes'`,
    );
    assert.equal(
      auditPayload.rows.some((row) => row.payload.includes("hr-generated-code")),
      false,
    );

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
    assert.ok(auditLogs.length > 0);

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
    assert.equal(attendanceDays.length, 3);
    const attendanceEvents = await rowsAs(
      ids.admin,
      "authenticated",
      "SELECT id FROM public.attendance_events",
    );
    assert.equal(attendanceEvents.length, 8);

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
          "UPDATE public.system_settings SET setting_value = '{\"enabled\":false}'::jsonb WHERE setting_key = 'attendance.test'",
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
    const roleChangeAudit = await database.query(
      `SELECT action, actor_profile_id
       FROM public.audit_logs
       WHERE entity_table = 'profiles'
         AND entity_id = $1
         AND action = 'role_changed'
       ORDER BY created_at DESC
       LIMIT 1`,
      [ids.staffB],
    );
    assert.deepEqual(roleChangeAudit.rows, [
      { action: "role_changed", actor_profile_id: ids.admin },
    ]);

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
        `SELECT * FROM public.record_attendance_event(
          'test-access-123', 'check_in', '90000000-0000-4000-8000-000000000014'
        )`,
      ),
    );
  });

  await t.test("invalid attendance codes are rate-limited", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const invalid = await asRole(
        ids.staffA,
        "authenticated",
        () =>
          database.query(
            "SELECT public.record_attendance_event($1, 'check_in', $2) AS id",
            [
              "invalid-access-123",
              `90000000-0000-4000-8000-${String(attempt + 20).padStart(12, "0")}`,
            ],
          ),
      );
      assert.equal(invalid.rows[0].id, null);
    }

    const blockedValidCode = await asRole(
      ids.staffA,
      "authenticated",
      () =>
        database.query(
          "SELECT public.record_attendance_event($1, 'check_out', $2) AS id",
          [
            "test-access-123",
            "90000000-0000-4000-8000-000000000040",
          ],
        ),
    );
    assert.equal(blockedValidCode.rows[0].id, null);

    const attempts = await database.query(
      `SELECT failed_attempts, locked_until > now() AS is_locked
       FROM private.attendance_code_attempts
       WHERE profile_id = $1`,
      [ids.staffA],
    );
    assert.equal(attempts.rows[0].failed_attempts, 5);
    assert.equal(attempts.rows[0].is_locked, true);
  });

  await t.test(
    "schedule rules are audited and attendance metrics use centre-local time",
    async () => {
      const tomorrow = await database.query(
        "SELECT extract(dow FROM current_date + 1)::integer AS day_of_week",
      );
      const scheduleInput = JSON.stringify([
        {
          day_of_week: tomorrow.rows[0].day_of_week,
          start_time: "07:30",
          end_time: "15:30",
          ends_next_day: false,
          unpaid_break_minutes: 30,
          grace_period_minutes: 12,
        },
      ]);

      await assert.rejects(
        asRole(ids.staffA, "authenticated", () =>
          database.query(
            `SELECT public.admin_save_staff_record_with_schedule_rules(
              $1, NULL, 'A-001', $2, $3, 'Officer', 'Staff A', NULL, 'active',
              current_date + 1, $4::jsonb
            )`,
            [ids.staffRecordA, ids.department, ids.centreA, scheduleInput],
          ),
        ),
        (error) => error.code === "42501",
      );

      await asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT public.admin_save_staff_record_with_schedule_rules(
            $1, NULL, 'A-001', $2, $3, 'Officer', 'Staff A', NULL, 'active',
            current_date + 1, $4::jsonb
          )`,
          [ids.staffRecordA, ids.department, ids.centreA, scheduleInput],
        ),
      );

      const savedSchedule = await database.query(
        `SELECT department_id, centre_id, start_time::text, end_time::text,
                unpaid_break_minutes, grace_period_minutes
         FROM public.work_schedules
         WHERE staff_id = $1 AND effective_from = current_date + 1`,
        [ids.staffRecordA],
      );
      assert.equal(savedSchedule.rows.length, 1);
      assert.equal(savedSchedule.rows[0].department_id, ids.department);
      assert.equal(savedSchedule.rows[0].centre_id, ids.centreA);
      assert.equal(savedSchedule.rows[0].grace_period_minutes, 12);

      const audit = await database.query(
        `SELECT after_data ->> 'grace_period_minutes' AS grace_period
         FROM public.audit_logs
         WHERE entity_table = 'work_schedules'
           AND metadata ->> 'operation' = 'update'
           AND entity_id = (
             SELECT id FROM public.work_schedules
             WHERE staff_id = $1 AND effective_from = current_date + 1
           )
         AND action = 'schedule_changed'`,
        [ids.staffRecordA],
      );
      assert.deepEqual(audit.rows, [{ grace_period: "12" }]);

      const attendanceDayId = "60000000-0000-4000-8000-000000000001";
      await database.query(
        "UPDATE public.centres SET timezone = 'Asia/Kabul' WHERE id = $1",
        [ids.centreB],
      );
      const schedule = await database.query(
        `INSERT INTO public.work_schedules
           (staff_id, centre_id, department_id, day_of_week, start_time, end_time,
            unpaid_break_minutes, grace_period_minutes, effective_from)
         VALUES (
           $1, $2, $3, extract(dow FROM current_date - 2)::smallint,
           '09:00', '17:00', 30, 5, current_date - 2
         )
         RETURNING id`,
        [ids.staffRecordB, ids.centreB, ids.department],
      );
      await database.query(
        `INSERT INTO public.attendance_days
           (id, staff_id, centre_id, work_date, schedule_id, status)
         VALUES ($1, $2, $3, current_date - 2, $4, 'complete')`,
        [attendanceDayId, ids.staffRecordB, ids.centreB, schedule.rows[0].id],
      );
      await database.query(
        `INSERT INTO public.attendance_events
           (attendance_day_id, staff_id, centre_id, event_type, occurred_at,
            source, recorded_by_profile_id)
         VALUES
           ($1, $2, $3, 'check_in',
            ((current_date - 2)::timestamp + time '09:07') AT TIME ZONE 'Asia/Kabul',
            'correction', $4),
           ($1, $2, $3, 'break_start',
            ((current_date - 2)::timestamp + time '12:00') AT TIME ZONE 'Asia/Kabul',
            'correction', $4),
           ($1, $2, $3, 'break_end',
            ((current_date - 2)::timestamp + time '12:45') AT TIME ZONE 'Asia/Kabul',
            'correction', $4),
           ($1, $2, $3, 'check_out',
            ((current_date - 2)::timestamp + time '17:30') AT TIME ZONE 'Asia/Kabul',
            'correction', $4)`,
        [attendanceDayId, ids.staffRecordB, ids.centreB, ids.hr],
      );

      await assert.rejects(
        asRole(ids.manager, "authenticated", () =>
          database.query(
            "SELECT * FROM public.admin_get_staff_attendance_summary($1)",
            [ids.staffRecordB],
          ),
        ),
        (error) => error.code === "42501",
      );

      const metrics = await asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT time_zone, late_minutes, break_minutes, worked_minutes,
                  expected_minutes, early_departure_minutes, overtime_minutes,
                  attendance_status
           FROM public.admin_get_staff_attendance_summary($1)
           WHERE work_date = current_date - 2`,
          [ids.staffRecordB],
        ),
      );
      assert.deepEqual(metrics.rows, [
        {
          time_zone: "Asia/Kabul",
          late_minutes: 2,
          break_minutes: 45,
          worked_minutes: 458,
          expected_minutes: 450,
          early_departure_minutes: 0,
          overtime_minutes: 30,
          attendance_status: "Late",
        },
      ]);

      const earlyDepartureDayId = "60000000-0000-4000-8000-000000000002";
      const earlyDepartureSchedule = await database.query(
        `INSERT INTO public.work_schedules
           (staff_id, centre_id, department_id, day_of_week, start_time, end_time,
            unpaid_break_minutes, grace_period_minutes, effective_from)
         VALUES (
           $1, $2, $3, extract(dow FROM current_date - 10)::smallint,
           '09:00', '17:00', 30, 5, current_date - 10
         )
         RETURNING id`,
        [ids.staffRecordB, ids.centreB, ids.department],
      );
      await database.query(
        `INSERT INTO public.attendance_days
           (id, staff_id, centre_id, work_date, schedule_id, status)
           VALUES ($1, $2, $3, current_date - 10, $4, 'complete')`,
        [
          earlyDepartureDayId,
          ids.staffRecordB,
          ids.centreB,
          earlyDepartureSchedule.rows[0].id,
        ],
      );
      await database.query(
        `INSERT INTO public.attendance_events
           (attendance_day_id, staff_id, centre_id, event_type, occurred_at,
            source, recorded_by_profile_id)
         VALUES
           ($1, $2, $3, 'check_in',
            ((current_date - 10)::timestamp + time '09:00') AT TIME ZONE 'Asia/Kabul',
            'correction', $4),
           ($1, $2, $3, 'break_start',
            ((current_date - 10)::timestamp + time '12:00') AT TIME ZONE 'Asia/Kabul',
            'correction', $4),
           ($1, $2, $3, 'break_end',
            ((current_date - 10)::timestamp + time '12:30') AT TIME ZONE 'Asia/Kabul',
            'correction', $4),
           ($1, $2, $3, 'check_out',
            ((current_date - 10)::timestamp + time '16:00') AT TIME ZONE 'Asia/Kabul',
            'correction', $4)`,
        [earlyDepartureDayId, ids.staffRecordB, ids.centreB, ids.hr],
      );
      const earlyDepartureMetrics = await asRole(
        ids.hr,
        "authenticated",
        () =>
          database.query(
            `SELECT late_minutes, break_minutes, worked_minutes,
                    expected_minutes, early_departure_minutes, overtime_minutes,
                    attendance_status
             FROM public.admin_get_staff_attendance_summary($1)
             WHERE work_date = current_date - 10`,
            [ids.staffRecordB],
          ),
      );
      assert.deepEqual(earlyDepartureMetrics.rows, [
        {
          late_minutes: 0,
          break_minutes: 30,
          worked_minutes: 390,
          expected_minutes: 450,
          early_departure_minutes: 60,
          overtime_minutes: 0,
          attendance_status: "Early departure",
        },
      ]);

      await database.exec("SET TIME ZONE 'Pacific/Pago_Pago'");
      try {
        await database.query(
          "UPDATE public.centres SET timezone = 'Pacific/Kiritimati' WHERE id = $1",
          [ids.centreA],
        );
        const centreDate = await database.query(
          "SELECT (clock_timestamp() AT TIME ZONE 'Pacific/Kiritimati')::date AS centre_date",
        );
        const sessionDate = await database.query("SELECT current_date AS session_date");
        assert.notEqual(
          centreDate.rows[0].centre_date,
          sessionDate.rows[0].session_date,
        );
        await assert.rejects(
          asRole(ids.hr, "authenticated", () =>
            database.query(
              `SELECT public.admin_save_staff_record_with_schedule_rules(
                $1, NULL, 'A-001', $2, $3, 'Officer', 'Staff A', NULL, 'active',
                $4::date, $5::jsonb
              )`,
              [
                ids.staffRecordA,
                ids.department,
                ids.centreA,
                centreDate.rows[0].centre_date,
                scheduleInput,
              ],
            ),
          ),
          (error) => error.code === "22023",
        );
      } finally {
        await database.exec("SET TIME ZONE 'UTC'");
        await database.query(
          "UPDATE public.centres SET timezone = 'UTC' WHERE id = $1",
          [ids.centreA],
        );
      }
    },
  );

  await t.test(
    "attendance dashboard returns filtered statistics and enforces centre scope",
    async () => {
      const { rows } = await asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT public.admin_get_attendance_dashboard(
            current_date, NULL, NULL, NULL, 'all'
          ) AS report`,
        ),
      );
      assert.equal(rows[0].report.stats.total_staff, 2);
      assert.equal(rows[0].report.stats.present, 2);
      assert.equal(rows[0].report.rows.length, 2);
      assert.equal(rows[0].report.centres.length, 2);

      const staffFilter = await asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT public.admin_get_attendance_dashboard(
            current_date, 'A-001', NULL, NULL, 'all'
          ) AS report`,
        ),
      );
      assert.equal(staffFilter.rows[0].report.stats.total_staff, 1);
      assert.equal(staffFilter.rows[0].report.rows[0].staff_id, ids.staffRecordA);

      const statusFilter = await asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT public.admin_get_attendance_dashboard(
            current_date, NULL, NULL, NULL, 'checked_out'
          ) AS report`,
        ),
      );
      assert.equal(statusFilter.rows[0].report.stats.total_staff, 2);
      assert.ok(statusFilter.rows[0].report.rows.length > 0);
      assert.ok(
        statusFilter.rows[0].report.rows.every(
          (row) => row.attendance_state === "checked_out",
        ),
      );

      const managerReport = await asRole(
        ids.manager,
        "authenticated",
        () =>
          database.query(
            `SELECT public.admin_get_attendance_dashboard(
              current_date, NULL, NULL, NULL, 'all'
            ) AS report`,
          ),
      );
      assert.equal(managerReport.rows[0].report.stats.total_staff, 1);
      assert.deepEqual(
        managerReport.rows[0].report.centres.map((centre) => centre.id),
        [ids.centreA],
      );

      await assert.rejects(
        asRole(ids.manager, "authenticated", () =>
          database.query(
            `SELECT public.admin_get_attendance_dashboard(
              current_date, NULL, $1, NULL, 'all'
            )`,
            [ids.centreB],
          ),
        ),
        (error) => error.code === "42501",
      );
      await assert.rejects(
        asRole(ids.staffA, "authenticated", () =>
          database.query(
            `SELECT public.admin_get_attendance_dashboard(
              current_date, NULL, NULL, NULL, 'all'
            )`,
          ),
        ),
        (error) => error.code === "42501",
      );
    },
  );

  await t.test(
    "attendance reports filter rows and keep staff exports self-scoped",
    async () => {
      const { rows } = await asRole(ids.hr, "authenticated", () =>
        database.query(
          `SELECT public.admin_get_attendance_report(
            'daily', current_date, current_date,
            NULL, NULL, NULL, 'all'
          ) AS report`,
        ),
      );
      assert.equal(rows[0].report.row_count, 2);
      assert.equal(rows[0].report.rows.length, 2);

      const ownStaffReport = await asRole(
        ids.staffA,
        "authenticated",
        () =>
          database.query(
            `SELECT public.admin_get_attendance_report(
              'individual_staff', current_date, current_date,
              $1, NULL, NULL, 'all'
            ) AS report`,
            [ids.staffRecordA],
          ),
      );
      assert.equal(ownStaffReport.rows[0].report.row_count, 1);
      assert.ok(
        ownStaffReport.rows[0].report.rows.every(
          (row) => row.staff_id === ids.staffRecordA,
        ),
      );

      await assert.rejects(
        asRole(ids.staffA, "authenticated", () =>
          database.query(
            `SELECT public.admin_get_attendance_report(
              'individual_staff', current_date, current_date,
              $1, NULL, NULL, 'all'
            )`,
            [ids.staffRecordB],
          ),
        ),
        (error) => error.code === "42501",
      );
      await assert.rejects(
        asRole(ids.manager, "authenticated", () =>
          database.query(
            `SELECT public.admin_get_attendance_report(
              'centre', current_date - 2, current_date - 2,
              NULL, $1, NULL, 'all'
            )`,
            [ids.centreB],
          ),
        ),
        (error) => error.code === "42501",
      );
    },
  );

  await t.test(
    "attendance correction workflow audits reviews without changing official events",
    async () => {
      const originalEventResult = await database.query(
        `SELECT id, event_type, occurred_at
         FROM public.attendance_events
         WHERE attendance_day_id = $1
         ORDER BY occurred_at, id
         LIMIT 1`,
        [ids.attendanceDayA],
      );
      const originalEvent = originalEventResult.rows[0];
      assert.ok(originalEvent);

      const missingEvent = await asRole(
        ids.staffA,
        "authenticated",
        () =>
          database.query(
            `SELECT public.request_attendance_correction(
              $1, NULL, 'check_out', current_date, time '17:00',
              'Forgot to check out',
              'I left after the scheduled shift but missed the checkout action.'
            ) AS id`,
            [ids.attendanceDayA],
          ),
      );
      const missingEventCorrectionId = missingEvent.rows[0].id;

      const changedTime = await asRole(ids.staffA, "authenticated", () =>
        database.query(
          `SELECT public.request_attendance_correction(
            $1, $2, $3, current_date, time '18:00',
            'Recorded event time was incorrect',
            'The recorded event time does not match the time I actually returned.'
          ) AS id`,
          [
            ids.attendanceDayA,
            originalEvent.id,
            originalEvent.event_type,
          ],
        ),
      );
      const changedTimeCorrectionId = changedTime.rows[0].id;

      await assert.rejects(
        asRole(ids.staffA, "authenticated", () =>
          database.query(
            `SELECT public.review_attendance_correction(
              $1, 'approved', 'Self review must be denied.'
            )`,
            [missingEventCorrectionId],
          ),
        ),
        (error) => error.code === "42501",
      );

      await asRole(ids.manager, "authenticated", () =>
        database.query(
          `SELECT public.review_attendance_correction(
            $1, 'rejected', 'Please submit a clearer explanation.'
          )`,
          [missingEventCorrectionId],
        ),
      );
      await asRole(ids.manager, "authenticated", () =>
        database.query(
          `SELECT public.review_attendance_correction(
            $1, 'approved', 'Approved after verification.'
          )`,
          [changedTimeCorrectionId],
        ),
      );

      const reviewedRows = await database.query(
        `SELECT id, attendance_event_id, action, proposed_event_type,
                proposed_occurred_at, reason, supporting_explanation, status,
                reviewed_by_profile_id, reviewed_at, reviewer_comment
         FROM public.attendance_corrections
         WHERE id = ANY($1::uuid[])
         ORDER BY id`,
        [[missingEventCorrectionId, changedTimeCorrectionId]],
      );
      assert.equal(reviewedRows.rowCount, 2);
      assert.ok(
        reviewedRows.rows.every(
          (row) =>
            row.reviewed_by_profile_id === ids.manager && row.reviewed_at,
        ),
      );
      assert.ok(
        reviewedRows.rows.some(
          (row) =>
            row.attendance_event_id === null &&
            row.action === "insert" &&
            row.status === "rejected",
        ),
      );
      assert.ok(
        reviewedRows.rows.some(
          (row) =>
            row.attendance_event_id === originalEvent.id &&
            row.action === "update" &&
            row.status === "approved" &&
            row.supporting_explanation.length > 10,
        ),
      );

      const originalEventAfterReview = await database.query(
        `SELECT event_type, occurred_at
         FROM public.attendance_events
         WHERE id = $1`,
        [originalEvent.id],
      );
      assert.deepEqual(originalEventAfterReview.rows[0], {
        event_type: originalEvent.event_type,
        occurred_at: originalEvent.occurred_at,
      });

      const auditEntries = await database.query(
        `SELECT action, actor_profile_id, entity_id
         FROM public.audit_logs
         WHERE entity_table = 'attendance_corrections'
           AND entity_id = ANY($1::uuid[])`,
        [[missingEventCorrectionId, changedTimeCorrectionId]],
      );
      assert.deepEqual(
        auditEntries.rows.map((row) => row.action).sort(),
        [
          "attendance_correction_approved",
          "attendance_correction_rejected",
          "attendance_correction_submitted",
          "attendance_correction_submitted",
        ],
      );
      assert.equal(
        auditEntries.rows.filter(
          (row) =>
            row.action === "attendance_correction_submitted" &&
            row.actor_profile_id === ids.staffA,
        ).length,
        2,
      );
    },
  );

  await t.test(
    "audit logs are append-only and restricted to HR and super admins",
    async () => {
      const hrAuditRows = await rowsAs(
        ids.hr,
        "authenticated",
        "SELECT id, action, metadata FROM public.audit_logs ORDER BY created_at DESC LIMIT 10",
      );
      assert.ok(hrAuditRows.length > 0);

      const superAdminAuditRows = await rowsAs(
        ids.admin,
        "authenticated",
        "SELECT id FROM public.audit_logs LIMIT 1",
      );
      assert.equal(superAdminAuditRows.length, 1);

      const managerAuditRows = await rowsAs(
        ids.manager,
        "authenticated",
        "SELECT id FROM public.audit_logs",
      );
      assert.deepEqual(managerAuditRows, []);

      const staffAuditRows = await rowsAs(
        ids.staffA,
        "authenticated",
        "SELECT id FROM public.audit_logs",
      );
      assert.deepEqual(staffAuditRows, []);

      await expectDenied(ids.hr, "authenticated", () =>
        database.query("UPDATE public.audit_logs SET action = 'update'"),
      );
      await expectDenied(ids.admin, "authenticated", () =>
        database.query("DELETE FROM public.audit_logs"),
      );
      await expectDenied(ids.staffA, "anon", () =>
        database.query("SELECT id FROM public.audit_logs"),
      );

      await assert.rejects(
        database.query(
          "UPDATE public.audit_logs SET action = 'update' WHERE id = $1",
          [hrAuditRows[0].id],
        ),
        (error) => error.code === "55000",
      );
      await assert.rejects(
        database.query(
          "DELETE FROM public.audit_logs WHERE id = $1",
          [hrAuditRows[0].id],
        ),
        (error) => error.code === "55000",
      );

      await database.query(
        "SELECT set_config('request.headers', $1, false)",
        [
          JSON.stringify({
            "x-forwarded-for": "203.0.113.24, 10.0.0.1",
            "user-agent": "JWL audit test client",
          }),
        ],
      );
      const contextLog = await database.query(
        `INSERT INTO public.audit_logs
           (action, entity_table, entity_id, metadata)
         VALUES (
           'admin_action', 'audit_context_test',
           '70000000-0000-4000-8000-000000000001',
           '{"operation":"test"}'::jsonb
         )
         RETURNING ip_address::text, user_agent, metadata`,
      );
      assert.equal(contextLog.rows[0].ip_address, "203.0.113.24/32");
      assert.equal(contextLog.rows[0].user_agent, "JWL audit test client");
      assert.deepEqual(contextLog.rows[0].metadata, { operation: "test" });
      await database.query(
        "SELECT set_config('request.headers', '', false)",
      );

      const privateSetting = await asRole(
        ids.admin,
        "authenticated",
        () =>
          database.query(
            `INSERT INTO public.system_settings (setting_key, setting_value)
             VALUES ('test.private_token', '{"secret":"do-not-log"}'::jsonb)
             RETURNING id`,
          ),
      );
      const privateSettingAudit = await database.query(
        `SELECT action, after_data, actor_profile_id
         FROM public.audit_logs
         WHERE entity_table = 'system_settings'
           AND entity_id = $1
           AND metadata ->> 'operation' = 'insert'`,
        [privateSetting.rows[0].id],
      );
      assert.equal(privateSettingAudit.rows[0].action, "settings_changed");
      assert.equal(privateSettingAudit.rows[0].actor_profile_id, ids.admin);
      assert.equal(
        Object.hasOwn(privateSettingAudit.rows[0].after_data, "setting_value"),
        false,
      );
    },
  );
  await t.test("background attendance jobs are authorized, scoped, and idempotent", async () => {
    const encryptedCode =
      `v1.${"A".repeat(16)}.${"A".repeat(22)}.${"A".repeat(22)}`;
    const issueCode = (hash) =>
      asRole("", "service_role", () =>
        database.query(
          `SELECT * FROM public.issue_daily_access_code(
            $1, $2, $3, false
          )`,
          [ids.centreA, hash, encryptedCode],
        ),
      );

    await expectDenied(ids.hr, "authenticated", () =>
      database.query(
        `SELECT public.process_attendance_exceptions(now(), 7)`,
      ),
    );

    const firstIssue = await issueCode("f".repeat(64));
    assert.equal(firstIssue.rows[0].issued, true);
    const retryIssue = await issueCode("e".repeat(64));
    assert.equal(retryIssue.rows[0].issued, false);
    assert.equal(retryIssue.rows[0].code_id, firstIssue.rows[0].code_id);
    assert.equal(retryIssue.rows[0].encrypted_code, encryptedCode);
    const issuedAudit = await database.query(
      `SELECT action, actor_profile_id, metadata
       FROM public.audit_logs
       WHERE entity_table = 'daily_access_codes'
         AND entity_id = $1
       AND metadata ->> 'source' = 'scheduled_job'`,
      [firstIssue.rows[0].code_id],
    );
    assert.equal(issuedAudit.rows[0].action, "daily_code_generated");
    assert.equal(issuedAudit.rows[0].actor_profile_id, null);
    assert.equal(issuedAudit.rows[0].metadata.source, "scheduled_job");

    const scheduleTime = await database.query(
      `SELECT centre.timezone, schedule.start_time, schedule.end_time,
              schedule.ends_next_day
       FROM public.work_schedules AS schedule
       JOIN public.centres AS centre ON centre.id = schedule.centre_id
       WHERE schedule.id = $1`,
      [scheduleAId],
    );
    const { timezone, start_time, end_time, ends_next_day } =
      scheduleTime.rows[0];
    const timing = await database.query(
      `SELECT
         (
           current_date + $1::time + interval '1 hour'
         ) AT TIME ZONE $3 AS arrival_at,
         (
           current_date + CASE WHEN $2 THEN 1 ELSE 0 END + $4::time
         ) AT TIME ZONE $3 + interval '30 minutes' AS after_shift`,
      [start_time, ends_next_day, timezone, end_time],
    );
    const arrivalAt = timing.rows[0].arrival_at;
    const afterShift = timing.rows[0].after_shift;

    await database.query(
      `INSERT INTO public.attendance_events
         (attendance_day_id, staff_id, centre_id, event_type, occurred_at,
          source, recorded_by_profile_id)
       VALUES ($1, $2, $3, 'check_in', $4, 'system', $5)`,
      [
        ids.attendanceDayA,
        ids.staffRecordA,
        ids.centreA,
        arrivalAt,
        ids.staffA,
      ],
    );

    const detectMissingCheckouts = () =>
      asRole("", "service_role", () =>
        database.query(
          `SELECT public.detect_missing_checkouts($1, 7) AS inserted`,
          [afterShift],
        ),
      );
    const missingCheckoutFirstRun = await detectMissingCheckouts();
    assert.equal(missingCheckoutFirstRun.rows[0].inserted, 1);
    const missingCheckoutRetry = await detectMissingCheckouts();
    assert.equal(missingCheckoutRetry.rows[0].inserted, 0);

    const processExceptions = () =>
      asRole("", "service_role", () =>
        database.query(
          `SELECT public.process_attendance_exceptions($1, 7) AS inserted`,
          [afterShift],
        ),
      );
    const exceptionsFirstRun = await processExceptions();
    assert.equal(exceptionsFirstRun.rows[0].inserted, 3);
    const exceptionsRetry = await processExceptions();
    assert.equal(exceptionsRetry.rows[0].inserted, 0);

    const staffVisibleExceptions = await rowsAs(
      ids.staffA,
      "authenticated",
      `SELECT staff_id FROM public.attendance_exceptions`,
    );
    assert.ok(
      staffVisibleExceptions.length > 0 &&
        staffVisibleExceptions.every((row) => row.staff_id === ids.staffRecordA),
    );
    const hrVisibleExceptions = await rowsAs(
      ids.hr,
      "authenticated",
      `SELECT staff_id FROM public.attendance_exceptions`,
    );
    assert.ok(hrVisibleExceptions.length > staffVisibleExceptions.length);

    const sendReminders = () =>
      asRole("", "service_role", () =>
        database.query(
          `SELECT public.send_end_of_day_reminders($1) AS inserted`,
          [afterShift],
        ),
      );
    const reminderFirstRun = await sendReminders();
    assert.equal(reminderFirstRun.rows[0].inserted, 1);
    const reminderRetry = await sendReminders();
    assert.equal(reminderRetry.rows[0].inserted, 0);

    const nextDayAfterMidnight = await database.query(
      `SELECT (current_date + 1 + time '00:01') AT TIME ZONE $1 AS as_of`,
      [timezone],
    );
    const sendSummaries = () =>
      asRole("", "service_role", () =>
        database.query(
          `SELECT public.send_hr_attendance_summaries($1) AS inserted`,
          [nextDayAfterMidnight.rows[0].as_of],
        ),
      );
    const expectedSummaryCount = await database.query(
      `SELECT
         (
           SELECT count(*)::integer
           FROM public.centres AS centre
           WHERE centre.is_active
             AND EXISTS (
               SELECT 1
               FROM public.staff AS staff
               JOIN public.work_schedules AS schedule
                 ON schedule.staff_id = staff.id
                AND schedule.centre_id = centre.id
               WHERE staff.employment_status = 'active'
                 AND schedule.day_of_week = extract(dow FROM current_date)::smallint
                 AND schedule.effective_from <= current_date
                 AND (
                   schedule.effective_to IS NULL
                   OR current_date < schedule.effective_to
                 )
             )
         ) * (
           SELECT count(*)::integer
           FROM public.profiles AS profile
           JOIN public.roles AS role ON role.id = profile.role_id
           WHERE role.name IN ('SUPER_ADMIN', 'HR_MANAGER')
         ) AS expected`,
    );
    const summaryFirstRun = await sendSummaries();
    assert.equal(
      summaryFirstRun.rows[0].inserted,
      expectedSummaryCount.rows[0].expected,
    );
    const summaryRetry = await sendSummaries();
    assert.equal(summaryRetry.rows[0].inserted, 0);
  });
});
