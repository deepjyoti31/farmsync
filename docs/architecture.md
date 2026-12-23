# Architecture

FarmSync is a single-page React application backed by Supabase. There is no custom application server:
the browser talks to Supabase directly, and PostgreSQL Row Level Security decides what each user may read or write.
Two small edge functions handle the cases where a secret must stay on the server.

```mermaid
flowchart LR
    subgraph Browser["Browser / installed PWA"]
        UI["React pages<br/>(lazy-loaded per route)"]
        RQ["TanStack Query cache<br/>(persisted to localStorage)"]
        SW["Service worker<br/>(Workbox precache)"]
        UI <--> RQ
    end

    subgraph Supabase
        AUTH["Auth"]
        PG[("PostgreSQL<br/>+ Row Level Security")]
        WX["Edge function<br/>get-weather"]
        IN["Edge function<br/>ingest-telemetry"]
    end

    RQ -- "supabase-js (anon key + user JWT)" --> PG
    UI -- "sign in / sign up" --> AUTH
    UI -- "functions.invoke" --> WX
    WX -- "server-side API key" --> WAPI["WeatherAPI.com"]
    DEV["IoT devices"] -- "HTTPS + device API key" --> IN
    IN -- "service role" --> PG
    UI -- "map tiles" --> MB["Mapbox"]
```

## Frontend

| Concern | Where | Notes |
| --- | --- | --- |
| Entry point | `src/main.tsx` | Shows a setup screen if Supabase env vars are missing, otherwise loads `App` |
| Routing | `src/App.tsx` | Public routes (`/landing`, `/login`, `/signup`, `/forgot-password`, `/reset-password`) and protected routes under `/dashboard`. Every page is `React.lazy` loaded |
| Layout | `src/components/layout` | Sidebar, top bar, organization switcher, notifications, language switcher |
| Auth and tenancy | `src/contexts/AuthContext.tsx` | Session, the user's organizations, the selected organization and the user's role in it |
| Data access | `@tanstack/react-query` + `src/integrations/supabase/client.ts` | Queries call Supabase directly; query keys include the selected farm so switching farms refetches |
| Money per crop | `src/lib/cropProfit.ts` | An entry can be linked to a planting (`financial_transactions.field_crop_id`); Analytics adds them up per planting, crop or field. Entries without a link belong to the farm as a whole and are listed separately, not spread over the crops |
| Mandi prices | `src/hooks/useMandiPrices.ts`, `src/components/market/MandiPrices.tsx` | A state has over a thousand prices a day, so the database sums them up per crop (`mandi_board()`), and single markets are loaded 200 at a time |
| Pure logic | `src/lib` | Unit conversion, yield maths, market price summaries, telemetry shaping, CSV export, date ranges, compliance checks. Covered by Vitest |
| UI primitives | `src/components/ui` | shadcn/ui components. Treat as vendored code; prefer composing over editing |

### Conventions

- **Pages own their queries.** A page fetches what it shows with `useQuery`, keyed by the inputs that change the result (for example `['analytics_yield', selectedFarmId]`). Mutations invalidate the matching keys.
- **Business rules go in `src/lib`.** If logic can be expressed as a function of plain data, put it in `src/lib` with a test, and keep the component thin. This is how yield per hectare, loan EMIs and market trends are implemented.
- **Read everything a total is computed from.** Supabase returns at most 1,000 rows per request and does not say when it cut a list off. Use `fetchAllRows` (`src/lib/fetchAllRows.ts`) for lists that grow without limit and feed a sum or a chart.
- **Generated types.** `src/integrations/supabase/types.ts` mirrors the database schema. Regenerate it after a migration rather than editing it by hand.
- **No fake data in the UI.** When a table is empty, show an empty state that explains how to add data. Where sample data is unavoidable (the mandi price board before prices are loaded) it is visibly labelled.

## Multi-tenancy and roles

Every user gets a **personal workspace** (an `organizations` row with `is_personal = true`) when they sign up. Users can create **team** organizations, such as a family farm or a cooperative, and invite others with one of four roles:

| Role | Read farm data | Write farm data | Manage loans and insurance | Manage members |
| --- | --- | --- | --- | --- |
| owner | Yes | Yes | Yes | Yes |
| admin | Yes | Yes | Yes | Yes |
| editor | Yes | Yes | No | No |
| viewer | Yes | No | No | No |

A farm belongs to the user who created it and optionally to one organization. Members of that organization get access according to their role. These rules are enforced by RLS policies in the database, not just hidden in the UI. See [database.md](database.md) for details.

## Offline behaviour

- The service worker precaches the app shell and all route chunks, so the app opens without a connection once installed.
- TanStack Query persists its cache to `localStorage` for 14 days after the app was last used, so previously viewed lists and dashboards render offline (`src/lib/offlineCache.ts`). Forecasts are shown for 24 hours only.
- A session whose access token ran out stays usable without a signal: the app opens with the copy saved on the device and renews it when the connection returns (`src/lib/storedSession.ts`). A session that was signed out or revoked is removed from the device and does not come back.
- A query must throw when a request fails, never return an empty result: an empty result would replace the records saved for offline use.
- Everyday records can be saved without a signal: tasks, money, plantings and harvests, stock, animal health and production, input and water logs. `saveRow` (`src/lib/outbox.ts`) sends a change, or keeps it in the outbox on the device when the server cannot be reached. The outbox is sent in order when the connection returns; anything the server refuses is listed with the reason, to try again or discard.
  - New rows get their id on the device, so sending one twice cannot create a duplicate.
  - Lists show waiting changes through `usePendingRows`, which merges them into what the server returned.
  - A later change wins over an earlier one, column by column. There is no merging of two people's edits to the same field.
  - The outbox belongs to the user, survives signing out, and is not shown to or sent for anyone else.
- Farms, fields, machines and animals can only be added or edited with a connection, and so can deletes.
- Lists that forms choose from (categories, crops, fields) are loaded when the app opens (`src/lib/referenceData.ts`), so forms can be filled in offline.

## Internationalisation

Every text on screen comes from `public/locales/<lang>/translation.json`, in English, Hindi, Spanish, French, Chinese and Arabic. The language is detected from the query string, cookie, local storage or browser, and can be changed in the top bar and in Settings. All languages are stored with the app, so it also opens without a signal in each of them.

- Components and helpers call `t` from `i18next` directly. `src/components/providers/LanguageScope.tsx` starts the app afresh when the language changes, so nothing on screen outlives the change. Labels defined at module level are getters (`get label() { return t('...') }`), because the texts are not loaded yet when the module is.
- Values stored in the database (categories, crops, animals, units, statuses, weather conditions) stay in English there and are shown with `named(value)` from `src/lib/names.ts`. What people typed themselves is not in its list and is shown as it is.
- `src/lib/dateLocale.ts` sets the language of dates for date-fns.
- Arabic is laid out from right to left. Use the start and end classes (`ms-`, `pe-`, `start-`, `text-end`), not left and right ones. Charts and maps keep their direction (`src/index.css`).
- CSV files and the audit PDF are in English in every language. Names in other scripts are drawn by the browser and placed in the PDF as pictures (`src/lib/pdf/anyScript.ts`), because jsPDF cannot join or reorder letters.
- `src/locales.test.ts` fails when a language lacks a text, a plural form or a filled-in value, or when the code asks for a text that does not exist. `e2e/languages.spec.ts` looks for English texts left on the everyday screens.

## Edge functions

| Function | Called by | Purpose |
| --- | --- | --- |
| `get-weather` | Weather page and dashboard widget, with the user's JWT | Proxies WeatherAPI.com so the API key never reaches the browser |
| `send-alerts` | A schedule in the database, every hour | Brings the alerts of people who want them on a device up to date, and sends what is new. See [below](#alerts-while-the-app-is-closed) |
| `fetch-mandi-prices` | A schedule in the database, three times a day | Loads the government's mandi prices for the states people farm in. See [deployment.md](deployment.md#5-mandi-prices) |
| `ingest-telemetry` | IoT devices | Authenticates a device by its API key and inserts a telemetry row using the service role. See [iot-integration.md](iot-integration.md) |

### Alerts while the app is closed

- A device is stored in `push_subscriptions` when someone switches alerts on (`src/lib/push.ts`), and removed when they switch them off or sign out.
- `supabase/functions/send-alerts/run.ts` decides who gets what and when, without touching the network, so it is unit tested. It calls `refresh_alerts_for()`, which is `refresh_alerts()` in the name of a user, and adds weather alerts from the forecast.
- Dangerous weather is defined once, in `supabase/functions/_shared/dangerousWeather.ts`, for the app and the function.
- The message holds what an alert is about, not its text. `public/push-worker.js`, part of the service worker, puts it into words from the stored translation files. A test compares every alert in every language with the one in the app.
- Encryption and signing (`_shared/webPush.ts`) use only WebCrypto and are tested with the example of RFC 8291.

## Build

Vite produces hashed, code-split assets. Large libraries (Mapbox GL, Recharts, Supabase, React) are split into separate long-cached chunks configured in `vite.config.ts`, so the initial download is around 130 kB of application JavaScript plus shared vendor chunks, and Mapbox is fetched only on pages that show a map.
