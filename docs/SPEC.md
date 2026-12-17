# Functional & Technical Specification — PawCare Clinic

## 1. Domain Constants (Baseline)
- System date: `TODAY = 2026-12-20` (from `PAWCARE_TODAY`).
- Pricing: `SMALL = 200,000 VND/night`, `LARGE = 250,000 VND/night`.
- Daily capacity: Maximum **4** `BOOKED` stays per `(check_in_date, kennel_type)`. `SMALL` and `LARGE` are counted **separately**. `CANCELLED` and `COMPLETED` stays do not consume capacity.
- Existing endpoints preserved without regression:
  - `GET /api/health` -> `{ "ok": true, "today": "2026-12-20" }`
  - `GET /api/stays` -> `{ "stays": [...] }` ordered ascending by `id`
  - `POST /api/stays` -> `201 Created`, `{ "stay": { ... } }`

---

## 2. Feature 4.1 — Filter by Pet Name & Cancel Stay

### 2.1 Filter Stays (`GET /api/stays`)
- Query parameters (both optional, combinable):
  - `status`: `BOOKED`, `CANCELLED`, or `COMPLETED`.
  - `petName`: partial pet name search.
- Rules:
  - Trim leading/trailing whitespace on `petName`; match case-insensitively (`" milo "` matches `"Milo"`).
  - Blank/whitespace-only `petName` is ignored (no name filter).
  - Both `status` and `petName` can be applied simultaneously (logical AND).
  - Invalid `status` (e.g. `status=UNKNOWN`) must return **`400 Bad Request`** with `{ "error": "..." }` (fixes existing `500` bug).
  - Results remain sorted ascending by `id`.
- UI: Add a text input for pet name next to the status selector and filter button.

### 2.2 Cancel Stay (`POST /api/stays/{id}/cancel`)
- Rules:
  - Stay `id` not found -> **`404 Not Found`**.
  - Stay status is `CANCELLED` or `COMPLETED` -> **`409 Conflict`**.
  - Stay status is `BOOKED` -> update `status = CANCELLED`, persist to MySQL (row is **not deleted**), return **`200 OK`** with `{ "stay": <updatedStay> }`.
- UI: Add a "Huỷ" button on `BOOKED` rows that calls `POST /api/stays/{id}/cancel` and refreshes the list.

### 2.3 Edge Cases (4.1)
- `GET /api/stays?petName=%20milo%20` -> matches `Milo`.
- `GET /api/stays?status=BOOKED&petName=m` -> returns only `BOOKED` stays whose `petName` contains `m`/`M`.
- `GET /api/stays?status=UNKNOWN` -> `400`.
- `POST /api/stays/4/cancel` (already `CANCELLED`) -> `409`.
- `POST /api/stays/5/cancel` (already `COMPLETED`) -> `409`.
- `POST /api/stays/999/cancel` (non-existent) -> `404`.
- Cancelling a `BOOKED` stay on a full date (e.g. `2026-12-26` `SMALL`) frees up 1 slot immediately.

---

## 3. Feature 4.2 — Reschedule Check-in Date with Fee & History

### 3.1 Database Table (`reschedule_logs`)
Mapped by JPA entity `RescheduleLog` (`@Table(name = "reschedule_logs")`):
| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `BIGINT` | `PK, AUTO_INCREMENT` | Log ID |
| `stay_id` | `BIGINT` | `NOT NULL` | Reference to `stays.id` |
| `old_date` | `DATE` | `NOT NULL` | Previous `check_in_date` |
| `new_date` | `DATE` | `NOT NULL` | New `check_in_date` |
| `days_before` | `INT` | `NOT NULL` | Days from `TODAY` to `old_date` |
| `fee` | `INT` | `NOT NULL` | Fee charged for this reschedule (VND) |
| `created_at` | `DATE` | `NOT NULL` | Execution date (`TODAY`) |

### 3.2 Reschedule Endpoint (`POST /api/stays/{id}/reschedule`)
- Request body: `{ "newDate": "YYYY-MM-DD" }`
- Validation & business rules:
  1. Stay `id` not found -> **`404 Not Found`**.
  2. Stay status != `BOOKED` (`CANCELLED` or `COMPLETED`) -> **`409 Conflict`**.
  3. `newDate` validation:
     - Missing, wrong format (not `YYYY-MM-DD`), or impossible calendar date (e.g. `2026-02-31`, `2026-02-29`) -> **`400 Bad Request`**.
     - `newDate < TODAY` -> **`400 Bad Request`**.
     - `newDate == stay.checkInDate` -> **`400 Bad Request`**.
  4. Reschedule limit: `stay.rescheduleCount >= 2` -> **`409 Conflict`**.
  5. Notice days: `daysBefore = ChronoUnit.DAYS.between(TODAY, stay.checkInDate)`:
     - `daysBefore < 0` (check-in date already passed) -> **`409 Conflict`**.
     - `daysBefore >= 3` -> `fee = 0`.
     - `daysBefore == 1 || daysBefore == 2` -> `fee = round(totalPrice * 15%)` (nearest VND, `HALF_UP`).
     - `daysBefore == 0` -> `fee = round(totalPrice * 30%)` (nearest VND, `HALF_UP`).
  6. Capacity on `newDate`: count `BOOKED` stays with `checkInDate == newDate` AND `kennelType == stay.kennelType`. If `>= 4` -> **`409 Conflict`**.
- Transactional updates on success:
  - `stay.checkInDate = newDate`
  - `stay.rescheduleCount = stay.rescheduleCount + 1`
  - `stay.totalFee = stay.totalFee + fee`
  - Insert row into `reschedule_logs`.
- Response (`200 OK`):
  ```json
  {
    "stay": { ... },
    "fee": 90000,
    "history": [ { "id": 1, "stayId": 2, "oldDate": "...", "newDate": "...", "daysBefore": 2, "fee": 90000, "createdAt": "2026-12-20" } ]
  }
  ```

### 3.3 History Endpoint (`GET /api/stays/{id}/reschedule-history`)
- Stay `id` not found -> **`404 Not Found`**.
- Returns `200 OK`: `{ "history": [...] }` ordered ascending by `id`.
- UI: Add "Đổi ngày" button (for `BOOKED` stays) and "Lịch sử" button/drawer for each stay; reloading the page retains persisted history from MySQL.

### 3.4 Edge Cases (4.2)
- `daysBefore >= 3`: Stay #1 (`2026-12-25`, 5 days) -> `fee = 0`.
- `daysBefore == 2`: Stay #2 (`2026-12-22`, 600,000) -> `fee = 90,000`.
- `daysBefore == 1`: Stay #15 (`2026-12-21`, 400,000) -> `fee = 60,000`.
- `daysBefore == 0`: Stay #3 (`2026-12-20`, LARGE, 500,000) -> `fee = 150,000`.
- Separate kennel capacity: Rescheduling `LARGE` Stay #3 to `2026-12-26` succeeds (0 LARGE booked) even though 4 `SMALL` stays (#6–#9) are booked on `2026-12-26`; rescheduling `SMALL` Stay #1 to `2026-12-26` fails with `409`.
- Rescheduling Stay #10 (`rescheduleCount = 2`) -> `409`.
- Rescheduling Stay #12 (`checkInDate = 2026-12-18 < TODAY`) -> `409`.
- Rescheduling with `newDate = "2026-02-31"`, `"2026-12-19"` (before TODAY), or same `checkInDate` -> `400`.
- Rescheduling `CANCELLED` (#4) or `COMPLETED` (#5) -> `409`; non-existent (#999) -> `404`.

---

## 4. Feature 4.3 — Complete Stay (with Loyalty Code) & Daily Report

### 4.1 Complete Stay (`POST /api/stays/{id}/complete`)
- Request body (optional): `{ "loyaltyCode": "PAW10" }` (empty body or omitted/blank `loyaltyCode` means no discount).
- Rules:
  1. Stay `id` not found -> **`404 Not Found`**.
  2. Stay status != `BOOKED` (`CANCELLED` or `COMPLETED`) -> **`409 Conflict`**.
  3. Stay check-in date has not arrived yet (`stay.checkInDate > TODAY`) -> **`409 Conflict`**.
  4. `loyaltyCode`:
     - Null or blank -> `discount = 0`.
     - Trimmed value != `"PAW10"` -> **`400 Bad Request`**.
     - `"PAW10"` on stay with `nights < 2` (1 night) -> **`400 Bad Request`**.
     - `"PAW10"` on stay with `nights >= 2` -> `discount = min(round(totalPrice * 10%), 100000)`.
  5. `finalAmount = totalPrice + totalFee - discount`.
  6. Update `discount`, `finalAmount`, `status = COMPLETED`, `completedDate = TODAY`.
  7. Return `200 OK`: `{ "stay": <updatedStay> }`.
  8. Subsequent cancel or reschedule on the completed stay returns **`409 Conflict`**.
- UI: Add "Hoàn tất" action on `BOOKED` stays with optional loyalty code input (`PAW10`), and display `discount`, `finalAmount`, `completedDate` in the table.

### 4.2 Daily Report (`GET /api/reports/daily?date=YYYY-MM-DD`)
- Validation: missing, blank, malformed, or non-existent calendar `date` -> **`400 Bad Request`**.
- Response (`200 OK`):
  ```json
  {
    "date": "2026-12-19",
    "capacity": {
      "maxPerType": 4,
      "small": { "booked": 1, "available": 3 },
      "large": { "booked": 1, "available": 3 }
    },
    "revenue": {
      "completedCount": 2,
      "totalPrice": 650000,
      "totalFee": 60000,
      "totalDiscount": 40000,
      "totalFinalAmount": 670000
    }
  }
  ```
  - Capacity counts `BOOKED` stays with `checkInDate == D` grouped by `SMALL` and `LARGE`, with `available = max(0, 4 - booked)`.
  - Revenue aggregates `COMPLETED` stays with `completedDate == D`: count, sum(`totalPrice`), sum(`totalFee`), sum(`discount`), sum(`finalAmount`).
- UI: Add a "Báo cáo theo ngày" card with date picker (default `TODAY`) and button to query and display capacity and revenue metrics.

### 4.3 Edge Cases (4.3)
- `PAW10` standard: Stay #12 (`750,000`, 3 nights) -> `discount = 75,000`, `finalAmount = 675,000`.
- `PAW10` cap at 100,000: Stay #14 (`1,250,000`, 5 nights) -> 10% = 125,000 capped to `100,000`, `finalAmount = 1,150,000`.
- No code with prior fee: Stay #16 (`totalPrice = 400,000`, `totalFee = 60,000`) -> `discount = 0`, `finalAmount = 460,000`.
- `PAW10` on 1-night stay: Stay #13 (1 night) -> `400`.
- Invalid loyalty code (e.g. `VIP50`, `paw10`) -> `400`.
- Future check-in date: Stay #1 (`2026-12-25 > 2026-12-20`) -> `409`.
- Cancel or reschedule after completion -> `409`.
- Report with missing `date`, empty `date`, or `date=2026-02-30` -> `400`.
- Report on date with 0 completed stays -> all revenue numbers are `0`.

---

## 5. Out of Scope (Phạm vi không làm)
- User authentication, login, roles, or authorization.
- Editing pet name, owner name, kennel type, or nights of an existing stay.
- Deleting stays physically from the database.
- Pagination, sorting toggles, CSV/PDF export, or multi-day date-range reports.
- Multi-night occupancy overlap checks (capacity rule strictly counts `BOOKED` stays with the same `check_in_date` and `kennel_type`).
- Modifying `pawcare-clinic/database/init.sql`, `sample-agent.diff`, or `PAWCARE_TODAY`.
