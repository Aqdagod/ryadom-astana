export interface TelegramMessage {
  chat_id: string;
  text: string;
  reply_markup?: { inline_keyboard: ({ text: string; url: string } | { text: string; web_app: { url: string } })[][] };
}

interface Delivery {
  outcome: 'sent' | 'failed' | 'retry';
  error?: string;
  retryAfter?: number;
}

export async function telegramSend(message: TelegramMessage): Promise<Delivery> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  const origin = Deno.env.get('TELEGRAM_API_ORIGIN') ?? 'https://api.telegram.org';

  try {
    const target = new URL('/bot' + token + '/sendMessage', origin);
    const response = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(5000),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.ok === true) return { outcome: 'sent' };

    const code = typeof data?.error_code === 'number' ? data.error_code : response.status;
    const retry = code === 429 || code >= 500 || (response.ok && !data);
    const seconds = data?.parameters?.retry_after;
    return {
      outcome: retry ? 'retry' : 'failed',
      error: 'telegram_' + code,
      retryAfter: Number.isInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : undefined,
    };
  } catch {
    return { outcome: 'retry', error: 'telegram_network_error' };
  }
}
