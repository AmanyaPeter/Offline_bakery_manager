import { createClient } from "@supabase/supabase-js";
import type { Transport } from "./sync";
const env = (import.meta as any).env;
export const googleCallbackPath = "/auth/callback";

const sessionMemory = new Map<string, string>();

function tabAuthKey() {
  const key = "bakery-auth-tab";
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const value =
      key + "-" + crypto.getRandomValues(new Uint32Array(2)).join("-");
    window.sessionStorage.setItem(key, value);
    return value;
  } catch {
    return key;
  }
}
// A Google redirect reloads the app. Only the one-time verifier needs to survive.
function readVerifier(key: string) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

const authStorage = {
  getItem(key: string) {
    return key.endsWith("-code-verifier")
      ? readVerifier(key)
      : (sessionMemory.get(key) ?? null);
  },
  setItem(key: string, value: string) {
    if (key.endsWith("-code-verifier"))
      window.sessionStorage.setItem(key, value);
    else sessionMemory.set(key, value);
  },
  removeItem(key: string) {
    if (key.endsWith("-code-verifier")) {
      if (readVerifier(key) !== null) window.sessionStorage.removeItem(key);
    } else sessionMemory.delete(key);
  },
};
export const supabase =
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
    ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
        auth: {
          flowType: "pkce",
          storage: authStorage,
          storageKey: tabAuthKey(),
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
export async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (!supabase)
    throw new Error("Supabase is not configured. Follow the deployment guide.");
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const transport: Transport = {
  push: (events) => rpc("push_events", { batch: events }),
  pull: (cursor) => rpc("pull_events", { after_seq: cursor }),
};
