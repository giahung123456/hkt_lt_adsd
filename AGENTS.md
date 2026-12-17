# Project Conventions — PawCare Clinic (`pawcare-clinic`)

These rules govern every change made in this repository before and during AI-assisted implementation. Every rule is concrete and directly verifiable.

## 1. Tech Stack & Runtime Environment
- **Backend:** Java 17, Spring Boot 3.3.5, Spring Data JPA, MySQL 8 (`pawcare_db`), built and run via `pawcare-clinic/backend/gradlew` (or `gradlew.bat` on Windows), port `8080`.
- **Frontend:** React 18 + Vite 5 (`pawcare-clinic/frontend/`), port `5173`, proxying `/api` to `http://localhost:8080`.
- **System Date (`TODAY`):** Must be read from `PAWCARE_TODAY` in `pawcare-clinic/.env` (default `2026-12-20`) via `StayService.getToday()`. Never call `LocalDate.now()` for business logic and never alter `PAWCARE_TODAY=2026-12-20`.

## 2. Code Style & Naming
- All new files, classes, methods, variables, JSON fields, database tables, and columns must use meaningful **English** names (`camelCase` in Java/JS, `snake_case` in MySQL columns/tables, `PascalCase` for classes/components).
- UI labels, buttons, banners, and Vietnamese user-facing documentation may be in Vietnamese to match the existing React UI.
- Follow existing layered backend architecture:
  - `controller/` — HTTP routing, request/response binding only (no business rules).
  - `service/` — All validation, business rules, fee/discount calculation, and `@Transactional` boundaries.
  - `repository/` — Spring Data JPA interfaces only.
  - `model/` — JPA entities and enums.
  - `dto/` — Request/response payload classes.
  - `exception/` — Throw `ApiException(HttpStatus, message)` handled by `GlobalExceptionHandler`.

## 3. API & Error Contract
- Every error response must return JSON `{ "error": "<message>" }` with strict HTTP status codes:
  - `400 Bad Request` — Invalid input format, invalid enum/filter value, invalid/missing date, past new date, same date on reschedule, invalid loyalty code, or `PAW10` used on 1-night stay.
  - `404 Not Found` — Referenced `stayId` does not exist.
  - `409 Conflict` — Business rule or state transition violation (cancelling/rescheduling/completing non-`BOOKED` stay, exceeding 2 reschedules, kennel capacity full on target date, rescheduling after check-in date passed, completing before check-in date).
- Never return `500 Internal Server Error` for expected client validation errors (such as `GET /api/stays?status=UNKNOWN`).
- Dates use strict `YYYY-MM-DD` validation (`ResolverStyle.STRICT`, rejecting impossible calendar dates like `2026-02-31`).
- Money calculations in VND must round to the nearest integer dong (`RoundingMode.HALF_UP`).

## 4. Database & Schema Rules
- **Do NOT edit `pawcare-clinic/database/init.sql`.** The backend must run cleanly against the original `init.sql` (22 sample rows).
- Because `spring.jpa.hibernate.ddl-auto=update` is enabled, any new table (such as `reschedule_logs`) must be mapped as a JPA `@Entity` so Hibernate automatically creates it when the backend starts after `init.sql` resets `pawcare_db`.
- Cancelling a stay must **never** delete the row from `stays`; only update `status` to `CANCELLED`.

## 5. Protected Files & Git Hygiene
- **Do NOT modify:** `sample-agent.diff`, `pawcare-clinic/database/init.sql`, `pawcare-clinic/.env.example`, or existing working behaviors of `GET /api/health`, `GET /api/stays`, and `POST /api/stays`.
- **Never commit:** `pawcare-clinic/.env`, `pawcare-clinic/backend/build/`, `pawcare-clinic/backend/.gradle/`, `pawcare-clinic/frontend/node_modules/`, `pawcare-clinic/frontend/dist/`, or `*.log`.
- Preserve commit `b43bc2c` (`chore: initial untouched starter-kit`) as the first commit. Commit incrementally by milestone (docs, 4.1, 4.2, 4.3, submission).
- Before finishing each milestone, verify:
  - Backend builds/runs cleanly and passes real HTTP API checks.
  - Frontend compiles cleanly with `npm run build` (0 errors) and shows no console errors in the browser.
  - `git status` is clean and `git diff --stat` contains only in-scope files.
