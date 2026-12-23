# Frontend brief: integrate the Payroll API (ERP-Yousra)

You are the frontend's coding agent. The backend just added a payroll module: monthly payslips ("bulletins de paie") for Yousra's employees. This brief is the API contract for it. Every path, field, status code and message below was checked against the backend code and its tests on 2026-12-23. Don't guess anything that isn't here; ask your developer.

The rest of the API (auth, employees and so on) is documented in the backend's `openapi.yaml`. Payroll follows the same rules, summarised in §1.

---

## 1. Rules shared with the rest of the API

- **Base path:** `/api/v1/hr/payroll`. All paths below are relative to it.
- **Auth:** `POST /api/v1/auth/login` with `{ username, password }`. The response body is the JWT itself, as a plain JSON string. Send it as `Authorization: Bearer <token>` on every call.
- **Role: every payroll route needs the `HR` role, GET included.** This is stricter than the rest of HR, where any logged-in user can read. A non-HR token gets `403 { message: "Not authorized" }`. Hide the payroll section from non-HR users rather than showing a broken page. The role is in the JWT payload (`role`).
- **No envelope.** Success returns the record or the array directly.
- **Errors:** always `{ message: string }`. A 400 from validation also has `error: { [field]: string[] }` and `message: "Bad Schema"`. Show `error` next to the form fields.
- **401:** `"Missing or invalid Authorization header"` or `"Invalid or expired token"`. Send the user back to login (there are no refresh tokens).
- **500:** `{ message: "Internal server error" }`.
- **No 204 anywhere.** DELETE returns the deleted record with 200.
- **Dates:** send `"YYYY-MM-DD"`. They come back as ISO date-times in UTC, e.g. `"2026-11-01T00:00:00.000Z"`. **Format them with UTC getters, or `timeZone: "UTC"`.** A local-time formatter in a timezone behind UTC shows `2026-11-01` as 31 October.
- **Money:** every amount is a whole number of XAF (FCFA), with no decimals anywhere. Send integers only: `1000.5` is a 400. To display, use a French thousands separator with a space: `150 000 FCFA`.

---

## 2. Concepts

| Thing | What it is |
|---|---|
| **Compensation** | One employee's pay rule: base salary plus 3 allowances, valid from `effectiveFrom` until `effectiveTo`. At most one rule is active (`effectiveTo: null`) per employee. A raise is a **new** rule, never an edit. |
| **Payroll run** | One month of payroll. `period` is always the 1st of the month. Status goes `DRAFT` → `FINALIZED`, one way only. There is one run per month. |
| **Payslip** | One employee in one run. The amounts are **copied** from the compensation when the run is created, so later raises never change an old payslip. |
| **PDF** | Built once, when the run is finalized, and stored. Downloading streams the stored file. Before finalize there is no PDF. |

**The payroll formula** (computed by the backend; show it, don't recompute it):

```
gross               = baseSalary + transportAllowance + housingAllowance + otherAllowances
dailyRate           = round(gross / 30)
daysMissedDeduction = daysMissed × dailyRate
net                 = gross − daysMissedDeduction − pizzalandDebt − otherDeductions
```

There are no taxes for now. The backend never saves a payslip with **net ≤ 0**.

---

## 3. Types (TypeScript)

```ts
type CompensationReason = "HIRE" | "RAISE" | "PROMOTION" | "ADJUSTMENT" | "ALLOWANCE_CHANGE" | "CONTRACT_RENEWAL"
type PayrollStatus = "DRAFT" | "FINALIZED"

interface Compensation {
    id: string                    // uuid
    employeeMatricule: string
    effectiveFrom: string         // ISO date
    effectiveTo: string | null    // null = the active one
    baseSalary: number
    transportAllowance: number
    housingAllowance: number
    otherAllowances: number
    reason: CompensationReason
    contractId: string | null
    notes: string | null
    createdAt: string
}

interface PayrollRun {
    id: string                    // uuid
    period: string                // always the 1st of the month, e.g. "2026-11-01T00:00:00.000Z"
    status: PayrollStatus
    createdAt: string
    finalizedAt: string | null
}

interface Payslip {
    id: string                    // uuid
    payrollRunId: string
    employeeMatricule: string
    baseSalary: number
    transportAllowance: number
    housingAllowance: number
    otherAllowances: number
    grossSalary: number
    daysMissed: number
    dailyRate: number
    daysMissedDeduction: number
    pizzalandDebt: number
    otherDeductions: number
    netSalary: number             // always > 0
    pdfPath: string | null        // null until the run is finalized; don't build URLs from it
    createdAt: string
}

// Employee is the backend's employee record (see openapi.yaml), as returned by GET /hr/employees/:matricule
```

---

## 4. Endpoints

### 4.1 Compensations

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/compensations` | `CreateCompensation` | 201 `Compensation` | 400; 404 `"Employee not found"`; 409 `"New compensation must start after the current one"` |
| GET | `/compensations/:matricule` | | 200 `Compensation[]`, newest `effectiveFrom` first | 404 `"Employee not found"` |
| GET | `/compensations/:matricule/current` | | 200 `Compensation` | 404 `"No active compensation for this employee"` |
| PATCH | `/compensations/:id` | `UpdateCompensation` | 200 `Compensation` | 400; 404 `"Compensation not found"` |

```ts
interface CreateCompensation {
    employeeMatricule: string
    effectiveFrom: string          // "YYYY-MM-DD"
    baseSalary: number             // int >= 0, required
    transportAllowance?: number    // int >= 0, default 0
    housingAllowance?: number      // int >= 0, default 0
    otherAllowances?: number       // int >= 0, default 0
    reason: CompensationReason
    contractId?: string | null
    notes?: string | null
}
// every field optional; employeeMatricule cannot be changed (it is ignored)
type UpdateCompensation = Partial<Omit<CreateCompensation, "employeeMatricule">>
```

Behaviour to reflect in the UI:
- **POST is how you give a raise.** The backend closes the active rule the day before the new `effectiveFrom`, in the same transaction. The new `effectiveFrom` must be **after** the active rule's `effectiveFrom`, or you get 409.
- **PATCH is for fixing typos only.** Label it that way, and use POST for real pay changes so the history is kept. Fields you don't send keep their value.
- For an employee's first rule, use the **hire date** as `effectiveFrom`. A run only uses a rule that was in force during the run's month (§4.2), so a rule dated "today" won't pay last month.

### 4.2 Payroll runs

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/runs` | `CreateRun` | 201 `PayrollRun & { payslips: Payslip[], skipped: string[] }` | 400; 409 `"A payroll run already exists for this period"` |
| GET | `/runs` | query `?status=DRAFT` or `?status=FINALIZED` (optional) | 200 `PayrollRun[]`, newest period first, **no payslips** | 400 on any other status |
| GET | `/runs/:id` | | 200 `PayrollRun & { payslips: Payslip[] }` | 404 `"Payroll run not found"` |
| DELETE | `/runs/:id` | | 200 `PayrollRun` (the deleted run) | 404; 409 `"A finalized payroll run cannot be deleted"` |
| POST | `/runs/:id/finalize` | none | 200 `PayrollRun & { payslips: Payslip[] }` (status `FINALIZED`, every `pdfPath` set) | 404; 409 `"Payroll run is already finalized"`; 409 `"Payroll run has no payslips"`; 500 if the PDF upload fails |

```ts
interface CreateRun {
    period: string                 // "YYYY-MM-DD"; any day works, it is moved to the 1st ("2026-11-15" -> November)
    payslips: Array<{              // at least 1
        matricule: string
        daysMissed?: number        // int >= 0, default 0
        pizzalandDebt?: number     // int >= 0, default 0, typed by HR
        otherDeductions?: number   // int >= 0, default 0
    }>
}
```

**`skipped` is not an error. You must show it.** POST `/runs` returns 201 even when some employees could not be paid. Each entry is a sentence that starts with the matricule:
- `"<matricule>: no active compensation"`: no pay rule in force during that month, or an unknown matricule.
- `"<matricule>: net is <n>, deductions are bigger than the salary"`: net would be ≤ 0, so nothing was saved.
- `"<matricule>: listed twice, kept the first one"`

Show these to HR clearly after creating a run (a warning list, for example). Those employees have **no** payslip in this run. To fix it: delete the draft, correct the input or the compensation, and create the run again.

**The pay rule used for each employee** is the one in force during the month: it started on or before the last day of the month and wasn't closed before the first day. If a raise lands mid-month, the newer rule wins.

**Finalize is the point of no return:**
- It builds and stores every PDF, then locks the run and all its payslips. After that, DELETE, PATCH and finalize all return 409.
- Put a confirmation dialog in front of it ("Après validation, les bulletins ne sont plus modifiables").
- It can take several seconds (one PDF per employee), so show a loading state and disable the button so it can't be clicked twice.
- If it returns 500, nothing changed (the run is still DRAFT), and it is safe to retry.

### 4.3 Payslips

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/payslips/:id` | | 200 `Payslip & { employee: Employee, payrollRun: PayrollRun }` | 404 `"Payslip not found"` |
| GET | `/payslips/employee/:matricule` | | 200 `Array<Payslip & { payrollRun: PayrollRun }>`, newest month first (can be `[]`) | 404 `"Employee not found"` |
| PATCH | `/payslips/:id` | `UpdatePayslip` | 200 `Payslip` with the amounts recomputed | 400; 404; 409 `"Payslip belongs to a finalized run"`; 409 `"Net would be <n>, deductions are bigger than the salary"` (nothing saved) |
| GET | `/payslips/:id/pdf` | | 200 **binary PDF** | 404 `"Payslip not finalized yet"`; 404 `"Payslip not found"`; 500 if storage fails |

```ts
// only what HR types by hand; any other field (baseSalary and so on) is silently ignored
interface UpdatePayslip {
    daysMissed?: number            // int >= 0
    pizzalandDebt?: number         // int >= 0
    otherDeductions?: number       // int >= 0
}
```

- **PATCH** is the quick fix on a DRAFT run (e.g. a wrong day count) without recreating the run. Fields you don't send keep their value. The backend recomputes `daysMissedDeduction` and `netSalary` from the payslip's copied gross salary and daily rate. Use the returned payslip as the new state.
- **The PDF download is binary, not JSON.** Fetch it as a blob, with the Bearer header. A plain `<a href>` won't send the token.
  ```ts
  const res = await fetch(`${API}/api/v1/hr/payroll/payslips/${id}/pdf`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) { const err = await res.json(); /* show err.message */ return }
  const blob = await res.blob()
  // filename comes from Content-Disposition: bulletin_<matricule>_<YYYY-MM>.pdf
  ```
  Errors on this route are still JSON. Only enable the button when the run is `FINALIZED` (or `pdfPath !== null`).
- If your frontend runs on a different origin, it can only read `Content-Disposition` when the backend exposes that header through CORS. If you can't read it, build the name yourself as `bulletin_<matricule>_<YYYY-MM>.pdf`.

---

## 5. The HR workflow, end to end

1. **Set up pay** (once per employee, then on each raise): `POST /compensations` with `effectiveFrom` = the hire date.
2. **Monthly run:** HR picks the month, then enters `daysMissed`, `pizzalandDebt` and `otherDeductions` for each employee. Send `POST /runs` and **show the `skipped` list**.
3. **Review the draft:** `GET /runs/:id`. Fix individual lines with `PATCH /payslips/:id`. If the run is badly wrong, `DELETE /runs/:id` and go back to step 2.
4. **Finalize:** confirm, then `POST /runs/:id/finalize`.
5. **Print:** `GET /payslips/:id/pdf` for each payslip. The PDFs are printed on Yousra's pre-printed letterhead, so they deliberately have no logo or company info. Don't add any.
6. **History:** list runs with `GET /runs?status=...`, and see one employee's months with `GET /payslips/employee/:matricule`.

Suggested screens (layout is up to your developer):
- Compensation history per employee, with a "new compensation" form and a "fix typo" edit.
- A runs list with a status badge.
- A run detail page: an editable table while DRAFT, read-only with PDF buttons once FINALIZED.

---

## 6. Things that will trip you up

- **Do not compute payroll amounts on the frontend** and send them. The create and PATCH bodies only accept the hand-typed inputs, and the backend does the math. A live preview while typing is fine if you use the formula in §2, but the server response is the truth.
- **A run with every employee skipped** is created with 0 payslips. It can't be finalized (409). Delete it and try again.
- **One run per month:** creating a run for a month that already has one returns 409, even with a different day. To redo a month, delete the draft first.
- **There is no payroll endpoint for employees to see their own payslips yet.** Every route is HR only.
- `GET /runs` doesn't include payslips. Call `GET /runs/:id` for those.

---

## 7. Not final yet

The backend developer is finalizing the spec of `DELETE /runs/:id` and `PATCH /payslips/:id`. What's above is what the code does today and is fully tested. If anything about these two changes, you'll get an update to this brief. Everything else in this brief is stable.
