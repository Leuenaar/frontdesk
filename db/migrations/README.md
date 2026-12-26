# Database (optional)

Frontdesk stores bookings in files under `data/` by default (`STORE=file`). That is enough for one server.

To keep bookings in Supabase instead:

1. Open the Supabase SQL Editor and run `001_frontdesk.sql` once (running it twice is safe).
2. In `.env` set `STORE=supabase`, `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` (the service_role key, server only).
3. Restart the server.

The tables have row level security on and no policies, so only the service_role key can read or write them. Knowledge (FAQ, prices) never goes to the database: it lives in `tenants/<slug>/` and is indexed in memory at start.
