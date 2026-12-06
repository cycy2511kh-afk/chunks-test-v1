export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

export function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeUsername(raw: unknown): string {
  return String(raw ?? "").normalize("NFKC").trim().toLowerCase();
}

export function toSyntheticEmail(username: string): string {
  return `${username}@chunks.local`;
}

export interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  role: "admin" | "teacher";
  status: "active" | "inactive";
  created_at: string;
}

export function toUserAccount(row: ProfileRow) {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
  };
}

export function getEnv(name: string): string | undefined {
  const value = Deno.env.get(name)?.trim();
  return value || undefined;
}

export function getPublishableKey(): string {
  const dictRaw = getEnv("SUPABASE_PUBLISHABLE_KEYS");
  if (dictRaw) {
    try {
      const parsed = JSON.parse(dictRaw) as Record<string, string>;
      const first = parsed.default ?? Object.values(parsed)[0];
      if (first) return first;
    } catch {
      // Ignore malformed JSON dictionary and fall through to single key env vars.
    }
  }
  const key = getEnv("SUPABASE_ANON_KEY") ?? getEnv("SUPABASE_PUBLISHABLE_KEY");
  if (!key) {
    throw new Error("Missing SUPABASE_ANON_KEY or publishable key");
  }
  return key;
}
