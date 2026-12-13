import {createHandler} from './suno.ts';

// Derive a service-specific key. No music account or token is shared by visitors.
const secret = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default ||
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!secret) throw Error('Missing server key');
Deno.serve(createHandler(secret));
