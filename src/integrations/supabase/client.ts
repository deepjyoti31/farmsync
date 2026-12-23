import { AuthRetryableFetchError, createClient } from '@supabase/supabase-js';
import { notePasswordRecovery } from '@/lib/passwordRecovery';
import { allowRenewal, SESSION_KEY, sessionAwareFetch, sessionOutOfReach } from '@/lib/storedSession';
import type { Database } from './types';

// Use environment variables for Supabase configuration
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

// Validate environment variables
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error(
    "Missing Supabase environment variables. Please check your .env file."
  );
}

// Before the client is created: it reads the link in the address bar and then clears it.
notePasswordRecovery(window.location.hash);
window.addEventListener('online', allowRenewal);

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storageKey: SESSION_KEY },
  global: { fetch: sessionAwareFetch(SUPABASE_ANON_KEY) },
});

// Every request asks for the session first. With an expired one and no signal,
// each would wait in line for its own 25 seconds of renewal attempts, so say so
// at once. supabase-js goes on renewing the session in the background.
const getSession = supabase.auth.getSession.bind(supabase.auth);
supabase.auth.getSession = async () =>
  sessionOutOfReach()
    ? { data: { session: null }, error: new AuthRetryableFetchError('No connection', 0) }
    : getSession();
