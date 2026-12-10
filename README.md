# AUCAS Library

## Persistent storage on Vercel

The browser's `localStorage` is only used as a temporary cache. Shared data is stored in Supabase so members and book records are available on every device.

### 1. Create the Supabase database

1. Create a Supabase project.
2. Open **SQL Editor** and run [`supabase/schema.sql`](./supabase/schema.sql).
3. Copy the project URL and the **service_role** key from **Project Settings → API**. Keep the service role key private; it is only used by Vercel server functions.

### 2. Configure Vercel

In the Vercel project, open **Settings → Environment Variables** and add:

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key |
| `LIBRARY_USERNAME` | Administrator username |
| `LIBRARY_PASSWORD` | A strong, unique administrator password |
| `LIBRARY_SESSION_SECRET` | A long, random secret (at least 32 characters) |

Use the same values for Production and Preview if both deployments need database access. Do not put these secrets in frontend files or commit them. After adding or changing variables, redeploy the Vercel project.

### 3. Deploy and migrate existing browser data

Push/deploy this project to Vercel. For the first sign-in after configuring Supabase, use the browser that currently has the old library data. If the new database is empty, the app copies that browser's cached members, records, departments, and recycle bin to Supabase. A device with no cached data will not initialize an empty database simply by signing in. Other devices then load the shared cloud data when they sign in.

The app also uploads new member photos to the Supabase `library-photos` bucket. Existing photos stored in the old browser are uploaded to the bucket as part of the initial migration. Keep the old browser data until migration finishes successfully.

## Local checks

- JavaScript syntax: `node --check app.js`
- Server function tests: `node --test`

The serverless API requires the Vercel environment variables above. A static-only server such as `python -m http.server` cannot provide the login or database API.
