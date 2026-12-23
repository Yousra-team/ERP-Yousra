import { downloadMock } from "./storageMock" // first, so the app gets the fake storage
import { describe, test, expect, beforeAll, beforeEach } from "bun:test"
import request from "supertest"
import { buildTestApp, issueTestToken, resetDb, seedEmployee } from "../helpers"
import { prisma } from "../../lib/prisma"

const app = buildTestApp()
const BASE = "/api/v1/hr/payroll/payslips"
let hrToken: string
let employeeToken: string

// one run + one payslip for EMP-001, pdfPath only when finalized
const seedPayslip = async (period: string = "2026-11-01", pdfPath: string | null = null) => {
    const run = await prisma.payrollRun.create({
        data: {
            period: new Date(period),
            status: pdfPath ? "FINALIZED" : "DRAFT"
        }
    })
    return await prisma.payslip.create({
        data: {
            payrollRunId: run.id,
            employeeMatricule: "EMP-001",
            baseSalary: 100000,
            transportAllowance: 20000,
            housingAllowance: 30000,
            otherAllowances: 0,
            grossSalary: 150000,
            daysMissed: 0,
            dailyRate: 5000,
            daysMissedDeduction: 0,
            netSalary: 150000,
            pdfPath: pdfPath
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
    downloadMock.mockClear()
})

describe("GET /api/v1/hr/payroll/payslips/:id", () => {
    test("200 returns the payslip with employee and run", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .get(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.netSalary).toBe(150000)
        expect(res.body.employee.employeeMatricule).toBe("EMP-001")
        expect(res.body.payrollRun.period).toBe("2026-11-01T00:00:00.000Z")
    })

    test("404 for unknown payslip", async () => {
        const res = await request(app)
            .get(`${BASE}/unknown-id`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })

    test("403 for a non-HR user", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .get(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${employeeToken}`)
        expect(res.status).toBe(403)
    })
})

describe("GET /api/v1/hr/payroll/payslips/employee/:matricule", () => {
    test("200 lists every month, newest first", async () => {
        await seedPayslip("2026-10-01")
        await seedPayslip("2026-11-01")
        const res = await request(app)
            .get(`${BASE}/employee/EMP-001`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.length).toBe(2)
        expect(res.body[0].payrollRun.period).toBe("2026-11-01T00:00:00.000Z")
    })

    test("200 empty list when the employee has no payslips", async () => {
        const res = await request(app)
            .get(`${BASE}/employee/EMP-001`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body).toEqual([])
    })

    test("404 for unknown employee", async () => {
        const res = await request(app)
            .get(`${BASE}/employee/UNKNOWN`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })
})

// seeded payslip: gross 150 000, daily rate 5 000, no deductions -> net 150 000
describe("PATCH /api/v1/hr/payroll/payslips/:id", () => {
    // Happy path — deductions recomputed from the snapshot
    test("200 fixes days missed and recomputes the net", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .patch(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ daysMissed: 2, pizzalandDebt: 15000 })
        expect(res.status).toBe(200)
        expect(res.body.daysMissedDeduction).toBe(10000)
        expect(res.body.netSalary).toBe(125000) // 150 000 - 10 000 - 15 000
        expect(res.body.grossSalary).toBe(150000) // snapshot untouched
    })

    // fields not sent keep their value, they are not reset to 0
    test("200 keeps what was not sent", async () => {
        const payslip = await seedPayslip()
        await prisma.payslip.update({ where: { id: payslip.id }, data: { pizzalandDebt: 15000, netSalary: 135000 } })
        const res = await request(app)
            .patch(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ daysMissed: 1 })
        expect(res.status).toBe(200)
        expect(res.body.pizzalandDebt).toBe(15000)
        expect(res.body.netSalary).toBe(130000) // 150 000 - 5 000 - 15 000
    })

    // salary amounts come from the compensation, not from here
    test("200 ignores salary fields", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .patch(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ baseSalary: 999999, daysMissed: 0 })
        expect(res.status).toBe(200)
        expect(res.body.baseSalary).toBe(100000)
        expect(res.body.netSalary).toBe(150000)
    })

    test("400 on negative days missed", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .patch(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ daysMissed: -1 })
        expect(res.status).toBe(400)
        expect(res.body.message).toBe("Bad Schema")
    })

    test("404 for unknown payslip", async () => {
        const res = await request(app)
            .patch(`${BASE}/unknown-id`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ daysMissed: 1 })
        expect(res.status).toBe(404)
    })

    // the PDF is stored, the numbers can't move anymore
    test("409 on a finalized run", async () => {
        const payslip = await seedPayslip("2026-11-01", "run-1/EMP-001.pdf")
        const res = await request(app)
            .patch(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ daysMissed: 1 })
        expect(res.status).toBe(409)
        const after = await prisma.payslip.findUnique({ where: { id: payslip.id } })
        expect(after?.daysMissed).toBe(0)
    })

    // never persist a payslip with nothing to pay
    test("409 when the net would be 0 or less, nothing saved", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .patch(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ pizzalandDebt: 150000 })
        expect(res.status).toBe(409)
        const after = await prisma.payslip.findUnique({ where: { id: payslip.id } })
        expect(after?.pizzalandDebt).toBe(0)
        expect(after?.netSalary).toBe(150000)
    })

    test("403 for a non-HR user", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .patch(`${BASE}/${payslip.id}`)
            .set("Authorization", `Bearer ${employeeToken}`)
            .send({ daysMissed: 1 })
        expect(res.status).toBe(403)
    })
})

describe("GET /api/v1/hr/payroll/payslips/:id/pdf", () => {
    // Happy path — streams the stored file, nothing regenerated
    test("200 streams the stored PDF", async () => {
        const payslip = await seedPayslip("2026-11-01", "run-1/EMP-001.pdf")
        const res = await request(app)
            .get(`${BASE}/${payslip.id}/pdf`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.headers["content-type"]).toBe("application/pdf")
        expect(res.headers["content-disposition"]).toBe(`attachment; filename="bulletin_EMP-001_2026-11.pdf"`)
        expect(Buffer.from(res.body).toString()).toBe("%PDF-fake")
        expect(downloadMock).toHaveBeenCalledWith("run-1/EMP-001.pdf")
    })

    test("404 when the run is not finalized yet", async () => {
        const payslip = await seedPayslip()
        const res = await request(app)
            .get(`${BASE}/${payslip.id}/pdf`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
        expect(res.body.message).toBe("Payslip not finalized yet")
        expect(downloadMock).not.toHaveBeenCalled()
    })

    test("404 for unknown payslip", async () => {
        const res = await request(app)
            .get(`${BASE}/unknown-id/pdf`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })

    test("500 when storage fails", async () => {
        const payslip = await seedPayslip("2026-11-01", "run-1/EMP-001.pdf")
        downloadMock.mockImplementationOnce(async () => {
            throw new Error("storage is down")
        })
        const res = await request(app)
            .get(`${BASE}/${payslip.id}/pdf`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(500)
    })
})
