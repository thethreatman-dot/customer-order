# Customer Orders & Subsidy Invoice Manager (Vercel version)

Same app, but fast: static page from Vercel CDN + serverless API + Postgres (Neon, free).

## Deploy (one time, ~10 min)
1. Put this folder in a GitHub repo (or use `npm i -g vercel` and run `vercel` inside the folder).
2. vercel.com -> Add New -> Project -> import the repo -> Deploy.
3. Project -> Storage -> Create Database -> Neon (Postgres, Free). Pick the region nearest India (Singapore) and connect it to the project. This adds DATABASE_URL automatically.
4. Project -> Settings -> Environment Variables -> add APP_PASSWORD = (your password).
5. Deployments -> Redeploy. Open the URL, enter the password. Tables and default settings are created automatically on first load.
6. If your DB region is Mumbai, change "sin1" to "bom1" in vercel.json.

## Notes
- Invoices: generate, then "Open / Print Invoice" -> Print / Save as PDF. Settings -> choose fields + cell mapping works the same (A1 style cells, layout is the 6-column grid A-F).
- Documents are stored in the database (max 3 MB; photos are auto-compressed).
- Data from the old Google Sheet is NOT copied automatically.
