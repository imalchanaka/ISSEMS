# Workforce360

Employee attendance and daily work management for **Infosys Systems Solutions Private Limited**  
*Total Life Time Solution*

## Local prerequisites

- Node.js 22 or later with npm.
- MongoDB running locally with replica set transactions enabled. The application uses transactions for multi-record changes such as preserving a submission and its rating together.
- An SMTP account if you want to test password reset email delivery. Registration, sign-in and the rest of the local app do not require SMTP.

## Setup

From PowerShell:

```powershell
Set-Location F:\EMS
npm install
Copy-Item backend/.env.example backend/.env
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Put the generated secret in `backend/.env` as `JWT_SECRET`. Set `MONGODB_URI`, `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` before creating the first account. Keep the real `.env` out of source control.

For a local MongoDB installation, start `mongod` with `--replSet rs0 --bind_ip 127.0.0.1` and your chosen data directory. In `mongosh`, initialize a single local member with `rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})`. Wait for it to become primary. Use `mongodb://127.0.0.1:27017/workforce360?replicaSet=rs0` in the environment.

```powershell
npm run admin
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Use `localhost` consistently so that the session cookie and browser origin match. Create at least one branch and department before opening registration. Remove the initial admin password from the environment file after bootstrap.

Vite copies the provided full-color logo into `frontend/public/brand/iss-logo.png` on first start or build when it can read the original attachment. If the attachment has moved, place the original PNG at that location or set `WORKFORCE360_LOGO` to its absolute path before starting Vite.

## Sample data and checks

Set `NODE_ENV=development` and `DEMO_PASSWORD` before running `npm run seed`. The sample logins are `employee.cmb@example.test`, `manager.cmb@example.test`, `employee.kdy@example.test`, and `manager.kdy@example.test`. Each uses the value you chose for `DEMO_PASSWORD`.

- `npm run build` type-checks and builds the frontend.
- `npm test` runs API integration tests when `TEST_MONGODB_URI` points to a local transaction-capable MongoDB server. Tests use a new database name starting with `workforce360_test_` so they do not use the development records.
- To test reset emails, set `SMTP_URL` and `SMTP_FROM`, request a reset from the sign-in page, and use the 20-minute link.

Manual pilot checks are listed in [API and verification](API.md).
