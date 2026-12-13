select cron.schedule(
  'ryadom_withdraw_copyright_posters',
  '* * * * *',
  $job$
    select net.http_post(
      url := endpoint.decrypted_secret,
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Ryadom-Dispatch-Secret', secret.decrypted_secret),
      body := '{}'::jsonb, timeout_milliseconds := 45000
    )
    from vault.decrypted_secrets secret cross join vault.decrypted_secrets endpoint
    where secret.name = 'ryadom_telegram_dispatch_secret' and endpoint.name = 'ryadom_telegram_function_url'
      and exists (
        select 1 from private.poster_withdrawals w where w.withdrawn_at is null
        and (w.lease_until is null or w.lease_until <= statement_timestamp())
      );
  $job$
);
