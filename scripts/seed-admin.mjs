import fs from "node:fs";
import path from "node:path";

function loadDotEnvIfPresent(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnvIfPresent(path.resolve(process.cwd(), ".env"));

const supabaseUrl = (
  process.env.SUPABASE_URL ??
  process.env.VITE_SUPABASE_URL ??
  ""
).replace(/\/+$/, "");
const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "";
const adminUsername = (process.env.SEED_ADMIN_USERNAME ?? "admin")
  .normalize("NFKC")
  .trim()
  .toLowerCase();
const adminName = (process.env.SEED_ADMIN_NAME ?? "Admin").trim() || "Admin";

if (!supabaseUrl) {
  console.error("Missing SUPABASE_URL or VITE_SUPABASE_URL.");
  process.exit(1);
}
if (!serviceRoleKey) {
  console.error("Missing SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (!adminPassword) {
  console.error("Missing SEED_ADMIN_PASSWORD.");
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(adminUsername)) {
  console.error(`Invalid SEED_ADMIN_USERNAME: ${adminUsername}`);
  process.exit(1);
}

const adminEmail = `${adminUsername}@chunks.local`;

const authHeaders = {
  apikey: serviceRoleKey,
  Authorization: `Bearer ${serviceRoleKey}`,
  "Content-Type": "application/json",
};

async function requestJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...authHeaders,
      ...(options.headers ?? {}),
    },
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    throw new Error(
      `HTTP ${res.status} ${options.method ?? "GET"} ${url}: ${
        typeof data === "string" ? data : JSON.stringify(data)
      }`,
    );
  }
  return { data, headers: res.headers };
}

async function findAuthUserByEmail(email) {
  const target = email.toLowerCase();
  let page = 1;
  const perPage = 1000;
  while (true) {
    const { data } = await requestJson(
      `${supabaseUrl}/auth/v1/admin/users?page=${page}&per_page=${perPage}`,
    );
    const users = Array.isArray(data?.users) ? data.users : [];
    const found = users.find(
      (u) => typeof u.email === "string" && u.email.toLowerCase() === target,
    );
    if (found) return found;
    if (users.length < perPage) return null;
    page += 1;
  }
}

async function getExactCount(tableName) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${tableName}?select=id`, {
    method: "GET",
    headers: {
      ...authHeaders,
      Prefer: "count=exact",
      Range: "0-0",
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Count query failed for ${tableName}: ${res.status} ${errText}`);
  }
  const contentRange = res.headers.get("content-range") ?? "";
  const slashIdx = contentRange.indexOf("/");
  if (slashIdx === -1) {
    throw new Error(`Missing content-range header for ${tableName}: ${contentRange}`);
  }
  return Number(contentRange.slice(slashIdx + 1));
}

async function main() {
  let authUser = await findAuthUserByEmail(adminEmail);

  if (!authUser) {
    const { data } = await requestJson(`${supabaseUrl}/auth/v1/admin/users`, {
      method: "POST",
      body: JSON.stringify({
        email: adminEmail,
        password: adminPassword,
        email_confirm: true,
        user_metadata: { username: adminUsername, display_name: adminName },
        app_metadata: { role: "admin" },
      }),
    });
    authUser = data;
    console.log(`Created auth user for '${adminUsername}' (${authUser.id}).`);
  } else {
    const { data } = await requestJson(
      `${supabaseUrl}/auth/v1/admin/users/${authUser.id}`,
      {
        method: "PUT",
        body: JSON.stringify({
          password: adminPassword,
          email_confirm: true,
          ban_duration: "none",
          user_metadata: { username: adminUsername, display_name: adminName },
          app_metadata: { role: "admin" },
        }),
      },
    );
    authUser = data;
    console.log(`Updated existing auth user for '${adminUsername}' (${authUser.id}).`);
  }

  await requestJson(`${supabaseUrl}/rest/v1/profiles?on_conflict=id`, {
    method: "POST",
    headers: {
      Prefer: "resolution=merge-duplicates,return=representation",
    },
    body: JSON.stringify({
      id: authUser.id,
      username: adminUsername,
      display_name: adminName,
      role: "admin",
      status: "active",
    }),
  });

  const [profilesCount, studentsCount, sessionsCount, attemptsCount] =
    await Promise.all([
      getExactCount("profiles"),
      getExactCount("students"),
      getExactCount("scoring_sessions"),
      getExactCount("scoring_attempts"),
    ]);

  console.log(
    JSON.stringify(
      {
        seededAdmin: {
          id: authUser.id,
          username: adminUsername,
          role: "admin",
          status: "active",
        },
        counts: {
          profiles: profilesCount,
          students: studentsCount,
          scoring_sessions: sessionsCount,
          scoring_attempts: attemptsCount,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
