// Supabase connection for syncing between devices.
// Both values are in the Supabase dashboard under Project Settings → API (or "Connect").
// The publishable/anon key is meant to be public; the table is protected by row level security.
export const SUPABASE_URL = 'https://wgriktriwctwziomqstt.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_gYFtTyo5peiV1kTPvNEmTQ_1f2viMv8';

// Internal name of the Strava function in Supabase (shown in its address: /functions/v1/<name>).
export const STRAVA_FUNCTION = 'clever-handler';
