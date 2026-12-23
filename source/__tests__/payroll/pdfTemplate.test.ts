import { describe, test, expect } from "bun:test"
import { buildPayslipDocDefinition, buildPayslipPdf, type PayslipWithEmployee } from "../../modules/hr/payroll/payslips/pdfTemplate"

// No DB here — a payslip shaped like what finalize loads
// cast because the test only fills the fields the template reads
const makePayslip = (overrides: object = {}, positions: object[] = []): PayslipWithEmployee => {
    return {
        id: "payslip-1",
        payrollRunId: "run-1",
        employeeMatricule: "EMP-2024-08-001",
        baseSalary: 100000,
        transportAllowance: 20000,
        housingAllowance: 30000,
        otherAllowances: 0,
        grossSalary: 150000,
        daysMissed: 2,
        dailyRate: 5000,
        daysMissedDeduction: 10000,
        pizzalandDebt: 15000,
        otherDeductions: 5000,
        netSalary: 120000,
        pdfPath: null,
        createdAt: new Date(),
        payrollRun: {
            id: "run-1",
            period: new Date("2026-11-01"),
            status: "DRAFT",
            createdAt: new Date(),
            finalizedAt: null
        },
        employee: {
            employeeMatricule: "EMP-2024-08-001",
            firstName: "Jean",
            middleName: null,
            lastName: "Mbarga",
            hireDate: new Date("2024-08-05"),
            positions: positions
        },
        ...overrides
    } as unknown as PayslipWithEmployee
}

const signedAt = new Date("2026-12-02T10:00:00Z")

// the whole doc definition as one string, easy to search
const docText = (payslip: PayslipWithEmployee): string => {
    return JSON.stringify(buildPayslipDocDefinition(payslip, signedAt))
}

describe("buildPayslipDocDefinition", () => {
    test("A4 with the letterhead margins", () => {
        const doc = buildPayslipDocDefinition(makePayslip(), signedAt)
        expect(doc.pageSize).toBe("A4")
        expect(doc.pageMargins).toEqual([40, 150, 40, 90])
    })

    test("title and French period", () => {
        const text = docText(makePayslip())
        expect(text).toContain("BULLETIN DE PAIE")
        expect(text).toContain("Période : Novembre 2026")
    })

    test("employee block", () => {
        const text = docText(makePayslip())
        expect(text).toContain("Jean Mbarga")
        expect(text).toContain("EMP-2024-08-001")
        expect(text).toContain("05/08/2024")
    })

    test("middle name when there is one", () => {
        const payslip = makePayslip()
        payslip.employee.middleName = "Pierre"
        expect(docText(payslip)).toContain("Jean Pierre Mbarga")
    })

    test("position and department from the primary assignment", () => {
        const payslip = makePayslip({}, [{ position: { title: "Accountant", department: { name: "Finance" } } }])
        const text = docText(payslip)
        expect(text).toContain("Accountant")
        expect(text).toContain("Finance")
    })

    test("gains, deductions and net with French formatting", () => {
        const text = docText(makePayslip())
        expect(text).toContain("100 000")
        expect(text).toContain("150 000") // brut
        expect(text).toContain("(2 × 5 000)")
        expect(text).toContain("30 000") // total retenues 10 000 + 15 000 + 5 000
        expect(text).toContain("NET À PAYER : 120 000 FCFA")
    })

    test("signed in Douala on the finalize date", () => {
        const text = docText(makePayslip())
        expect(text).toContain("Fait à Douala, le 02/12/2026")
        expect(text).toContain("Signature employeur")
        expect(text).toContain("Signature employé")
    })

    // the letterhead paper carries the company info, and nothing is colored
    test("no company info and no colors", () => {
        const text = docText(makePayslip())
        expect(text).not.toContain("Yousra")
        expect(text).not.toContain("fillColor")
        expect(text).not.toContain("image")
    })
})

describe("buildPayslipPdf", () => {
    test("returns a real PDF buffer", async () => {
        const pdf = await buildPayslipPdf(makePayslip(), signedAt)
        expect(pdf.length).toBeGreaterThan(1000)
        expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
    })
})
