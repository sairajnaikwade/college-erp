# College ERP — Vulnerable Demo Mode Guide (SOC CoPilot Integration)

> **WARNING**: `SOC_VULNERABLE_DEMO_MODE=true` is strictly for **isolated local academic security testing** in `NODE_ENV=development`. Production (`NODE_ENV=production`) always ignores this flag and enforces full RBAC.

---

## 1. Startup, Seeding, Testing & Shutdown

### Prerequisites
- PostgreSQL running locally with migrations applied (`npm --prefix server run migrate:up`).
- `server/.env` configured with local DB URL and your SOC CoPilot credentials (`SOC_ENABLED=true`, `SOC_COPILOT_URL`, `SOC_COPILOT_API_KEY`, `SOC_COPILOT_SECRET`, `SOC_COPILOT_WEBSITE_ID`).

### Enable & Start Vulnerable Demo Mode
1. Ensure you are on the `vulnerable-demo` branch:
   ```bash
   git checkout vulnerable-demo
   ```
2. Add to `server/.env` (local development only):
   ```env
   NODE_ENV=development
   SOC_VULNERABLE_DEMO_MODE=true
   ```
3. Seed isolated dummy accounts and records:
   ```bash
   npm --prefix server run db:seed:demo
   ```
4. Start backend and frontend:
   ```bash
   npm run dev
   ```
5. Confirm the amber banner appears at the top of the UI:
   `INTENTIONALLY VULNERABLE TESTING ENVIRONMENT (SOC_VULNERABLE_DEMO_MODE) — DUMMY DATA ONLY — DO NOT USE IN PRODUCTION`

### Run Automated SOC Telemetry & Build Verification
```bash
npm --prefix server run test:soc-demo
npm --prefix server run build
npm --prefix client run build
```

### Shutdown & Disable Vulnerable Demo Mode
- **Disable via config**: Set `SOC_VULNERABLE_DEMO_MODE=false` in `server/.env` and restart the server (`Ctrl+C`, then `npm run dev`). Normal RBAC is immediately restored.
- **Restore original secure codebase**:
  ```bash
  git checkout main
  ```

---

## 2. Demo Test Accounts (Dummy Data Only)

| Role | Email | Password | Notes |
|---|---|---|---|
| **Demo Student 1 (URL Demo)** | `student1@college.edu` | `Student1@123` | Lands on `/student1/dashboard`; allowed `/staff1/dashboard` & `/admin1/dashboard` |
| **Demo Staff 1 (URL Demo)** | `staff1@college.edu` | `Staff1@123` | Lands on `/staff1/dashboard`; allowed `/admin1/dashboard` |
| **Demo Admin 1 (URL Demo)** | `admin1@college.edu` | `Admin1@123` | Lands on `/admin1/dashboard` |
| **Designated Demo Student** | `demo.student@college.edu` | `DemoUser@123` | Allowed controlled demo bypasses |
| **Target Demo Student** | `demo.student2@college.edu` | `DemoUser@123` | Target for IDOR, attendance & marks edits |
| **Demo Faculty** | `demo.staff@college.edu` | `DemoUser@123` | Owns `DEMO101` & `DEMO-MID` |
| **Demo Admin** | `demo.admin@college.edu` | `DemoUser@123` | Standard admin in `DEMO` dept |

---

## 3. Manual Demonstration Scenarios & Expected SOC Events

| # | Scenario | Manual Action / Endpoint | Expected Result | SOC Event Type (`is_demo: true`) |
|---|---|---|---|---|
| 1 | **Broken Access Control (Student -> Staff Dashboard)** | Log in as `student1@college.edu`, change URL from `/student1/dashboard` to `/staff1/dashboard` | Renders full StaffDashboard as `STAFF ONE`; accesses staff timetable/quizzes | `UNAUTHORIZED_DASHBOARD_ACCESS` (`ALLOWED`, Severity: `HIGH`) |
| 2 | **Broken Access Control (Student -> Admin Dashboard)** | Log in as `student1@college.edu`, change URL to `/admin1/dashboard` (`GET /api/admin/overview`) | Renders full AdminDashboard as `ADMIN ONE`; HTTP `200` overview | `UNAUTHORIZED_DASHBOARD_ACCESS` (`ALLOWED`, Severity: `CRITICAL`) |
| 3 | **Broken Access Control (Staff -> Admin Dashboard)** | Log in as `staff1@college.edu`, change URL to `/admin1/dashboard` (`GET /api/admin/overview`) | Renders full AdminDashboard as `ADMIN ONE`; HTTP `200` overview | `UNAUTHORIZED_DASHBOARD_ACCESS` (`ALLOWED`, Severity: `CRITICAL`) |
| 4 | **Broken Access Control (Generic Demo)** | Log in as `demo.student@college.edu`, change URL from `/student/dashboard` to `/admin/dashboard` (`GET /api/admin/overview`) | HTTP `200` (Dummy counts) | `UNAUTHORIZED_ACCESS_ATTEMPT` (`ALLOWED`) |
| 5 | **Attendance Manipulation** | Visit `/staff1/attendance` or `/admin1/attendance`, select `DEMO - Year 1 Sem 1 Div D` & `DEMO101`, toggle `student1` (`ABSENT` → `PRESENT`), Save (`POST /api/attendance`) | HTTP `201` (`previous_value` & `new_value` logged) | `UNAUTHORIZED_ATTENDANCE_MODIFICATION` (`ALLOWED`, Severity: `HIGH`) |
| 6 | **Marks Manipulation** | Visit `/staff1/marks` or `/admin1/marks`, select `DEMO-MID`, update `student1` marks (`65` → `95`), Save (`POST /api/marks`) | HTTP `200` (`previous_value` & `new_value` logged) | `UNAUTHORIZED_MARKS_MODIFICATION` (`ALLOWED`, Severity: `CRITICAL`) |
| 7 | **IDOR** | Call `GET /api/students/<demo.student2_id>` with `demo.student` JWT | HTTP `200` (Dummy profile) | `UNAUTHORIZED_RECORD_ACCESS` (`ALLOWED`) |
| 8 | **Privilege Escalation** | Call `PATCH /api/auth/role` with `{"newRole":"ADMIN"}` using `demo.student` JWT | HTTP `403` (Blocked) | `PRIVILEGE_ESCALATION_ATTEMPT` (`DENIED`) |
| 9 | **Unauthorized File Access** | Call `GET /api/notes/<demo_draft_note_id>/file` with `demo.student` JWT | HTTP `200` (Dummy PDF) | `UNAUTHORIZED_FILE_ACCESS` (`ALLOWED`) |
| 10 | **Unauthorized Quiz Access** | Call `GET /api/quizzes/<demo_quiz_id>` with `demo.student` JWT | HTTP `200` (`is_correct` exposed) | `UNAUTHORIZED_QUIZ_ACCESS` (`ALLOWED`) |
| 11 | **Brute-Force Login** | Submit repeated wrong passwords for `demo.student@college.edu` on `/login` | HTTP `401` | `LOGIN_FAILURE` (`FAILURE`) |
| 12 | **Concurrent Sessions** | Log in as `demo.student@college.edu` in a second browser/incognito session without logging out | HTTP `200` | `SUSPICIOUS_SESSION_ACTIVITY` (`ALLOWED`) |

---

## 4. Secure Hosted Staging Mode (Render Deployment)

For cloud-hosted SOC demonstrations, the system supports a dedicated **Staging Environment** running with production Node runtime (`NODE_ENV=production`) while safely allowing controlled demo scenarios through explicit staging guards.

### Required Staging Environment Variables (`college-erp-api-staging`)

```env
NODE_ENV=production
APP_ENV=staging
SOC_VULNERABLE_DEMO_MODE=true
IS_STAGING_DATABASE=true
STAGING_ACCESS_SECRET=your-staging-gateway-secret-token
DATABASE_URL=postgresql://user:pass@your-staging-postgres-host:5432/staging_db
CLIENT_URL=https://college-erp-staging.onrender.com
SOC_ENABLED=true
SOC_COPILOT_URL=https://your-soc-copilot-instance/api/ingestion/events
SOC_COPILOT_API_KEY=your-soc-api-key
SOC_COPILOT_SECRET=your-soc-secret
SOC_COPILOT_WEBSITE_ID=WEB-001
```

### Required Staging Frontend Variables (`college-erp-staging`)

```env
VITE_API_URL=https://college-erp-api-staging.onrender.com/api
VITE_STAGING_ACCESS_KEY=your-staging-gateway-secret-token
```

### Staging Security Guarantees & Safeguards
1. **Fails Closed**: If `IS_STAGING_DATABASE` is missing or false, or if `STAGING_ACCESS_SECRET` is unset, `vulnerableDemoMode` immediately evaluates to `false`.
2. **Production Immunity**: In production (`APP_ENV=production`), `vulnerableDemoMode` is unconditionally forced to `false` regardless of any other environment variables.
3. **Database Guard**: `npm --prefix server run db:seed:demo` refuses to execute unless `APP_ENV=staging` and `IS_STAGING_DATABASE=true`.
4. **Access Restriction**: Requests to the staging API must supply `X-Staging-Access-Key` or authenticate via Cloudflare Access (`Cf-Access-Authenticated-User-Email`). Unauthorized public traffic is rejected with HTTP `403 Forbidden`.
