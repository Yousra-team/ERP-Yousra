# Session notes (Claude)

Read this, `instructions.md` and `CLAUDE_CODE_BRIEF_hr_module.md` before starting work. `developer-manual.md` explains how the code is laid out.

## Payroll module — state as of 2026-12-18

Built per `CLAUDE_CODE_BRIEF_payroll_module.md`. Type-check passes, 200 tests pass (125 HR + 75 payroll). Nothing committed yet.

- Code: `modules/hr/payroll/` (compensations, runs, payslips, `calculations.ts`, `payslips/pdfTemplate.ts`), `lib/storage.ts`, one mount line in `hrRouter.ts`.
- Deps added: `pdfmake` 0.3 (new API: `setFonts` + `createPdf().getBuffer()`, not `PdfPrinter`), `@types/pdfmake`, `@supabase/supabase-js`.
- Tests: `source/__tests__/payroll/`. `storageMock.ts` fakes Supabase Storage with `mock.module`; import it before `../helpers`. `resetDb()` now clears payslips, runs and compensations first.
- The developer's first stubs (`payroll.ts`, `payrollSchema.ts`) were replaced by the brief's layout.
- Steps 3 and 9 of the brief (seed real comp rows, real November run with 8 employees, check printed PDFs on the letterhead) are for the developer. Doppler `dev` has no `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` yet.

### Decisions made where the brief was silent (tell the developer)

- All payroll routes, reads included, are HR only (`requireRole(["HR"])` in `payrollRouter.ts`), because salaries are sensitive. The rest of HR lets any logged-in user read.
- `lib/storage.ts` creates the Supabase client on first use, not at import, so the app and the tests still start without the Supabase keys.
- The run period is set to the 1st of the month (`2026-11-15` becomes `2026-11-01`), so the unique period really means one run per month.
- `createRun` returns `{ ...run, skipped: [...] }`. A matricule listed twice keeps its first line, and the second goes in `skipped`.
- `createCompensation`: 404 for an unknown employee, 409 if `effectiveFrom` is not after the active row's `effectiveFrom`.
- `updateCompensationSchema` omits `employeeMatricule`. Allowances have no `.default(0)` in Zod, because zod 4 keeps defaults inside `.partial()` and a PATCH would set them back to 0. The DB defaults to 0.
- `finalizeRun`: 409 if the run has no payslips; the tx timeout is 60s; `buildPayslipPdf(payslip, signedAt)` takes the finalize date as a second argument.
- No `payslipSchema.ts`, because payslips are read only (same as `hr/contracts/`).
- `formatMoney` puts the minus sign back after formatting (the brief's version printed `- 150 000`).
- The PDF gets Poste and Département from the employee's active PRIMARY assignment.

### Brief update (2026-12-18, from the developer's message)

The developer said the brief was updated, but the file on disk was still the old version. These are done from the message:
- The env var is `SUPABASE_PROJECT_URL` (not `SUPABASE_URL`), in `lib/storage.ts`.
- `createRun` picks the compensation in force during the period: `effectiveFrom <= periodEnd` and (`effectiveTo` null or `>= periodStart`). The newest wins when a raise lands mid-month. This is my reading, because §4.5 wasn't in the file.
- Net <= 0 is skipped and goes in `skipped`, so a negative payslip is never saved.

The two new endpoints are built too. The developer said to go ahead without the saved brief, so check them against §4.2 and §4.3 once it's saved:
- `DELETE /runs/:id` (`deleteRun`): 404 if not found, 409 if FINALIZED, deletes the payslips and the run in one tx, returns the deleted run with 200 (no 204).
- `PATCH /payslips/:id` (`updatePayslip`): accepts only `daysMissed`, `pizzalandDebt` and `otherDeductions`. Salary fields are dropped by zod. It recomputes `daysMissedDeduction` and the net from the snapshot (`dailyRate`, `grossSalary`). 404 if not found, 409 if the run is FINALIZED, 409 if the net would be <= 0 (nothing is saved).
- `payslipSchema.ts` now exists. It is declared on its own, not as `payslipInputSchema.partial()`, because zod 4 keeps `.default(0)` inside `.partial()` (checked).

Test count: 218, all passing.

### Check on 2026-12-23

- The brief on disk still doesn't have the update (no §4.5, no DELETE or PATCH, still `SUPABASE_URL` in §0.9).
- Doppler dev, stg and prd now have `SUPABASE_PROJECT_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- **Port mismatch:** in dev, `SUPABASE_PROJECT_URL` = `127.0.0.1:54321`, but `supabase/config.toml` moved the local API to `55421` (and the DB to `55432`, which `DATABASE_URL` already uses). Uploads on dev will fail until one of the two changes. That's the developer's call.
- Docker was not running, so the local DB and storage were down. Only the DB-free tests were re-run (27 pass).

### End-to-end run on 2026-12-23 (Docker up)

- Full suite: 218/218 pass. Type-check is clean.
- The e2e script ran against the real app and local Supabase Storage, with no mocks, and all 22 checks passed. The script is in Claude's scratchpad, not the repo.
  - It used its own `E2E-` employees and period 2031-11, and cleaned up its rows and files afterwards.
  - It covered: compensations (hire + raise), the period-aware lookup, both kinds of skip, the 409 on a duplicate month, delete draft + recreate, PATCH recompute, the 404 on a PDF before finalize, finalize with real uploads, download with the right bytes and filename, and the 409 locks after finalize.
- The port mismatch is still there: Doppler dev `SUPABASE_PROJECT_URL` = `127.0.0.1:54321`, but local storage answers on `55421`. The e2e run overrode it for that process only. Doppler is unchanged.
- The local `payslips` bucket exists and is private, and the dev service role key works against it.

### Production readiness check (2026-12-23, read-only)

- ~~The `payslips` bucket does not exist on the hosted Supabase project.~~ The developer created it the same day, and it is confirmed private.
- The same day, Claude generated demo payslips locally: 4 `DEMO-` employees, November 2026, through the real API into the local bucket (the files are kept there). The local DB was reset first. The next `bun run test` wipes that data again.
- **stg and prd are the same Supabase project and the same database** (`postgres.fytvgdiighgysbawvngu`, same storage host). Testing on "stg" touches production data.
- The payroll migration is not applied on stg/prd yet. `bun run start` runs `prisma migrate deploy`, so it is applied at deploy. It only adds things (2 enums, 3 tables, FKs).
- The working tree also has changes that are not payroll: `supabase/config.toml` ports, a blank line in `server.ts`, and `hr/integrations/`. `employeeAuth.ts` there is unfinished (it never sends a response) but is not mounted.
- Never run against hosted storage. The e2e run used local storage only.

### Open questions for the developer (payroll)

- Is HR-only access on payroll reads right? Employees will probably want to see their own payslips later.

## State as of 2026-11-18

All 6 steps of the brief are coded. Type-check passes, and all 125 tests pass.

| Mount | Router |
|---|---|
| `/api/v1/auth` (public) | `modules/auth/authRouter.ts` |
| `/api/v1/hr` | `modules/hr/hrRouter.ts` aggregates employees, positions, skills, contracts |
| `/api/v1/admin/users` (Admin, HR) | `modules/admin/users/userRouter.ts` |
| `/api/v1/company` | `modules/company/companyRouter.ts` aggregates companies, departments |

Inside each router, reads are open to any logged-in user and writes are behind `requireRole(["HR"])`.

## Tests

- `bun run test` runs against the Doppler `dev` config, which is the local Supabase on the developer's laptop (127.0.0.1:54322). The developer said it can be wiped.
- `resetDb()` deletes every row in every table, so never point the tests at stg or prd.
- The `dev` config has no `JWT_SECRET`. Until the developer adds one, run the tests with `JWT_SECRET=<anything> bun run test`. Logins on dev need it too.

## Developer's answers (2026-11-18)

- **Archive** only sets `isArchived: true` (and `departureDate`). Contracts and assignments are not touched. Normal reads hide archived employees.
- **User endpoints** never return the password. Every user query uses `omit: { password: true }`.
- **Employee PATCH** accepts any subset of fields. The matricule is never in the schema, and if a client sends one it is stripped.
- **Employee matricule** is built by the backend as `EMP-<hire year>-<hire month>-<number>`, e.g. `EMP-2024-08-001`. The code is in `hr/employees/matricule.ts`.
  - The number follows creation order, not hire date. It is the last part of the most recently created matricule, plus 1.
  - `hireDate` is required.
- **Ids of records that belong to an employee** are built from the employee matricule by `nextRecordId` in `hr/employees/matricule.ts`, e.g. `EMP-2024-08-001-S1`. The letters are spouses S, children C, parents P, emergency contacts EC, academic credentials AC and contracts CT. Position assignments keep their database uuid.
  - Numbering is per employee and per kind: the highest number already used, plus 1. A gap left by a delete is not refilled. If the highest one is deleted, its number is handed out again; the developer accepted this.
  - `employeeMatricule` stays in the spouse, child and credential request bodies on purpose (the developer's choice).
  - Clients never send these ids.
- **Deleting a linked user** is refused with a 409 that tells the caller to unlink first with `DELETE /api/v1/hr/employees/:matricule/link-user`.

## Decisions made where the brief was silent or contradicted itself

- `updateEmployee` maps the schema field `MarriageRegime` to the `marriageRegime` column.
- link-user uses `linkUserToEmployeeSchema.omit({ matricule: true })`, because the matricule is in the URL.
- The unlink endpoint (`DELETE /:matricule/link-user`) is implemented.
- `changePassword` resolves the token id through `employee.userId` first. Tokens carry the matricule for linked employees.
- Per-employee contract routes live in `employeeRouter.ts`. There is no separate `employee-contract/contractRouter.ts`.
- `hr/contracts/` has no `contractSchema.ts`, because it is read-only.

## Open questions for the developer

- If two employees are created at the same instant, they can get the same number and the second create fails with a 500. Is that acceptable for now?
- `employee.schema.ts` and `spouse.schema.ts` still use `import { z }` instead of `import * as z`.
- `auth.ts` still has an empty `linkUserToEmployee` stub. The real one is in `hr/employees/employee.ts`.
- Putting `user.Id` in the JWT instead of the matricule/username would simplify `changePassword` (TODO in code).
