import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const BUCKET = "photos";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabaseConfigured = Boolean(url && publishableKey);

let client: SupabaseClient | null = null;

/** The one Supabase client used in the browser (public publishable key; row-level security does the guarding). */
export function supabase(): SupabaseClient {
  if (!url || !publishableKey) {
    throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }
  client ??= createClient(url, publishableKey, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

/** Public web address of a file in the photos bucket. */
export const photoUrl = (key: string) => supabase().storage.from(BUCKET).getPublicUrl(key).data.publicUrl;

/** True when the signed-in user is listed in the `admins` table. */
export async function isAdmin(): Promise<boolean> {
  const { data } = await supabase().auth.getUser();
  if (!data.user) return false;
  const { data: row } = await supabase().from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return Boolean(row);
}
