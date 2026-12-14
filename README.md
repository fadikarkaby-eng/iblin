הלוגו והכותרת עודכנו לעירוני אעבלין. תורים מבוטלים מוסתרים מהיומן גם למנהל.

# ממשק בעברית · RTL

הממשק מוצג בעברית מימין לשמאל. השבוע מתחיל ביום ראשון ומסתיים בשבת. התאריכים והודעות הממשק בעברית; פרטי התורים שמגיעים מהשירות נשמרים בשפת המקור.

# Daybook · Public calendar and single admin

## Start

Requires Node.js 20+; no packages to install. In this folder run `npm start`, enter the GBooking API token at the hidden terminal prompt, then open http://127.0.0.1:4173.

The calendar is public: visitors do not need an account. Click **Admin sign in** to manage appointments. The default username is `admin`. The requested fixed admin password is configured as a salted hash on the server and remains the same after restart.

For one fixed admin account, set `ADMIN_USER` and `ADMIN_PASSWORD` in the server environment before running `npm start`. An ADMIN_PASSWORD override must contain at least 10 characters. These are calendar login credentials, separate from the GBooking API user/token. No password or token is embedded in frontend source. `.env` files are not loaded automatically.

## Public and admin views

- Public visitors see time slots, service (taxonomy) titles and client display names, as requested. Specialist names, other client data, locations and real appointment IDs are excluded from the public response. Cancelled, declined, expired and moved-away slots are not shown publicly.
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

## Deploy on a Linux server with Nginx and Certbot

The following example uses Ubuntu/Debian and a domain that already points to the server's public IP address. Replace `calendar.example.com` with the real domain throughout.

1. Install Node.js 20 or newer, Nginx and Certbot:

```bash
sudo apt update
sudo apt install -y ca-certificates curl nginx certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version
```

2. Create an application user and place the project in `/opt/daybook`:

```bash
sudo useradd --system --home /opt/daybook --shell /usr/sbin/nologin daybook
sudo mkdir -p /opt/daybook
sudo cp -a . /opt/daybook/
sudo chown -R daybook:daybook /opt/daybook
cd /opt/daybook
npm run check
```

3. Create `/etc/daybook.env` with server secrets and public configuration:

```bash
sudo install -m 600 /dev/null /etc/daybook.env
sudoedit /etc/daybook.env
```

Use these entries:

```env
GBOOKING_BUSINESS_ID=4000000009141
GBOOKING_USER=6ac5f31401d0283f3a569426
GBOOKING_TOKEN=replace-with-the-real-gbooking-token
GBOOKING_ENDPOINT=https://apiv2.gbooking.ru/rpc
ADMIN_USER=admin
ADMIN_PASSWORD=Iblin@2026
PUBLIC_ORIGIN=https://calendar.example.com
PORT=4173
HOST=127.0.0.1
```

`PUBLIC_ORIGIN` must exactly match the HTTPS origin and must not contain a trailing slash. `ADMIN_PASSWORD` is an environment override; use a new secret for a public deployment. Do not commit this file.

4. Create `/etc/systemd/system/daybook.service`:

```ini
[Unit]
Description=Daybook calendar
After=network.target

[Service]
Type=simple
User=daybook
WorkingDirectory=/opt/daybook
EnvironmentFile=/etc/daybook.env
ExecStart=/usr/bin/node server.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Enable and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now daybook
sudo systemctl status daybook --no-pager
sudo journalctl -u daybook -n 50 --no-pager
```

5. Create an initial Nginx server block at `/etc/nginx/sites-available/daybook`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name calendar.example.com;

    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Host $host;
    }
}
```

Enable it, test Nginx, and open ports 80 and 443:

```bash
sudo ln -s /etc/nginx/sites-available/daybook /etc/nginx/sites-enabled/daybook
sudo nginx -t
sudo systemctl reload nginx
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

Skip `ufw enable` if the host firewall is managed by a cloud provider or hosting panel.

6. Obtain and install the TLS certificate:

```bash
sudo certbot --nginx -d calendar.example.com
sudo systemctl reload nginx
```

Certbot should redirect HTTP to HTTPS and enable renewal. Verify renewal and confirm the HTTPS page:

```bash
sudo certbot renew --dry-run
curl -I https://calendar.example.com
```

Open `https://calendar.example.com` and sign in with `ADMIN_USER` and `ADMIN_PASSWORD`.

For later application updates, replace `/opt/daybook` from a trusted copy, preserve `/etc/daybook.env`, and restart:

```bash
sudo chown -R daybook:daybook /opt/daybook
sudo systemctl restart daybook
sudo systemctl status daybook --no-pager
```

Admin sessions use opaque HttpOnly, SameSite=Strict cookies; HTTPS deployments add Secure. Sessions expire after 8 hours and server restarts revoke them. Signing in revokes the previous session, keeping a single active admin login. Mutating requests require the same Origin and a session CSRF token. Failed logins are rate limited. No customer records are saved to browser storage or disk. Sessions and rate limits are in memory, so run one server instance; shared session storage is needed for multiple instances.

## API behavior

All calls POST JSON-RPC to `/rpc`, with the method name in the JSON body. Live route checks confirmed method-specific Swagger URLs return 404; old method-specific endpoint settings are normalized without switching environments.

Listing uses `appointment.get_appointment_by_filter_v2` with `cred: {user, token}`, fixed `business.id`, date filter and pagination starting at page 1, pageSize 250. Every page is read through `result.total`. Requests have a 60-second timeout and a 100-page cap; incomplete responses show an error rather than silently truncating.

Cancellation uses `params: {appointment: {id}}` and accepts only a JSON-RPC `result: true` as success. It never retries a failed mutation automatically. Refresh after an uncertain result before retrying.

Dates preserve business wall-clock values encoded as ISO strings ending in Z; browser offset conversion is not applied. Duration is in minutes. Today selects the computer’s current date.

Documentation: https://swagger-public.stage.gbooking.ru/?urls.primaryName=Medme+Public+Reservation+API

## Verification

Run `npm run check` and `npm test`. Tests use synthetic records and verify public redaction, admin login, logout, CSRF enforcement, business ownership, cancellation payloads and results, pagination and error handling. No real appointment was cancelled during testing. Live account credentials remain unverified in the assistant environment.
