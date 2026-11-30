import { createClient } from "@supabase/supabase-js";
import { createFetchWithTimeout } from "./asyncGuards.js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "Missing Supabase configuration. Please check your .env file.",
  );
}

// Upper bound for any Supabase request that does not bring its own
// AbortSignal (auth token refresh, sign-in, sign-out, most queries).
// Without it a refresh that never answers keeps the auth lock held and every
// later auth call (getSession, queries, sign-out) waits behind it.
const REQUEST_TIMEOUT_MS = 30000;

// Create a singleton supabase client to avoid multiple instances.
//
// Auth lock: supabase-js uses the navigator.locks lock ("lock:sb-…-auth-token")
// whenever `lock` is not set (an earlier `lock: null` here did NOT disable it).
// That lock already gives up after 10 s (lockAcquireTimeout default), so a lock
// held by another window cannot block this one forever. A custom `lock` would
// not help with a hang inside this tab: GoTrueClient queues nested auth calls
// on its own in-memory queue while the lock is held, without calling `lock`
// again. The fix for that is in SupabaseAuthContext: the onAuthStateChange
// callback never awaits a Supabase call.
export const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    storage: window.localStorage,
  },
  global: {
    headers: {
      'X-Client-Info': 'timetracker-app'
    },
    fetch: createFetchWithTimeout((...args) => fetch(...args), REQUEST_TIMEOUT_MS),
  }
});
