# Implementation Plan — PawCare Clinic

Each step is small, self-contained, and verified before moving to the next commit.

## Step 1 — Preparation Docs (Conventions, Spec, Plan)
- **Files:** `AGENTS.md`, `docs/SPEC.md`, `docs/PLAN.md`.
- **Verification:** Confirm all business rules, edge cases, out-of-scope boundaries, and verification commands are documented; commit docs on top of initial commit `b43bc2c`.

## Step 2 — Feature 4.1: Filter by Pet Name, Fix Invalid Status, Cancel Stay
- **Backend changes:**
  - `StayController`: accept optional `petName` query param on `GET /api/stays`; add `POST /api/stays/{id}/cancel`.
  - `StayService`: handle invalid `status` with `400 Bad Request`; trim + case-insensitive `petName` filter combinable with `status`; implement `cancelStay(Long id)` enforcing `404` / `409` and setting `status = CANCELLED` without deleting.
- **Frontend changes:**
  - `staysApi.js`: update `fetchStays({ status, petName })` and add `cancelStay(id)`.
  - `App.jsx`: add pet name filter input and "Huỷ" button for `BOOKED` stays.
- **Verification:**
  - `GET /api/stays?petName=%20milo%20` returns Milo (`200`).
  - `GET /api/stays?status=BOOKED&petName=m` returns matching `BOOKED` stays (`200`).
  - `GET /api/stays?status=UNKNOWN` returns `400`.
  - `POST /api/stays/17/cancel` sets status `CANCELLED` (`200`), row remains in DB.
  - `POST /api/stays/4/cancel` (`CANCELLED`) and `/5/cancel` (`COMPLETED`) return `409`; `/999/cancel` returns `404`.
  - `npm run build` in `frontend/` passes with 0 errors.
- **Commit:** `feat: implement pet name filter, invalid status 400 handling, and stay cancellation`

## Step 3 — Feature 4.2: Reschedule Check-in Date with Fee & History
- **Backend changes:**
  - Add `model/RescheduleLog.java` (`@Table(name = "reschedule_logs")`).
  - Add `repository/RescheduleLogRepository.java` (`findByStayIdOrderByIdAsc`).
  - Add `dto/RescheduleStayRequest.java`.
  - `StayService`: strengthen `parseStrictDate` with `ResolverStyle.STRICT`; implement `@Transactional rescheduleStay(Long id, RescheduleStayRequest)` and `getRescheduleHistory(Long id)`.
  - `StayController`: add `POST /api/stays/{id}/reschedule` and `GET /api/stays/{id}/reschedule-history`.
- **Frontend changes:**
  - `staysApi.js`: add `rescheduleStay(id, newDate)` and `fetchRescheduleHistory(id)`.
  - `App.jsx` & `styles.css`: add "Đổi ngày" form/action and "Lịch sử" panel showing persisted reschedule logs.
- **Verification:**
  - Fee 0 (`daysBefore >= 3`, Stay #1), fee 15% (`daysBefore = 2`, Stay #2 -> 90,000), fee 30% (`daysBefore = 0`, Stay #3 -> 150,000).
  - Separate kennel capacity: `LARGE` Stay #3 to `2026-12-26` succeeds; `SMALL` Stay #1 to `2026-12-26` returns `409`.
  - Exceeding 2 reschedules (Stay #10 -> `409`), past check-in date (Stay #12 -> `409`), invalid date (`2026-02-31` -> `400`), past `newDate` (`2026-12-19` -> `400`), same date (`400`), `CANCELLED`/`COMPLETED` (`409`), non-existent (`404`).
  - `GET /api/stays/{id}/reschedule-history` returns saved rows from MySQL; persists across page reload.
  - `npm run build` passes.
- **Commit:** `feat: implement stay rescheduling with tiered fees and MySQL history`

## Step 4 — Feature 4.3: Complete Stay (with Loyalty Code) & Daily Report
- **Backend changes:**
  - Add `dto/CompleteStayRequest.java`.
  - `StayRepository`: add `findByCheckInDateAndStatus` and `findByCompletedDateAndStatus`.
  - `StayService`: implement `@Transactional completeStay(Long id, CompleteStayRequest)` and `getDailyReport(String rawDate)`.
  - `StayController`: add `POST /api/stays/{id}/complete`.
  - Add `controller/ReportController.java` with `GET /api/reports/daily`.
- **Frontend changes:**
  - `staysApi.js`: add `completeStay(id, loyaltyCode)` and `fetchDailyReport(date)`.
  - `App.jsx` & `styles.css`: add "Hoàn tất" action with optional `loyaltyCode` input, display `discount`, `finalAmount`, `completedDate` in table, and add "Báo cáo theo ngày" card.
- **Verification:**
  - Complete with `PAW10` (Stay #12 -> discount 75,000, finalAmount 675,000).
  - Complete with `PAW10` hitting 100,000 cap (Stay #14 -> discount 100,000, finalAmount 1,150,000).
  - Complete without code (Stay #16 -> discount 0, finalAmount 460,000 including prior fee 60,000).
  - Invalid code (`VIP50` -> `400`), `PAW10` on 1-night stay (Stay #13 -> `400`), future check-in date (Stay #1 -> `409`).
  - Reschedule/cancel after completion returns `409`.
  - Daily report `GET /api/reports/daily?date=2026-12-19` matches expected capacity & 4 revenue sums; missing/invalid date returns `400`.
  - `npm run build` passes.
- **Commit:** `feat: implement stay completion with PAW10 discount and daily report`

## Step 5 — End-to-End Live Testing, Bug Review & Submission
- Reset DB with original `database/init.sql`, start Backend with `gradlew.bat bootRun`, run all real API test cases and record verbatim inputs/outputs.
- Start Frontend, verify all 4.1–4.3 + existing create/filter flows in UI with zero console errors, verify reload persistence, and verify `npm run build`.
- Complete `submission.md` (header, section 1 docs paths, sections 2–4 real test evidence, section 5 `sample-agent.diff` 3-bug analysis, section 6 git log/diff/status/build output).
- Verify `git status` is clean and no secrets/build artifacts are staged or tracked.
- **Commit:** `docs: complete submission report with live test evidence and diff review`
- Push to personal GitHub repository.
