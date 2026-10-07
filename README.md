הלוגו והכותרת עודכנו לעירוני אעבלין. תורים מבוטלים מוסתרים מהיומן גם למנהל.

# ממשק בעברית · RTL

הממשק מוצג בעברית מימין לשמאל. השבוע מתחיל ביום ראשון ומסתיים בשבת. התאריכים והודעות הממשק בעברית; פרטי התורים שמגיעים מהשירות נשמרים בשפת המקור.

# Daybook · Public calendar and single admin

## Start

Requires Node.js 20+; no packages to install. In this folder run `npm start`, enter the GBooking API token at the hidden terminal prompt, then open http://127.0.0.1:4173.

The calendar is public: visitors do not need an account. Click **Admin sign in** to manage appointments. The default username is `admin`. The requested fixed admin password is configured as a salted hash on the server and remains the same after restart.

For one fixed admin account, set `ADMIN_USER` and `ADMIN_PASSWORD` in the server environment before running `npm start`. An ADMIN_PASSWORD override must contain at least 10 characters. These are calendar login credentials, separate from the GBooking API user/token. No password or token is embedded in frontend source. `.env` files are not loaded automatically.

## Public and admin views

- Public visitors see booked time slots and specialist names. Client names, service details, locations and real appointment IDs are excluded by the server. Cancelled, declined, expired and moved-away slots are not shown publicly.
- The admin sees appointment details and status. Click an appointment, choose **Cancel appointment**, then confirm. The server rechecks business ownership and current status before cancellation.
- Cancellation calls `appointment.cancel_appointment_by_business`. It changes the status to `CANCELLED_BY_BUSINESS` and frees the slot; the historical record remains in GBooking but is hidden from both day and week calendar views, including the admin view. The documented cancellable statuses are `CONFIRMED_BY_BUSINESS` and `CONFIRMED_BY_CLIENT`. GBooking may send notifications according to its settings.
- **New appointment** opens the supplied Hebrew MedMe booking widget in an iframe. Close it after booking to refresh the calendar. A new-tab fallback is also available.
- Booking controls are admin-only in this app. The supplied external widget URL is itself publicly accessible; upstream booking restrictions must be configured in GBooking if required.

## Configuration

| Variable | Default / purpose |
| --- | --- |
| `GBOOKING_BUSINESS_ID` | `4000000009141` |
| `GBOOKING_USER` | `6ac5f31401d0283f3a569426` |
| `GBOOKING_TOKEN` | Server secret; prompted when not set in an interactive terminal |
| `GBOOKING_ENDPOINT` | `https://apiv2.gbooking.ru/rpc` |
| `ADMIN_USER` | `admin` |
| `ADMIN_PASSWORD` | Optional override for the configured fixed password |
| `PORT` | `4173` |
| `HOST` | `127.0.0.1`; use `0.0.0.0` only behind your HTTPS deployment |
| `PUBLIC_ORIGIN` | Exact HTTPS public origin, for example `https://calendar.example.com` |

The booking widget URL is configured for business 4000000009141 in `server.mjs`. Update it as well if changing business.

## Public hosting

The public calendar behavior is implemented, but this archive has not been deployed to an internet host. Run the Node server behind an HTTPS reverse proxy. Set `HOST`, `PUBLIC_ORIGIN`, API credentials and the fixed admin password in your host’s environment/secret store. The proxy must preserve the public Host header. Do not serve only the `dist` directory: authentication and API calls require the Node server. The previous static Sites deployment is not compatible with this server.

Admin sessions use opaque HttpOnly, SameSite=Strict cookies; HTTPS deployments add Secure. Sessions expire after 8 hours and server restarts revoke them. Signing in revokes the previous session, keeping a single active admin login. Mutating requests require the same Origin and a session CSRF token. Failed logins are rate limited. No customer records are saved to browser storage or disk. Sessions and rate limits are in memory, so run one server instance; shared session storage is needed for multiple instances.

## API behavior

All calls POST JSON-RPC to `/rpc`, with the method name in the JSON body. Live route checks confirmed method-specific Swagger URLs return 404; old method-specific endpoint settings are normalized without switching environments.

Listing uses `appointment.get_appointment_by_filter_v2` with `cred: {user, token}`, fixed `business.id`, date filter and pagination starting at page 1, pageSize 250. Every page is read through `result.total`. Requests have a 60-second timeout and a 100-page cap; incomplete responses show an error rather than silently truncating.

Cancellation uses `params: {appointment: {id}}` and accepts only a JSON-RPC `result: true` as success. It never retries a failed mutation automatically. Refresh after an uncertain result before retrying.

Dates preserve business wall-clock values encoded as ISO strings ending in Z; browser offset conversion is not applied. Duration is in minutes. Today selects the computer’s current date.

Documentation: https://swagger-public.stage.gbooking.ru/?urls.primaryName=Medme+Public+Reservation+API

## Verification

Run `npm run check` and `npm test`. Tests use synthetic records and verify public redaction, admin login, logout, CSRF enforcement, business ownership, cancellation payloads and results, pagination and error handling. No real appointment was cancelled during testing. Live account credentials remain unverified in the assistant environment.
