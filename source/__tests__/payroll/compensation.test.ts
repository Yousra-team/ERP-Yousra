import { describe, test, expect, beforeAll, beforeEach } from "bun:test"
import request from "supertest"
import { buildTestApp, issueTestToken, resetDb, seedCompensation, seedEmployee } from "../helpers"
import { prisma } from "../../lib/prisma"

const app = buildTestApp()
const BASE = "/api/v1/hr/payroll/compensations"
let hrToken: string
let employeeToken: string

const validCompensation = {
    employeeMatricule: "EMP-001",
    effectiveFrom: "2026-01-01",
    baseSalary: 100000,
    transportAllowance: 20000,
    housingAllowance: 30000,
    reason: "HIRE"
}

beforeAll(async () => {
    hrToken = await issueTestToken("TEST-HR-001", "HR")
    employeeToken = await issueTestToken("TEST-EMP-001", "Employee")
})

beforeEach(async () => {
    await resetDb()
    await seedEmployee("EMP-001")
})

describe("POST /api/v1/hr/payroll/compensations", () => {
    // Happy path — first row ever, the HIRE case
    test("201 creates the first compensation", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send(validCompensation)
        expect(res.status).toBe(201)
        expect(res.body.baseSalary).toBe(100000)
        expect(res.body.otherAllowances).toBe(0) // DB default
        expect(res.body.effectiveTo).toBeNull()
    })

    // A raise closes the active row the day before
    test("201 on a raise, the old row is closed", async () => {
        const old = await seedCompensation("EMP-001")
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validCompensation, effectiveFrom: "2026-06-01", baseSalary: 120000, reason: "RAISE" })
        expect(res.status).toBe(201)

        const closed = await prisma.employeeCompensation.findUnique({ where: { id: old.id } })
        expect(closed?.effectiveTo?.toISOString()).toBe("2026-05-31T00:00:00.000Z")

        const active = await prisma.employeeCompensation.findMany({ where: { employeeMatricule: "EMP-001", effectiveTo: null } })
        expect(active.length).toBe(1)
        expect(active[0]?.baseSalary).toBe(120000)
    })

    test("400 on negative salary", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validCompensation, baseSalary: -1 })
        expect(res.status).toBe(400)
        expect(res.body.message).toBe("Bad Schema")
    })

    // money is Int, no floats
    test("400 on a decimal amount", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validCompensation, baseSalary: 1000.5 })
        expect(res.status).toBe(400)
    })

    test("400 on unknown reason", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validCompensation, reason: "BONUS" })
        expect(res.status).toBe(400)
    })

    test("404 for unknown employee", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validCompensation, employeeMatricule: "UNKNOWN" })
        expect(res.status).toBe(404)
    })

    // would close the old row before it even started
    test("409 when the new row does not start after the active one", async () => {
        await seedCompensation("EMP-001", { effectiveFrom: new Date("2026-06-01") })
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ ...validCompensation, effectiveFrom: "2026-06-01", reason: "RAISE" })
        expect(res.status).toBe(409)
    })

    // salaries are HR only
    test("403 for a non-HR user", async () => {
        const res = await request(app)
            .post(BASE)
            .set("Authorization", `Bearer ${employeeToken}`)
            .send(validCompensation)
        expect(res.status).toBe(403)
    })
})

describe("GET /api/v1/hr/payroll/compensations/:matricule", () => {
    test("200 lists the history, newest first", async () => {
        await seedCompensation("EMP-001", { effectiveFrom: new Date("2026-01-01"), effectiveTo: new Date("2026-05-31") })
        await seedCompensation("EMP-001", { effectiveFrom: new Date("2026-06-01"), baseSalary: 120000, reason: "RAISE" })
        const res = await request(app)
            .get(`${BASE}/EMP-001`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.length).toBe(2)
        expect(res.body[0].baseSalary).toBe(120000)
    })

    test("404 for unknown employee", async () => {
        const res = await request(app)
            .get(`${BASE}/UNKNOWN`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })

    // reads are HR only too
    test("403 for a non-HR user", async () => {
        const res = await request(app)
            .get(`${BASE}/EMP-001`)
            .set("Authorization", `Bearer ${employeeToken}`)
        expect(res.status).toBe(403)
    })
})

describe("GET /api/v1/hr/payroll/compensations/:matricule/current", () => {
    test("200 returns the active row", async () => {
        await seedCompensation("EMP-001", { effectiveFrom: new Date("2026-01-01"), effectiveTo: new Date("2026-05-31") })
        await seedCompensation("EMP-001", { effectiveFrom: new Date("2026-06-01"), baseSalary: 120000, reason: "RAISE" })
        const res = await request(app)
            .get(`${BASE}/EMP-001/current`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(200)
        expect(res.body.baseSalary).toBe(120000)
    })

    test("404 when the employee has no active row", async () => {
        const res = await request(app)
            .get(`${BASE}/EMP-001/current`)
            .set("Authorization", `Bearer ${hrToken}`)
        expect(res.status).toBe(404)
    })
})

describe("PATCH /api/v1/hr/payroll/compensations/:id", () => {
    test("200 fixes a typo", async () => {
        const compensation = await seedCompensation("EMP-001")
        const res = await request(app)
            .patch(`${BASE}/${compensation.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ baseSalary: 110000 })
        expect(res.status).toBe(200)
        expect(res.body.baseSalary).toBe(110000)
    })

    // fields that were not sent must not be reset to 0
    test("200 leaves the other amounts alone", async () => {
        const compensation = await seedCompensation("EMP-001")
        const res = await request(app)
            .patch(`${BASE}/${compensation.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ notes: "typo on the contract" })
        expect(res.status).toBe(200)
        expect(res.body.transportAllowance).toBe(20000)
        expect(res.body.housingAllowance).toBe(30000)
    })

    test("400 on bad amount", async () => {
        const compensation = await seedCompensation("EMP-001")
        const res = await request(app)
            .patch(`${BASE}/${compensation.id}`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ baseSalary: "a lot" })
        expect(res.status).toBe(400)
    })

    test("404 for unknown compensation", async () => {
        const res = await request(app)
            .patch(`${BASE}/unknown-id`)
            .set("Authorization", `Bearer ${hrToken}`)
            .send({ baseSalary: 110000 })
        expect(res.status).toBe(404)
    })
})
