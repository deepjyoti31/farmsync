# Deployment

A FarmSync deployment has three parts:

1. **The web app**: static files from `npm run build`, served by any static host.
2. **The database**: a Supabase project with all migrations applied.
3. **Edge functions**: `get-weather`, `ingest-telemetry`, `send-alerts` and `fetch-mandi-prices`, deployed to the same Supabase project.

## 1. Database

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push
```

In the Supabase dashboard:

- **Authentication > URL Configuration**: set the Site URL to your production domain, and add `https://<your-domain>/reset-password` to the redirect URLs, so confirmation and password emails link to the right place.
- **Authentication > Emails > SMTP Settings**: set up your own mail server. Supabase's built-in one is for trying things out: it sends only a few emails an hour, which password resets quickly use up.
- **Authentication > Providers > Email**: decide whether email confirmation is required.

## 2. Edge functions

```bash
npx supabase secrets set WEATHER_API_KEY=<weatherapi-key> --project-ref <project-ref>
npx supabase functions deploy get-weather --project-ref <project-ref>
npx supabase functions deploy ingest-telemetry --project-ref <project-ref>
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically; do not set them yourself.

## 3. Web app

Build with production environment variables:

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co \
VITE_SUPABASE_ANON_KEY=<anon-public-key> \
VITE_MAPBOX_ACCESS_TOKEN=<mapbox-public-token> \
npm run build
```

Upload `dist/` to your host. Because FarmSync is a single-page app, the host must serve `index.html` for unknown paths so deep links such as `/dashboard/crops` work.

### Vercel

- Framework preset: **Vite**. Build command `npm run build`, output directory `dist`.
- Add the three `VITE_` variables under **Settings > Environment Variables**.
- Add a `vercel.json` with an SPA rewrite:

  ```json
  { "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }
  ```

### Netlify

- Build command `npm run build`, publish directory `dist`.
- Add the `VITE_` variables under **Site configuration > Environment variables**.
- Add `public/_redirects` containing:

  ```text
  /*    /index.html   200
  ```

### Cloudflare Pages

- Build command `npm run build`, output directory `dist`, and the `VITE_` variables as build environment variables.
- Cloudflare Pages serves `index.html` for unmatched routes in SPA projects by default.

## 4. Alerts on phones

Optional. With this, people can switch on alerts in **Settings > Notifications** that arrive while the app is closed. Without it, that switch is not shown and alerts appear only in the app.

Make the keys that identify your installation to the browsers' push services:

```bash
node scripts/vapid-keys.mjs
```

Give them to the function, with an address the push services can reach you at and a long random password for the schedule:

```bash
npx supabase secrets set --project-ref <project-ref> \
  VAPID_PUBLIC_KEY=<public-key> \
  VAPID_PRIVATE_KEY=<private-key> \
  VAPID_SUBJECT=mailto:<your-address> \
  CRON_SECRET=<random-password>
```

Deploy it. The function checks callers itself, so Supabase's own check has to be off:

```bash
npx supabase functions deploy send-alerts --no-verify-jwt --project-ref <project-ref>
```

Build the web app with `VITE_VAPID_PUBLIC_KEY=<public-key>` next to the other variables. If you change the keys later, everyone has to switch alerts on again.

Then run this once in the SQL editor of the Supabase dashboard. It calls the function every hour; the function itself sends only at 6, 12 and 17 o'clock where each person is.

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<random-password>', 'cron_secret');

select cron.schedule('send-alerts', '0 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    timeout_milliseconds := 60000
  );
$$);
```

To see that it works, switch alerts on in Settings and tap **Send a test alert**. The answers of the hourly calls are in the table `net._http_response`, and what the function did is in its logs in the dashboard.

On iPhones and iPads this works only after adding FarmSync to the home screen; Settings says so there.

## 5. Mandi prices

Optional, for farms in India. Without it the price board shows four example prices, marked as such.

1. Create a free account on [data.gov.in](https://www.data.gov.in) and copy the API key from **My Account**. The sample key shown in its documentation returns only ten prices at a time and does not work here.
2. Store the key. `CRON_SECRET` is the same as for alerts on phones; set it here if you skipped those.

   ```bash
   npx supabase secrets set --project-ref <project-ref> DATA_GOV_IN_API_KEY=<key> CRON_SECRET=<random-password>
   ```

3. Deploy the function:

   ```bash
   npx supabase functions deploy fetch-mandi-prices --no-verify-jwt --project-ref <project-ref>
   ```

4. Run this once in the SQL editor. The first four lines are needed only if you skipped alerts on phones. Prices are entered during the day in India, so it loads them at 14:00, 18:00 and 22:00 there.

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<random-password>', 'cron_secret');

   select cron.schedule('fetch-mandi-prices', '30 8,12,16 * * *', $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/fetch-mandi-prices',
       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
       timeout_milliseconds := 150000
     );
   $$);
   ```

To load prices right away, call it yourself. It answers with the states it found, how many prices it read and how many it saved:

```bash
curl -X POST -H "x-cron-secret: <random-password>" https://<project-ref>.supabase.co/functions/v1/fetch-mandi-prices
```

Only prices from states people farm in are kept, for 45 days. The state is the one written on each farm.

## Production checklist

- [ ] All migrations applied (`npx supabase migration list` shows no pending files)
- [ ] `scripts/test-db.sh` passes on the release commit (CI does this)
- [ ] Only public keys in `VITE_` variables; the service role key is never in the frontend
- [ ] Mapbox token restricted to your production domain in the Mapbox dashboard
- [ ] Supabase Auth Site URL and redirect URLs point at the production domain, including `/reset-password`
- [ ] `WEATHER_API_KEY` set as a function secret and the edge functions deployed
- [ ] A test alert arrives on a phone, if you set up alerts on phones
- [ ] HTTPS enabled (required for the PWA service worker)
- [ ] Database backups enabled for your Supabase plan

## Updating

1. Merge to `main` once CI is green.
2. Apply new migrations with `npx supabase db push` **before** deploying the web app, so the new frontend never queries columns that do not exist yet.
3. Redeploy edge functions if anything under `supabase/functions/` changed.
4. Deploy the web app. The service worker updates installed PWAs automatically on their next visit.
