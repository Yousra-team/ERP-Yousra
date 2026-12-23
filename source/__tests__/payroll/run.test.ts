import { uploadMock } from "./storageMock" // first, so the app gets the fake storage
import { describe, test, expect, beforeAll, beforeEach } from "bun:test"
import request from "supertest"
import { buildTestApp, issueTestToken, resetDb, seedCompensation, seedEmployee } from "../helpers"
import { prisma } from "../../lib/prisma"

const app = buildTestApp()
const BASE = "/api/v1/hr/payroll/runs"
let hrToken: string
let employeeToken: string

// EMP-001 earns 150 000 gross (see seedCompensation) -> daily rate 5 000
const validRun = {
    period: "2026-11-01",
    payslips: [
        { matricule: "EMP-001", daysMissed: 2, pizzalandDebt: 15000, otherDeductions: 5000 }
    ]
}

// Run straight through prisma, with one payslip for EMP-001
const seedRun = async (status: "DRAFT" | "FINALIZED" = "DRAFT", period: string = "2026-11-01") => {
    return await prisma.payrollRun.create({
        data: {
            period: new Date(period),
            status: status,
            payslips: {
                create: [{
                    employeeMatricule: "EMP-001",
                    baseSalary: 100000,
                    transportAllowance: 20000,
                    housingAllowance: 30000,
                    otherAllowances: 0,
                    grossSalary: 150000,
                    daysMissed: 0,
                    dailyRate: 5000,
                    daysMissedDeduction: 0,
                    netSalary: 150000
                }]
            }
        }
    })
}

beforeAll(async () => {
    hrToken = await issueTestToken("TEST-HR-001", "HR")
    employeeToken = await issueTestToken("TEST-EMP-001", "Employee")
})

beforeEach(async () => {
    await resetDb()
    await seedEmployee("EMP-001")
    await seedCompensation("EMP-001")
    uploadMock.mockClear()
})

describe("POST /api/v1/hr/payroll/runs", () => {
    // Happy path — numbers are computed and snapshotted on the payslip
    test("201 creates a DRAFT run with computed payslips", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send(validRun)
        expect(res.status).toBe(201)
        expect(res.body.status).toBe("DRAFT")
        expect(res.body.payslips.length).toBe(1)
        expect(res.body.skipped).toEqual([])

        const payslip = res.body.payslips[0]
        expect(payslip.grossSalary).toBe(150000)
        expect(payslip.dailyRate).toBe(5000)
        expect(payslip.daysMissedDeduction).toBe(10000)
        expect(payslip.netSalary).toBe(120000) // 150 000 - 10 000 - 15 000 - 5 000
        expect(payslip.pdfPath).toBeNull()
    })

    // no PDFs at draft time
    test("201 does not upload anything", async () => {
        await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send(validRun)
        expect(uploadMock).not.toHaveBeenCalled()
    })

    test("201 deductions default to 0 when not sent", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [{ matricule: "EMP-001" }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips[0].netSalary).toBe(150000)
    })

    // any day of the month lands on the 1st
    test("201 normalizes the period to the first of the month", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validRun, period: "2026-11-15" })
        expect(res.status).toBe(201)
        expect(res.body.period).toBe("2026-11-01T00:00:00.000Z")
    })

    // one employee without pay rules must not block everybody else
    test("201 skips employees with no active compensation", async () => {
        await seedEmployee("EMP-002")
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validRun, payslips: [...validRun.payslips, { matricule: "EMP-002" }, { matricule: "UNKNOWN" }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips.length).toBe(1)
        expect(res.body.skipped.length).toBe(2)
    })

    // the DB allows one payslip per employee per run
    test("201 keeps the first line when a matricule is listed twice", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validRun, payslips: [...validRun.payslips, { matricule: "EMP-001", daysMissed: 10 }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips.length).toBe(1)
        expect(res.body.payslips[0].daysMissed).toBe(2)
        expect(res.body.skipped.length).toBe(1)
    })

    // a pay rule that starts after the month is not used for it
    test("201 skips a compensation that starts after the period", async () => {
        await seedEmployee("EMP-002")
        await seedCompensation("EMP-002", { effectiveFrom: new Date("2026-12-01") })
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validRun, payslips: [{ matricule: "EMP-002" }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips.length).toBe(0)
        expect(res.body.skipped.length).toBe(1)
    })

    // a past month after a raise keeps the pay that was in force back then
    test("201 uses the compensation in force during the period", async () => {
        await seedEmployee("EMP-002")
        await seedCompensation("EMP-002", { effectiveFrom: new Date("2026-01-01"), effectiveTo: new Date("2026-11-30") })
        await seedCompensation("EMP-002", { effectiveFrom: new Date("2026-12-01"), baseSalary: 200000, reason: "RAISE" })
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [{ matricule: "EMP-002" }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips[0].baseSalary).toBe(100000)
    })

    // a row closed before the month started is history, not pay
    test("201 skips a compensation closed before the period", async () => {
        await seedEmployee("EMP-002")
        await seedCompensation("EMP-002", { effectiveFrom: new Date("2026-01-01"), effectiveTo: new Date("2026-10-31") })
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [{ matricule: "EMP-002" }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips.length).toBe(0)
        expect(res.body.skipped.length).toBe(1)
    })

    // raise on the 15th — the newest row wins for the month
    test("201 takes the newest row when a raise lands mid-month", async () => {
        await seedEmployee("EMP-002")
        await seedCompensation("EMP-002", { effectiveFrom: new Date("2026-01-01"), effectiveTo: new Date("2026-11-14") })
        await seedCompensation("EMP-002", { effectiveFrom: new Date("2026-11-15"), baseSalary: 200000, reason: "RAISE" })
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [{ matricule: "EMP-002" }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips[0].baseSalary).toBe(200000)
    })

    // never persist a negative payslip
    test("201 skips an employee whose net is negative", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [{ matricule: "EMP-001", pizzalandDebt: 200000 }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips.length).toBe(0)
        expect(res.body.skipped.length).toBe(1)
        expect(res.body.skipped[0]).toContain("EMP-001")
    })

    // 0 is skipped too, the rule is net <= 0
    test("201 skips an employee whose net is exactly 0", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [{ matricule: "EMP-001", pizzalandDebt: 150000 }] })
        expect(res.status).toBe(201)
        expect(res.body.payslips.length).toBe(0)
        expect(res.body.skipped.length).toBe(1)
    })

    test("400 on empty payslips", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [] })
        expect(res.status).toBe(400)
        expect(res.body.message).toBe("Bad Schema")
    })

    test("400 on negative days missed", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ period: "2026-11-01", payslips: [{ matricule: "EMP-001", daysMissed: -1 }] })
        expect(res.status).toBe(400)
    })

    // one run per month, even if the day differs
    test("409 when the month already has a run", async () => {
        await seedRun()
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validRun, period: "2026-11-20" })
        expect(res.status).toBe(409)
    })

    test("403 for a non-HR user", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${employeeToken}`)
            .send(validRun)
        expect(res.status).toBe(403)
    })
})

describe("GET /api/v1/hr/payroll/runs", () => {
    test("200 lists every run, newest first", async () => {
        await seedRun("FINALIZED", "2026-10-01")
        await seedRun("DRAFT", "2026-11-01")
        const res = await request(app)
            .get(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.length).toBe(2)
        expect(res.body[0].period).toBe("2026-11-01T00:00:00.000Z")
    })

    test("200 filters on status", async () => {
        await seedRun("FINALIZED", "2026-10-01")
        await seedRun("DRAFT", "2026-11-01")
        const res = await request(app)
            .get(`${BASE}?status=FINALIZED`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.length).toBe(1)
        expect(res.body[0].status).toBe("FINALIZED")
    })

    test("400 on unknown status", async () => {
        const res = await request(app)
            .get(`${BASE}?status=PAID`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(400)
    })
})

describe("GET /api/v1/hr/payroll/runs/:id", () => {
    test("200 returns the run with its payslips", async () => {
        const run = await seedRun()
        const res = await request(app)
            .get(`${BASE}/${run.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.payslips.length).toBe(1)
    })

    test("404 for unknown run", async () => {
        const res = await request(app)
            .get(`${BASE}/unknown-id`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })
})

describe("DELETE /api/v1/hr/payroll/runs/:id", () => {
    // Happy path — run and its payslips are gone
    test("200 deletes a DRAFT run and its payslips", async () => {
        const run = await seedRun()
        const res = await request(app)
            .delete(`${BASE}/${run.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.id).toBe(run.id)
        expect(await prisma.payrollRun.findUnique({ where: { id: run.id } })).toBeNull()
        expect(await prisma.payslip.count({ where: { payrollRunId: run.id } })).toBe(0)
    })

    // the whole point — HR fixes the input and creates the month again
    test("200 then the month can be created again", async () => {
        const run = await seedRun()
        await request(app)
            .delete(`${BASE}/${run.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send(validRun)
        expect(res.status).toBe(201)
    })

    test("404 for unknown run", async () => {
        const res = await request(app)
            .delete(`${BASE}/unknown-id`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })

    // finalized runs are the official record, nothing is deleted
    test("409 for a finalized run", async () => {
        const run = await seedRun("FINALIZED")
        const res = await request(app)
            .delete(`${BASE}/${run.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(409)
        expect(await prisma.payrollRun.findUnique({ where: { id: run.id } })).not.toBeNull()
        expect(await prisma.payslip.count({ where: { payrollRunId: run.id } })).toBe(1)
    })

    test("403 for a non-HR user", async () => {
        const run = await seedRun()
        const res = await request(app)
            .delete(`${BASE}/${run.id}`)
            .set("Authorization", `Bearer ${employeeToken}`)
        expect(res.status).toBe(403)
    })
})

describe("POST /api/v1/hr/payroll/runs/:id/finalize", () => {
    // Happy path — PDF built, uploaded, path saved, run locked
    test("200 finalizes the run and stores the PDFs", async () => {
        const run = await seedRun()
        const res = await request(app)
            .post(`${BASE}/${run.id}/finalize`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.status).toBe("FINALIZED")
        expect(res.body.finalizedAt).not.toBeNull()
        expect(res.body.payslips[0].pdfPath).toBe(`${run.id}/EMP-001.pdf`)

        // a real PDF was handed to storage
        expect(uploadMock).toHaveBeenCalledTimes(1)
        const pdfBuffer = uploadMock.mock.calls[0]![2]
        expect(pdfBuffer.subarray(0, 5).toString()).toBe("%PDF-")
    })

    test("404 for unknown run", async () => {
        const res = await request(app)
            .post(`${BASE}/unknown-id/finalize`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })

    test("409 when the run is already finalized", async () => {
        const run = await seedRun("FINALIZED")
        const res = await request(app)
            .post(`${BASE}/${run.id}/finalize`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(409)
        expect(uploadMock).not.toHaveBeenCalled()
    })

    test("409 when the run has no payslips", async () => {
        const run = await prisma.payrollRun.create({ data: { period: new Date("2026-11-01") } })
        const res = await request(app)
            .post(`${BASE}/${run.id}/finalize`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(409)
    })

    // a failed upload rolls everything back, HR can just retry
    test("500 and still DRAFT when an upload fails", async () => {
        const run = await seedRun()
        uploadMock.mockImplementationOnce(async () => {
            throw new Error("storage is down")
        })
        const res = await request(app)
            .post(`${BASE}/${run.id}/finalize`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(500)

        const after = await prisma.payrollRun.findUnique({ where: { id: run.id }, include: { payslips: true } })
        expect(after?.status).toBe("DRAFT")
        expect(after?.finalizedAt).toBeNull()
        expect(after?.payslips[0]?.pdfPath).toBeNull()
    })
})
