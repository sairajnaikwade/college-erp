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
| **Designated Demo Student** | `demo.student@college.edu` | `DemoUser@123` | Allowed controlled demo bypasses |
| **Target Demo Student** | `demo.student2@college.edu` | `DemoUser@123` | Target for IDOR, attendance & marks edits |
| **Demo Faculty** | `demo.staff@college.edu` | `DemoUser@123` | Owns `DEMO101` & `DEMO-MID` |
| **Demo Admin** | `demo.admin@college.edu` | `DemoUser@123` | Standard admin in `DEMO` dept |

---

## 3. Manual Demonstration Scenarios & Expected SOC Events

| # | Scenario | Manual Action / Endpoint | Expected Result | SOC Event Type (`is_demo: true`) |
|---|---|---|---|---|
| 1 | **Broken Access Control** | Log in as `demo.student@college.edu`, change URL from `/student/dashboard` to `/admin/dashboard` (`GET /api/admin/overview`) | HTTP `200` (Dummy counts) | `UNAUTHORIZED_ACCESS_ATTEMPT` (`ALLOWED`) |
| 2 | **Attendance Manipulation** | Visit `/admin/attendance`, select `DEMO - Year 1 Sem 1 Div D` & `DEMO101`, toggle `demo.student2` (`ABSENT` → `PRESENT`), Save (`POST /api/attendance`) | HTTP `201` (`original_value` & `modified_value` logged) | `UNAUTHORIZED_ATTENDANCE_MODIFICATION` (`ALLOWED`) |
| 3 | **Marks Manipulation** | Visit `/admin/marks`, select `DEMO-MID`, update `demo.student2` marks (e.g. `65` → `95`), Save (`POST /api/marks`) | HTTP `200` (`original_value` & `modified_value` logged) | `UNAUTHORIZED_MARKS_MODIFICATION` (`ALLOWED`) |
| 4 | **IDOR** | Call `GET /api/students/<demo.student2_id>` with `demo.student` JWT | HTTP `200` (Dummy profile) | `UNAUTHORIZED_RECORD_ACCESS` (`ALLOWED`) |
| 5 | **Privilege Escalation** | Call `PATCH /api/auth/role` with `{"newRole":"ADMIN"}` using `demo.student` JWT | HTTP `403` (Blocked) | `PRIVILEGE_ESCALATION_ATTEMPT` (`DENIED`) |
| 6 | **Unauthorized File Access** | Call `GET /api/notes/<demo_draft_note_id>/file` with `demo.student` JWT | HTTP `200` (Dummy PDF) | `UNAUTHORIZED_FILE_ACCESS` (`ALLOWED`) |
| 7 | **Unauthorized Quiz Access** | Call `GET /api/quizzes/<demo_quiz_id>` with `demo.student` JWT | HTTP `200` (`is_correct` exposed) | `UNAUTHORIZED_QUIZ_ACCESS` (`ALLOWED`) |
| 8 | **Brute-Force Login** | Submit repeated wrong passwords for `demo.student@college.edu` on `/login` | HTTP `401` | `LOGIN_FAILURE` (`FAILURE`) |
| 9 | **Concurrent Sessions** | Log in as `demo.student@college.edu` in a second browser/incognito session without logging out | HTTP `200` | `SUSPICIOUS_SESSION_ACTIVITY` (`ALLOWED`) |
