import { anonKey, apiError, corsHeaders, enforceRequestLimit, gatewayHeader, gatewaySecret, requestIdentity, supabaseUrl } from '../_shared/data-api.ts';

const methods = new Set(['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE']);
const requestHeaders = ['accept', 'content-type', 'prefer', 'range', 'range-unit'];
const responseHeaders = ['content-type', 'content-range', 'range-unit', 'preference-applied', 'retry-after'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (!methods.has(req.method)) return apiError(405, 'PT405', 'Метод не поддерживается');

  const requestUrl = new URL(req.url);
  const resource = requestUrl.pathname.match(/^(?:\/functions\/v1)?\/data-api\/((?:rpc\/)?[a-z_][a-z0-9_]*)$/)?.[1];
  if (!resource) return apiError(404, 'PT404', 'Запись не найдена');

  try {
    const identity = await requestIdentity(req);
    const limited = await enforceRequestLimit(req, identity.userId);
    if (limited) return limited;
    if (identity.invalid) return apiError(401, 'PT401', 'Войдите через Telegram повторно');

    const upstreamUrl = new URL(supabaseUrl + '/rest/v1/' + resource);
    upstreamUrl.search = requestUrl.search;
    const headers = new Headers({
      apikey: anonKey,
      authorization: 'Bearer ' + identity.bearer,
      [gatewayHeader]: gatewaySecret,
    });
    for (const name of requestHeaders) {
      const value = req.headers.get(name);
      if (value !== null) headers.set(name, value);
    }

    const upstream = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body: req.body,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    const response = new Headers(corsHeaders);
    for (const name of responseHeaders) {
      const value = upstream.headers.get(name);
      if (value !== null) response.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: response });
  } catch {
    return apiError(503, 'PT503', 'API временно недоступен');
  }
});
