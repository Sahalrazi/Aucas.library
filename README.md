# AUCAS Library

## Demo mode

The app opens directly in demo mode without a login screen or external account setup. Student details, circulation records, departments, books, and uploaded photos are synchronized through Neon and Vercel Blob when their environment variables are configured. Browser `localStorage` is a fallback cache and preserves edits if cloud sync is temporarily unavailable. Set `DEMO_PUBLIC_MODE=false` to require signed-in access.

## Dashboard and reports

The dashboard combines library totals, monthly issue/return activity, department borrowing, borrowing trends, recent transactions, and quick actions. Library reports can be filtered by week, month, status, department, or a custom date range and downloaded as a PDF. Student lists can be exported by department as CSV. Dashboard colours and dark mode are available under Settings.

## Shared data on Vercel

The app stores shared members, book records, departments, and recycle-bin entries in Neon Postgres. Photos are stored in Vercel Blob. Browser `localStorage` is a cache and a source for the one-time migration from the old version.

### 1. Create a free Neon database

1. Create a Neon account and a Free project at [neon.com](https://neon.com/).
2. Open the Neon SQL Editor and run [`neon/schema.sql`](./neon/schema.sql).
3. Copy the Postgres connection string from **Connect**. It must remain server-side.

Neon's Free plan currently includes 1 GB of storage and 100 CU-hours per project. Check Neon’s current [pricing and limits](https://neon.com/pricing) before use.

### 2. Connect Vercel Blob

In the `aucas-library` Vercel project, open **Storage → Create Storage → Blob**. Create a **private** store for member photos and add a read-write token environment variable. This sets `BLOB_READ_WRITE_TOKEN` for the connected environments. The app serves photos through its authenticated API so they are not publicly accessible.

Vercel Hobby currently includes monthly Blob quotas. Check [Vercel Blob pricing](https://vercel.com/docs/vercel-blob/usage-and-pricing); usage beyond included quotas may be limited or billed according to your plan.

### 3. Set up the library access code

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Neon Postgres connection string |
| `BLOB_READ_WRITE_TOKEN` | Added by the Blob store connection |
| `LIBRARY_ACCESS_CODE` | Private random code, at least 24 characters |
| `LIBRARY_SESSION_SECRET` | Private random value, at least 32 characters |

Add these in **Vercel → Project → Settings → Environment Variables**, for the environment you use (Production or Preview), then redeploy. Keep both secrets private and out of Git. Do not use the example code or a code shared in chat/screenshots; generate a new private code. Login is one access-code field—no username, phone number, registration, or OTP.

The session-signing value is also required because API requests use short-lived signed sessions. Use a separate Neon database for Preview testing if you do not want test library changes to affect Production.

On the first sign-in with an empty Neon database, use the browser that has the old local library data. It uploads cached members, records, departments, and recycle-bin entries to Neon; existing data-URL photos are uploaded to Blob as part of this migration. Keep the old browser data until migration finishes successfully. Once migrated, signing in from another laptop loads the shared cloud data.

## Local checks

- JavaScript syntax: `node --check app.js`
- Server function tests: `node --test`

A static-only server such as `python -m http.server` cannot serve the login or database APIs.
