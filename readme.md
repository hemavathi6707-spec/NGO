# Goodhands — Volunteer Management System

A responsive volunteer management app for NGOs, with event planning, attendance tracking, service certificates, and activity reports.

## What’s included

- Separate NGO admin and volunteer workspaces with role-based API access.
- Admin event creation, editing, cancellation, registration rosters, and attendance entry.
- Volunteer registration, event search and signup/withdrawal, profile management, and attendance history.
- QR check-in for signed-in volunteers, with camera scanning and manual event selection fallback. Check-in is limited to registered volunteers, once per event, within a window from 3 hours before to 24 hours after the event. QR codes improve convenience but do not prevent proxy attendance; organizers can verify presence in person.
- Date/event-filtered attendance reports, CSV export, browser print/save-as-PDF, and attendance-based service certificates.
- Demo mode with sample data, so the app runs without MongoDB. Demo changes are in memory and reset when the API restarts.
- Express API with input validation, password hashing, signed sessions, and Mongoose data models.

## Prerequisites

- Node.js 20.19+ or 22.12+ (Node 26 is also supported).
- npm.
- MongoDB Community Server or MongoDB Atlas only if you want persistent, non-demo data.

## Run the demo

```powershell
npm.cmd install
npm.cmd run dev
```

Open [http://localhost:5173](http://localhost:5173). No `.env` file or MongoDB service is needed. Choose **Explore as admin** or **Explore as volunteer** on the welcome page. The API runs on port 3001 and Vite proxies `/api` requests to it. Demo accounts have no password; use the role-specific explore buttons.

## Configure MongoDB mode

1. Copy `.env.example` to `.env` and set `MONGODB_URI` to your local or Atlas connection string.
2. Generate a unique signing key (do not commit it):

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
   ```

   Put the output in `JWT_SECRET`. MongoDB mode requires at least 32 characters.
3. Keep `CLIENT_ORIGIN=http://localhost:5173` for local development.
4. Create an admin account using temporary environment variables and the admin-creation command. In PowerShell:

   ```powershell
   $env:ADMIN_NAME = "Your Name"
   $env:ADMIN_EMAIL = "admin@example.org"
   $securePassword = Read-Host "Choose an admin password (10+ characters)" -AsSecureString
   $env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $securePassword).Password
   npm.cmd run create-admin
   Remove-Item Env:\ADMIN_NAME, Env:\ADMIN_EMAIL, Env:\ADMIN_PASSWORD
   ```

   The password is hashed before it is stored. Admin creation refuses to overwrite an existing account. Volunteers can create accounts from the sign-up screen; public sign-up cannot assign admin privileges.
5. Start the app:

   ```powershell
   npm.cmd run dev
   ```

Use the admin credentials to sign in, and register volunteer accounts from the sign-up screen. Never share or commit `.env` or the temporary admin password.

## Production build

```powershell
npm.cmd run build
npm.cmd start
```

The Express server serves the built frontend and API on `http://localhost:3001`. Configure `MONGODB_URI`, `JWT_SECRET`, and `CLIENT_ORIGIN` in the deployment environment for persistent accounts and data. Without `MONGODB_URI`, the server still starts in in-memory demo mode.

## Deploy to Vercel

The `api/[...path].ts` function forwards `/api/*` requests to the Express API, so signup and the other API routes work on a Vercel deployment as well as locally. In the Vercel project settings, add `MONGODB_URI` and a random `JWT_SECRET` (at least 32 characters) under **Settings → Environment Variables**, then redeploy. Without MongoDB configured, the API falls back to temporary demo data; do not use that mode for real accounts or persistent volunteer records.

## Project commands

| Command | Purpose |
| --- | --- |
| `npm.cmd run dev` | Run Vite and the API in watch mode |
| `npm.cmd run build` | Type-check and build the frontend and server |
| `npm.cmd run typecheck` | Type-check the TypeScript projects |
| `npm.cmd run lint` | Lint TypeScript and JavaScript files |
| `npm.cmd run create-admin` | Create the first MongoDB-backed admin account |
| `npm.cmd start` | Run the compiled production server |

## Notes

- Service hours are currently recorded as **3 hours per attended event**, an editable project policy rather than a timed duration.
- Browser camera access requires localhost or HTTPS. If scanning is unavailable, volunteers can select their registered event from the check-in screen; admins can also enter a registered volunteer’s email in the attendance roster.
- Authentication uses expiring JWTs. Set a high-entropy `JWT_SECRET` for any MongoDB-backed deployment and use HTTPS in production.