import { describe, test, expect } from "bun:test"
import { computeDailyRate, computeDaysMissedDeduction, computeGross, computeNet, computeTotalDeductions, endOfMonth, formatMoney, startOfMonth } from "../../modules/hr/payroll/calculations"

// Pure math — no DB, no app

describe("computeGross", () => {
    test("adds base and every allowance", () => {
        expect(computeGross(100000, 20000, 30000, 5000)).toBe(155000)
    })

    test("base only when there are no allowances", () => {
        expect(computeGross(80000, 0, 0, 0)).toBe(80000)
    })
})

describe("computeDailyRate", () => {
    test("gross over 30 days", () => {
        expect(computeDailyRate(150000)).toBe(5000)
    })

    // money is Int in the DB, never a float
    test("rounds to a whole franc", () => {
        expect(computeDailyRate(100000)).toBe(3333)
        expect(computeDailyRate(100010)).toBe(3334)
    })

    test("0 when gross is 0", () => {
        expect(computeDailyRate(0)).toBe(0)
    })
})

describe("computeDaysMissedDeduction", () => {
    test("days times the daily rate", () => {
        expect(computeDaysMissedDeduction(2, 5000)).toBe(10000)
    })

    test("0 when nothing was missed", () => {
        expect(computeDaysMissedDeduction(0, 5000)).toBe(0)
    })
})

describe("computeTotalDeductions", () => {
    test("adds the three deductions", () => {
        expect(computeTotalDeductions(10000, 15000, 5000)).toBe(30000)
    })
})

describe("computeNet", () => {
    test("gross minus every deduction", () => {
        expect(computeNet(150000, 10000, 15000, 5000)).toBe(120000)
    })

    test("gross when there is nothing to take off", () => {
        expect(computeNet(150000, 0, 0, 0)).toBe(150000)
    })

    // the math allows it, createRun is the one that skips it
    test("goes negative when the debt is bigger than the salary", () => {
        expect(computeNet(50000, 0, 60000, 0)).toBe(-10000)
    })
})

describe("formatMoney", () => {
    test("French thousand separator", () => {
        expect(formatMoney(1500000)).toBe("1 500 000")
        expect(formatMoney(150000)).toBe("150 000")
        expect(formatMoney(15000)).toBe("15 000")
    })

    test("no separator under 1000", () => {
        expect(formatMoney(0)).toBe("0")
        expect(formatMoney(999)).toBe("999")
    })

    test("exact multiples of 1000", () => {
        expect(formatMoney(1000)).toBe("1 000")
        expect(formatMoney(100000)).toBe("100 000")
    })

    // the sign must not get a space after it
    test("negative amounts", () => {
        expect(formatMoney(-150000)).toBe("-150 000")
        expect(formatMoney(-500)).toBe("-500")
    })
})

describe("startOfMonth / endOfMonth", () => {
    test("any day lands on the first of its month", () => {
        expect(startOfMonth(new Date("2026-11-15")).toISOString()).toBe("2026-11-01T00:00:00.000Z")
        expect(startOfMonth(new Date("2026-11-01")).toISOString()).toBe("2026-11-01T00:00:00.000Z")
    })

    test("last day of the month", () => {
        expect(endOfMonth(new Date("2026-11-15")).toISOString()).toBe("2026-11-30T00:00:00.000Z")
        expect(endOfMonth(new Date("2026-12-01")).toISOString()).toBe("2026-12-31T00:00:00.000Z")
    })

    test("february, leap year or not", () => {
        expect(endOfMonth(new Date("2028-02-10")).toISOString()).toBe("2028-02-29T00:00:00.000Z")
        expect(endOfMonth(new Date("2027-02-10")).toISOString()).toBe("2027-02-28T00:00:00.000Z")
    })
})
