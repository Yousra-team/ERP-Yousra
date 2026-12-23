# Claude Code brief — build the payroll module (ERP-Yousra)

You are working in the `ERP-Yousra` repo. The HR module is already in production. Your job this round is to **build the payroll module** (bulletin de paie) as a new sub-module under HR. Follow the author's existing style — **mirror it exactly**, the same way the HR brief at `claude/CLAUDE_CODE_BRIEF_hr_module.md` asks you to. That brief is the source of truth for every convention; re-read §3 of it before you write a single line of payroll code.

Keep code simple. Keep it readable. Add short, honest comments. Do not refactor files that already work. Do not introduce new patterns. Do not add libraries beyond what this brief explicitly approves (pdfmake, @supabase/supabase-js if it isn't already in the repo). Do not create abstractions.

---

## 0. The non-negotiables (read first, read twice)

These override everything else in this document. If a later section contradicts one of these, ignore the later section.

1. **Everything payroll lives in `source/modules/hr/payroll/`.** Nothing is added outside that folder except (a) one line in `source/modules/hr/hrRouter.ts` to mount the new aggregator, and (b) a small `source/lib/storage.ts` wrapper for Supabase Storage uploads if one doesn't already exist in the repo. Do NOT touch `source/app.ts`. Do NOT create siblings of `hr/`.

2. **Do NOT modify the Prisma schema.** The three models the payroll module uses — `EmployeeCompensation`, `PayrollRun`, `Payslip` — plus the two enums `CompensationReason` and `PayrollStatus` — have already been added to `prisma/schema.prisma`, and the migration has been run. If something in the schema surprises you or seems missing, stop and ask. Do not add fields, change types, or run `prisma migrate`.

3. **Do NOT touch any existing HR file** (employees, spouses, children, parents, contacts, credentials, skills, positions, contracts, company, departments, auth, users). Those are stable and in production. If you think one needs a fix to make payroll work, stop and ask.

4. **Mirror the author's style exactly.** Read `source/modules/hr/employees/parents/parent.ts`, `source/modules/hr/employees/contacts/contact.ts`, and `source/modules/hr/employees/credentials/credential.ts` before you write anything. The payroll controllers must look like they came from the same person who wrote those.

5. **Simple over clever, always.** No `.reduce`, no `Set`, no regex, no one-liners that need a moment to parse. If there's a straight loop or a plain sum that reads like English, write that.

6. **Comments are not optional.** Section comments, step-label comments, honest TODOs in the author's voice. §3.6 of the HR brief is the full rule. Follow it everywhere in payroll too.

7. **This slice is V1.** Do NOT implement:
   - The attendance file parser (xlsx or PDF) — HR will type days missed manually for now.
   - Any integration with Pizzaland V2 for employee debt — HR will type the debt amount manually.
   - Statutory taxes (CNPS, IRPP, CAC, CFC, RAV, TC) — not needed, the current employees are interns or informal.
   - Bulk endpoints, email/WhatsApp delivery, cumul annuel, employer contribution display, absence module, leave module, loans module.

   If you catch yourself writing any of these, stop. They are explicitly out of scope and belong to future sprints.

8. **PDFs are stored, not regenerated.** The authoritative PDF is generated once when a payroll run is FINALIZED, uploaded to Supabase Storage, and its path saved on the `Payslip` row. The download endpoint streams the stored file; it does not regenerate. See §4 and §6.

9. **Supabase env keys are already in Doppler.** The developer will add two keys before launching this task:
   - `SUPABASE_URL` — the project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — the service role key (backend only, bypasses RLS)

   The bucket name is `payslips` (private bucket). Hardcode the bucket name as a constant in the storage wrapper; do not read it from env.

10. **If a step takes you off the path** — a Prisma import that doesn't resolve, a type mismatch, an enum you expected and didn't find, a Supabase upload that refuses — stop, write a short comment explaining what you saw, and ask. Do not improvise.

---

## 1. Where the project currently stands

- HR module is built and in production: employees, spouses, children, parents, contacts, credentials, skills, positions, contracts, company, departments, auth, admin/users.
- Prisma schema has the three new payroll models and two new enums; the migration has run; `generated/prisma` is current.
- Supabase Storage has a private bucket named `payslips`.
- The Postman collection "Yousra RH" has a **Payroll** folder with endpoint designs for compensations, runs, payslips, and PDF download. Use those request/response shapes as the contract for your controllers.
- No payroll code has been written yet. You are starting from the empty folder.

---

## 2. Target folder layout

```
source/
├── lib/
│   └── storage.ts                ← Supabase Storage wrapper (create if absent)
└── modules/hr/payroll/
    ├── payrollRouter.ts          ← aggregator mounted at /payroll by hrRouter.ts
    ├── calculations.ts           ← pure functions for gross/dailyRate/net, formatMoney
    ├── compensations/
    │   ├── compensation.ts
    │   ├── compensationRouter.ts
    │   └── compensationSchema.ts
    ├── runs/
    │   ├── run.ts
    │   ├── runRouter.ts
    │   └── runSchema.ts
    └── payslips/
        ├── payslip.ts
        ├── payslipRouter.ts
        ├── payslipSchema.ts
        └── pdfTemplate.ts        ← pdfmake document definition
```

File naming matches the HR module exactly: `<thing>.ts` (controller), `<thing>Router.ts` (router), `<thing>Schema.ts` (Zod schemas). No `.service.ts`, no `.repository.ts`, no `.dto.ts`.

One line added to `source/modules/hr/hrRouter.ts`:

```ts
import payrollRouter from "./payroll/payrollRouter"
// ...existing lines...
router.use("/payroll", payrollRouter)
```

That is the only change outside `payroll/` and `lib/`.

---

## 3. Coding conventions — apply the HR brief in full

Section 3 of `claude/CLAUDE_CODE_BRIEF_hr_module.md` is the full style guide. Apply every rule to payroll code without exception. In particular:

- Controller shape: inline try/catch, `safeParse` + `z.flattenError`, `console.log(error)` in catch, no response envelope, no central error handler.
- Validation: `import * as z from "zod"` (never `import { z }`), `z.coerce.date()` for dates, `z.coerce.number()` only if the field may arrive as a string, enums imported from `generated/prisma/enums`.
- Prisma: multi-table writes through `prisma.$transaction(async (tx) => { ... })`, always `await` the transaction at the top level, use `tx.something` inside the callback.
- Router style: `router.post("/" , handlerA)` with a space before the comma, section comments (`// Compensations`, `// Runs`, etc.), `export default router` at the bottom.
- Comments: short, casual, lowercase after `//`, author's voice (dry humour fine, `// change later` fine, `// TODO: ...` fine). No JSDoc. No obvious comments.
- Status codes: 200 for GET/PATCH, 201 for POST create, 400 for bad params/schema, 404 for not found, 409 for business-rule conflicts, 500 for any catch. No 204.

---

## 4. The three resources — detailed specs

### 4.1 Compensations (`source/modules/hr/payroll/compensations/`)

Governs standing pay rules per employee. One active row per employee at a time (`effectiveTo = null`). Raises and allowance changes close the current row and insert a new one, in one transaction.

#### Endpoints (mounted at `/payroll/compensations` by the aggregator)

- `POST /` `createCompensation` — insert a new comp row. If the employee already has an active row (`effectiveTo = null`), close it in the same `$transaction` by setting its `effectiveTo` to the day before the new row's `effectiveFrom`. Then insert the new row. Return the new row, 201. First-ever row for an employee is the HIRE case: the `updateMany` closes zero rows, which is fine.

- `GET /:matricule` `listCompensations` — full history for one employee, ordered by `effectiveFrom` descending. Return array, 200. If the employee itself doesn't exist, 404.

- `GET /:matricule/current` `getCurrentCompensation` — return the active row (`effectiveTo = null`), 200. 404 if none.

- `PATCH /:id` `updateCompensation` — rare, used for typo corrections. Accepts a partial of the create schema. Return the updated row, 200. 404 if not found.

**Route ordering note.** Put `/:matricule/current` before `/:matricule` in the router file. Express matches the most specific route it can, but putting the longer path first makes the intent obvious.

#### `compensationSchema.ts` sketch

```ts
import * as z from "zod";
import { CompensationReason } from "../../../../../generated/prisma/enums";

export const createCompensationSchema = z.object({
    employeeMatricule: z.string().min(1),
    effectiveFrom: z.coerce.date(),
    baseSalary: z.number().int().nonnegative(),
    transportAllowance: z.number().int().nonnegative().default(0),
    housingAllowance: z.number().int().nonnegative().default(0),
    otherAllowances: z.number().int().nonnegative().default(0),
    reason: z.enum(CompensationReason),
    contractId: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
})

export const updateCompensationSchema = createCompensationSchema.partial()
```

---

### 4.2 Runs (`source/modules/hr/payroll/runs/`)

Each `PayrollRun` groups one month's payslips. Lifecycle: DRAFT → FINALIZED. Once finalized, no edits to that run or its payslips, and PDFs are generated and stored at that moment.

#### Endpoints (mounted at `/payroll/runs` by the aggregator)

- `POST /` `createRun` — the heavy one. Request body:
  ```json
  {
    "period": "2026-11-01",
    "payslips": [
      { "matricule": "M022", "daysMissed": 2, "pizzalandDebt": 15000, "otherDeductions": 0 },
      { "matricule": "M017", "daysMissed": 0, "pizzalandDebt": 0, "otherDeductions": 0 }
    ]
  }
  ```
  Logic, all inside one `prisma.$transaction`:
  1. Check no `PayrollRun` exists for that `period` → 409 if yes.
  2. Create the `PayrollRun` with `status: DRAFT`.
  3. For each payslip input:
     - Look up the employee's current compensation (`effectiveTo = null`, `effectiveFrom <= periodEnd`).
     - If no comp row exists, skip that employee and record a short message. Do not fail the whole run.
     - Compute gross, dailyRate, daysMissedDeduction, net (see §5 for formulas).
     - Insert one `Payslip` row with everything snapshotted. `pdfPath` stays null at this stage.
  4. Return the run with its payslips (`include: { payslips: true }`), 201.

  **No PDF generation here.** PDFs are only produced at finalize time (§4.2 finalize endpoint). The draft state is editable; HR may ask to re-create the run after fixing a daysMissed value.

- `GET /` `listRuns` — all runs, ordered by `period` desc. Optional query filter `?status=DRAFT` or `?status=FINALIZED`, built with the dynamic-`where` pattern from the author's style. 200.

- `GET /:id` `getRun` — one run with its payslips included, 200. 404 if not found.

- `POST /:id/finalize` `finalizeRun` — this is where PDFs are produced. Logic:
  1. Read the run with its payslips and each payslip's employee relation.
  2. 409 if the run is already FINALIZED.
  3. For each payslip in the run:
     - Build the PDF buffer using `buildPayslipPdf(payslip)` from `pdfTemplate.ts`.
     - Upload the buffer to Supabase Storage at `payslips/<runId>/<matricule>.pdf` using the storage wrapper.
     - Save the storage path on the `Payslip.pdfPath` field.
  4. Set run `status: FINALIZED`, `finalizedAt: new Date()`.
  5. Return the finalized run with its payslips (now carrying `pdfPath`), 200.

  Keep the payslip updates in the same `prisma.$transaction` as the run update. The storage uploads happen *inside* the transaction callback — if any upload throws, the transaction rolls back, the DB state goes back to DRAFT, and HR can retry. Comment: `// uploads inside the tx — if any fails we roll back so the state stays consistent`.

#### `runSchema.ts` sketch

```ts
import * as z from "zod";

const payslipInputSchema = z.object({
    matricule: z.string().min(1),
    daysMissed: z.number().int().nonnegative().default(0),
    pizzalandDebt: z.number().int().nonnegative().default(0),
    otherDeductions: z.number().int().nonnegative().default(0),
})

export const createRunSchema = z.object({
    period: z.coerce.date(),
    payslips: z.array(payslipInputSchema).min(1),
})
```

---

### 4.3 Payslips (`source/modules/hr/payroll/payslips/`)

Read-only here. All writes happen through the run endpoints above.

#### Endpoints (mounted at `/payroll/payslips` by the aggregator)

- `GET /:id` `getPayslip` — one payslip with the employee and the run included, 200. 404 if not found.

- `GET /employee/:matricule` `listPayslipsForEmployee` — all payslips for one employee across months, ordered by run period desc. 200.

- `GET /:id/pdf` `downloadPayslipPdf`:
  1. Read the payslip.
  2. If `pdfPath` is null → 404 "Payslip not finalized yet".
  3. Download the file bytes from Supabase Storage using the storage wrapper.
  4. Set `Content-Type: application/pdf` and `Content-Disposition: attachment; filename="bulletin_<matricule>_<period>.pdf"`.
  5. Stream the bytes back.
  No PDF generation here — just read and stream.

---

## 5. Business rules and computation (`source/modules/hr/payroll/calculations.ts`)

All amounts in XAF (FCFA), stored as `Int`. No floats anywhere for money.

```
gross = baseSalary + transportAllowance + housingAllowance + otherAllowances

dailyRate = Math.round(gross / 30)              // simple convention — see TODO below

daysMissedDeduction = daysMissed * dailyRate

net = gross - daysMissedDeduction - pizzalandDebt - otherDeductions
```

Put these in `source/modules/hr/payroll/calculations.ts` as pure functions that take primitives in and return numbers out. Example:

```ts
// Payroll math — kept pure, no Prisma calls
// Single place to change when the business rules change
// No statutory contributions for now — current employees are interns or informal
// When contracts formalize, add CNPS (4.2%), IRPP (progressive), CFC (1%), CAC, RAV, TC here

export const computeGross = (base: number, transport: number, housing: number, other: number): number => {
    return base + transport + housing + other
}

export const computeDailyRate = (gross: number): number => {
    // TODO: switch to actual working-day count when we have a calendar module
    return Math.round(gross / 30)
}

export const computeNet = (gross: number, daysMissedDeduction: number, pizzalandDebt: number, otherDeductions: number): number => {
    return gross - daysMissedDeduction - pizzalandDebt - otherDeductions
}

// Format money with French thousand separator — plain loop, no regex
export const formatMoney = (amount: number): string => {
    const s = amount.toString()
    let out = ""
    let count = 0
    for(let i = s.length - 1; i >= 0; i--) {
        out = s[i] + out
        count++
        if(count % 3 === 0 && i !== 0) {
            out = " " + out
        }
    }
    return out
}
```

The run controller imports these. The PDF template imports them too (for display of intermediate values like `dailyRate`).

---

## 6. PDF template (`source/modules/hr/payroll/payslips/pdfTemplate.ts`)

Library: **pdfmake**. Install it with `bun add pdfmake` and types with `bun add -d @types/pdfmake`.

**IMPORTANT — the PDF is printed on Yousra Company's pre-printed letterhead paper ("papier d'en-tête").** The letterhead already carries the logo, company name, address, and contact info at the top (and possibly in the footer). The PDF must therefore **NOT** include any of these. Content fits in the empty middle space of the letterhead.

### Layout rules

- **Page size:** A4.
- **Margins:** `[40, 150, 40, 90]` (left, top, right, bottom) in points. 150 points ≈ 5.3 cm top margin clears a standard letterhead top block. 90 points ≈ 3.2 cm bottom margin clears a letterhead footer. The developer will measure the actual letterhead and confirm — treat these as defaults.
- **Content centered horizontally** on the page. Tables use `alignment: 'center'` or full-width with symmetric margins.
- **Black on white only.** No colored backgrounds, no gray fills, no company colors. The letterhead carries the brand — the content carries the facts.
- **Clear hierarchy.** Title big and centered. Section headers bold. Numbers right-aligned in table rightmost column for easy reading. Net à payer gets emphasis — larger font, a top and bottom border or a single surrounding border.

### What the PDF contains

1. **Title block (centered):**
   - `BULLETIN DE PAIE` — large, bold, centered
   - `Période : <mois en français> <année>` — below the title, smaller, centered

2. **Employee info block** (two-column, left-labeled):
   - Nom complet : `<firstName> <middleName?> <lastName>`
   - Matricule : `<employeeMatricule>`
   - Date d'embauche : `<DD/MM/YYYY>`
   - Poste : `<position title if available, otherwise blank>`
   - Département : `<department name if available, otherwise blank>`

   If position/department aren't easily available from the payslip relations, leave those lines blank for V1 with a comment `// TODO: load from employeePositions once we include it in the run read`.

3. **GAINS table** — three columns: label, (helper info), amount:
   - Salaire de base — `<formatMoney(baseSalary)>`
   - Indemnité de transport — `<formatMoney(transportAllowance)>`
   - Indemnité de logement — `<formatMoney(housingAllowance)>`
   - Autres primes — `<formatMoney(otherAllowances)>`
   - **SALAIRE BRUT** (bold) — `<formatMoney(grossSalary)>`

4. **RETENUES table** — same shape:
   - Jours d'absence — helper `(<daysMissed> × <formatMoney(dailyRate)>)` — amount `<formatMoney(daysMissedDeduction)>`
   - Dette Pizzaland — `<formatMoney(pizzalandDebt)>`
   - Autres retenues — `<formatMoney(otherDeductions)>`
   - **TOTAL RETENUES** (bold) — `<formatMoney(daysMissedDeduction + pizzalandDebt + otherDeductions)>`

5. **NET À PAYER block** — emphasized, large, centered or right-aligned, with the currency:
   - `NET À PAYER : <formatMoney(netSalary)> FCFA`

6. **Footer block** at the bottom of the content area (not the page footer — the letterhead has that):
   - `Fait à Douala, le <DD/MM/YYYY>` — using the run's `finalizedAt` date
   - Two signature lines side by side: `Signature employeur` and `Signature employé`
   - Leave ~2 cm of empty space above each signature line so there's room to sign on the physical paper.

### Dates

- Format for employee date d'embauche and "Fait à Douala, le": `DD/MM/YYYY`.
- Format for "Période": full French month name in lowercase or capitalized first letter — e.g. `Novembre 2026`. Build a small French-month helper in `pdfTemplate.ts`:
  ```ts
  const FRENCH_MONTHS = ["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"]
  const frenchMonth = (d: Date): string => `${FRENCH_MONTHS[d.getMonth()]} ${d.getFullYear()}`
  ```

### The exported function

```ts
export const buildPayslipPdf = async (payslip: PayslipWithEmployee): Promise<Buffer> => {
    // builds the pdfmake docDefinition, generates the PDF, returns the buffer
}
```

Build the document definition as a plain JS object using pdfmake's standard API — `content`, `styles`, `defaultStyle`, `pageMargins`, `pageSize`. Use the built-in Roboto fonts that ship with pdfmake (no custom font files needed). Reference the pdfmake docs for the correct `PdfPrinter` + `vfs_fonts` setup pattern.

---

## 7. Supabase Storage wrapper (`source/lib/storage.ts`)

If this file already exists in the repo, extend it. Otherwise create it. Mirror whatever convention the Pizzaland V2 `uploadImage` helper uses, since that's the established pattern.

Minimum surface needed by payroll:

```ts
import { createClient } from "@supabase/supabase-js"

// Service role — backend only, bypasses RLS
const supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export const PAYSLIPS_BUCKET = "payslips"

// Upload a PDF buffer and return the storage path
export const uploadPayslipPdf = async (runId: string, matricule: string, pdfBuffer: Buffer): Promise<string> => {
    const path = `${runId}/${matricule}.pdf`
    const { error } = await supabase.storage
        .from(PAYSLIPS_BUCKET)
        .upload(path, pdfBuffer, {
            contentType: "application/pdf",
            upsert: true,   // re-finalize should overwrite
        })
    if(error) throw error
    return path
}

// Download the raw bytes for streaming back to the client
export const downloadPayslipPdf = async (path: string): Promise<Buffer> => {
    const { data, error } = await supabase.storage
        .from(PAYSLIPS_BUCKET)
        .download(path)
    if(error) throw error
    const arrayBuffer = await data.arrayBuffer()
    return Buffer.from(arrayBuffer)
}
```

Install `@supabase/supabase-js` if it isn't already a dependency: `bun add @supabase/supabase-js`.

---

## 8. Order of work — one commit per step

1. **Scaffold the folders** (`compensations/`, `runs/`, `payslips/`) with empty files, plus `payrollRouter.ts`, `calculations.ts`. Create or extend `source/lib/storage.ts` with the payslip helpers. Wire `payrollRouter.ts` into `hrRouter.ts`. Confirm `bun run dev` still starts cleanly.
2. **Compensations end to end:** schema → controller (POST, GET, GET current, PATCH) → router → export default. Test each endpoint in Postman as you finish it.
3. **Seed one comp row per employee** via Postman so the run endpoint has data to read.
4. **Runs — draft side:** schema → controller (POST create run, GET list, GET one). Compute gross/deductions/net using `calculations.ts`. Snapshot every value onto the `Payslip` row. `pdfPath` stays null.
5. **PDF template:** install pdfmake, write `pdfTemplate.ts` with the letterhead-aware layout, test it in isolation by generating one PDF from a payslip row and opening the file locally.
6. **Finalize endpoint:** wire the PDF generation + Supabase upload + `pdfPath` save inside the same transaction as the status update.
7. **Payslip reads:** GET one, GET for employee.
8. **Download endpoint:** read `pdfPath`, download bytes from Supabase, stream back as `application/pdf`.
9. **One real payroll run end to end.** November 2026, 8 employees. Create run (DRAFT). Finalize. Download all 8 PDFs. Open each one. Verify numbers match the data and layout fits the letterhead. If any PDF is wrong, fix it before stopping.

Between commits, run `bun run dev` and POST through Postman (collection: "Yousra RH", folder: Payroll).

---

## 9. Unit tests (optional for this slice)

If time remains after step 9, add Bun tests under `source/__tests__/payroll/` mirroring §8 of the HR brief. Coverage target per controller: one happy path + one 400 + one 404 (+ one 409 for conflicts). Not required for this slice; prioritize working code.

---

## 10. Do-not list (reminder)

- Don't modify `prisma/schema.prisma` — it's already set up.
- Don't touch any existing HR file.
- Don't modify `source/app.ts`.
- Don't build the attendance parser (xlsx or PDF).
- Don't integrate with Pizzaland V2 — HR types the debt amount manually.
- Don't add taxes.
- Don't add new runtime dependencies beyond pdfmake, its types, and @supabase/supabase-js if not already present.
- Don't include company name, logo, address or contact info in the PDF — the letterhead paper carries them.
- Don't color anything in the PDF — black and white only.
- Don't introduce DTO classes, zod-to-ts helpers, or type-wrapping libraries.
- Don't convert `console.log(error)` to a proper logger.
- Don't add a global error handler.
- Don't add pagination or filtering beyond the one `?status=` query on runs.
- Don't add email/WhatsApp PDF delivery.
- Don't regenerate the PDF at download time — read from storage.
- Don't let the run controller fail the whole transaction if one employee has no comp row — skip that employee and keep going. (Finalize is different: if a PDF upload fails, the whole tx rolls back.)

---

## 11. Endpoint inventory (what Postman documents)

All under `/api/v1/hr/payroll/*`.

**Compensations** `/compensations`
- `POST /`
- `GET /:matricule`
- `GET /:matricule/current`
- `PATCH /:id`

**Runs** `/runs`
- `POST /`
- `GET /` (optional `?status=`)
- `GET /:id`
- `POST /:id/finalize`

**Payslips** `/payslips`
- `GET /:id`
- `GET /employee/:matricule`
- `GET /:id/pdf`

---

## 12. One-sentence reminders to tape above your desk

- Everything payroll lives in `source/modules/hr/payroll/`. Nothing else is touched except `hrRouter.ts` (one line) and `source/lib/storage.ts` (new or extended).
- Schema is locked. If you want to add a column, stop and ask.
- Snapshot everything onto `Payslip` at computation time. Never read live comp values when rendering an old payslip.
- `calculations.ts` holds all the math. The controller does I/O; the helpers do arithmetic.
- Create run = DRAFT only, no PDFs. Finalize = generate + upload + save `pdfPath`. Download = stream from Supabase.
- PDFs land on Yousra's papier d'en-tête. No logo, no company info, black & white, centered.
- No taxes, no parser, no Pizzaland integration. Future slices.
- Mirror the author's style. If your fingers want to deviate, read `parent.ts` again.
- When unsure, stop and ask. Don't guess.

End of brief. Start with §8 step 1.