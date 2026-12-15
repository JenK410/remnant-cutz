# Remnant Cutz

Responsive public website and PostgreSQL-backed appointment request and owner management app. The customer calendar and the owner tools use one database. Appointment starts reserve a 105-minute interval (90 minutes of service plus a 15-minute reset). Pending and confirmed requests participate in a PostgreSQL exclusion constraint, which prevents overlapping reservations even when simultaneous requests reach the server.

## Local setup

Requirements: Node.js 20+, PostgreSQL 14+, and permission to install the PostgreSQL `btree_gist` extension. For an existing database, apply `db/update-business-profile.sql` after the schema to use these current hours and prices, `db/update-custom-booking-settings.sql` to enable custom appointment lengths and buffers, and `db/owner-first-password.sql` to enable one-time password setup.

1. Create a PostgreSQL database named `remnant_cutz`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, the production site origin/timezone.
3. Apply the schema: `psql "$DATABASE_URL" -f db/schema.sql`.
4. Install and run: `npm install` then `npm start`.
5. In a separate shell with the same environment, create or reset Jun's private owner account: `npm run owner:create`. The default owner email is `remnantcutz@gmail.com`. The command prints a one-time setup link for the owner to choose their first password; the password is stored as a one-way hash. Set `APP_ORIGIN` so the link points at the deployed app. This is an administrative CLI setup; there is no public registration route.
6. Open `/` for the public site and `/owner` for the private sign-in.

For a public deployment, connect the GitHub repository to Vercel and attach a Neon PostgreSQL database. Configure `DATABASE_URL`, `NODE_ENV=production`, `APP_ORIGIN`, and `BUSINESS_TIMEZONE=America/Chicago` in the Vercel project. The application exports its Express instance for serverless hosting while retaining `npm start` for local use. Configure either SMTP variables or `RESEND_API_KEY` and `RESEND_FROM` for email. Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` for free owner browser push alerts. The owner subscribes each device from Business settings; iPhone users must add the site to the Home Screen before enabling push. The owner can review requests on the separate Pending requests page and approve or decline them. Services can be added and edited from Services & prices.

For an existing Neon database, apply `db/add-service-management-notifications.sql` to add the owner phone field and set the owner alert address before deploying this change. The app sends a booking receipt to the customer and alerts the owner through whichever provider is enabled. Owner approval and decline emails use the same configured email provider.

`vercel.json` deploys the Express application in the US East region close to the configured Neon database.

## Scheduling behavior

Configured hours: Sunday 8 AM–2 PM; Monday 10 AM–2 PM and 3 PM–7 PM; Tuesday closed; Wednesday 10 AM–2 PM and 3 PM–7:30 PM; Thursday 9 AM–2 PM and 3 PM–9 PM; Friday 9 AM–2 PM and 3 PM–10 PM; Saturday closed. Prices: Cutz from $50, Bald Head & Beard from $55, Haircuts & Beard from $65. The owner can change each weekday, block date/time ranges, set lead time and the advance booking window, and change the timezone. Availability is computed server-side. Pending requests reserve their intervals and expire based on the configured age when the availability endpoint is next used. Confirmed requests continue to reserve time. Declined and cancelled requests release it. The PostgreSQL exclusion constraint is the final concurrent-booking guard.

The owner workspace uses distinct linked pages for pending requests, appointments, schedule, service pricing, and business settings. It can approve or decline pending requests, configure split weekly hours and date/time closures, add public services, and edit service names, descriptions, starting prices, and visibility. Appointment duration, reset buffer, booking notice/window, time zone, shop identity, and policy are configurable. Duration and buffer feed into availability generation and the server booking checks. Appointment records and owner notes are only returned after a server-authorized owner session. Public endpoints expose active service descriptions and unoccupied time labels only.

## Static public site

`site/` contains the static preview assets. Use the Vercel hosted Express app for live booking: its date picker returns only dates and times that are currently unbooked and fit the business schedule. The GitHub Pages preview does not run the booking API.

## Deployment configuration still required

- PostgreSQL connection and deployment host/domain.
- Jun's owner account, created with the CLI.
- Email provider credentials and verified sender address (SMTP or Resend).
- VAPID keys and an owner device subscription for free web-push alerts.
- Confirm the street address, business phone, and customer cancellation policy. The supplied brief contains Huntsville but no street address or business phone, so the site does not invent either.
- Password reset delivery, scheduled appointment reminders, and rescheduling/customer cancellation flows are not implemented in this first cut.

Never commit `.env`, database credentials, or customer data. The `.env.example` file contains placeholders only.




