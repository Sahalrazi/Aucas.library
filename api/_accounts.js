let schemaReady = false;

async function ensureAdminSchema(sql) {
  if (schemaReady) return;
  await sql`
    CREATE TABLE IF NOT EXISTS public.library_admin (
      id smallint PRIMARY KEY CHECK (id = 1),
      phone text NOT NULL UNIQUE,
      username text NOT NULL UNIQUE,
      password_salt text NOT NULL,
      password_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS public.library_auth_otp_limits (
      phone text NOT NULL,
      purpose text NOT NULL,
      window_started_at timestamptz NOT NULL DEFAULT now(),
      last_sent_at timestamptz NOT NULL DEFAULT now(),
      send_count smallint NOT NULL DEFAULT 1,
      PRIMARY KEY (phone, purpose)
    )
  `;
  schemaReady = true;
}

async function getAdmin(sql) {
  await ensureAdminSchema(sql);
  const rows = await sql`
    SELECT id, phone, username, password_salt, password_hash
    FROM public.library_admin
    WHERE id = 1
  `;
  return rows[0] || null;
}

async function createAdmin(sql, { phone, username, passwordSalt, passwordHash }) {
  await ensureAdminSchema(sql);
  return sql`
    INSERT INTO public.library_admin (id, phone, username, password_salt, password_hash)
    VALUES (1, ${phone}, ${username}, ${passwordSalt}, ${passwordHash})
    ON CONFLICT (id) DO NOTHING
    RETURNING id, username
  `;
}

async function updateAdminPassword(sql, { phone, passwordSalt, passwordHash }) {
  await ensureAdminSchema(sql);
  return sql`
    UPDATE public.library_admin
    SET password_salt = ${passwordSalt}, password_hash = ${passwordHash}, updated_at = now()
    WHERE id = 1 AND phone = ${phone}
    RETURNING id
  `;
}

async function reserveOtpSend(sql, phone, purpose) {
  await ensureAdminSchema(sql);
  const rows = await sql`
    INSERT INTO public.library_auth_otp_limits AS limits (phone, purpose)
    VALUES (${phone}, ${purpose})
    ON CONFLICT (phone, purpose) DO UPDATE
    SET window_started_at = CASE
          WHEN limits.window_started_at < now() - interval '1 hour' THEN now()
          ELSE limits.window_started_at
        END,
        send_count = CASE
          WHEN limits.window_started_at < now() - interval '1 hour' THEN 1
          ELSE limits.send_count + 1
        END,
        last_sent_at = now()
    WHERE limits.window_started_at < now() - interval '1 hour'
       OR (
         limits.send_count < 5
         AND limits.last_sent_at < now() - interval '30 seconds'
       )
    RETURNING phone
  `;
  return rows.length > 0;
}

module.exports = { ensureAdminSchema, getAdmin, createAdmin, updateAdminPassword, reserveOtpSend };
