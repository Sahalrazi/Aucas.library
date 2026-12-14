# AUCAS Library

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

### 3. Set Vercel environment variables

In **Settings → Environment Variables**, set the following for Production:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Neon Postgres connection string |
| `BLOB_READ_WRITE_TOKEN` | Added by the Blob store connection |
| `LIBRARY_USERNAME` | Administrator username |
| `LIBRARY_PASSWORD` | A strong, unique administrator password |
| `LIBRARY_SESSION_SECRET` | A long, random secret (at least 32 characters) |

Keep all secret values out of frontend files and Git. Redeploy after changing variables.

### 4. Deploy and migrate existing browser data

Deploy the latest `main` branch. On the first sign-in with an empty Neon database, use the browser that has the old local library data. It uploads cached members, records, departments, and recycle-bin entries to Neon; existing data-URL photos are uploaded to Blob as part of this migration. Keep the old browser data until migration finishes successfully. Once migrated, signing in from another laptop loads the shared cloud data.

## Local checks

- JavaScript syntax: `node --check app.js`
- Server function tests: `node --test`

A static-only server such as `python -m http.server` cannot serve the login or database APIs.
