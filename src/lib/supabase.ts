import { createClient } from '@supabase/supabase-js';

const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined;
const supabaseUrl = env?.VITE_SUPABASE_URL || '';
const supabaseAnonKey = env?.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

const backend = (supabaseUrl || 'https://placeholder.supabase.co').replace(/\/+$/, '');
const restPrefix = backend + '/rest/v1/';
const functionsPrefix = backend + '/functions/v1/data-api/';

const dataGatewayFetch: typeof fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith(restPrefix)) return fetch(input, init);
  const throughGateway = functionsPrefix + url.slice(restPrefix.length);
  return input instanceof Request
    ? fetch(new Request(throughGateway, new Request(input, init)))
    : fetch(throughGateway, init);
};

export const supabase = createClient(
  backend,
  supabaseAnonKey || 'placeholder-anon-key',
  { global: { fetch: dataGatewayFetch } },
);
