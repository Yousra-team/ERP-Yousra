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

export const computeDaysMissedDeduction = (daysMissed: number, dailyRate: number): number => {
    return daysMissed * dailyRate
}

export const computeTotalDeductions = (daysMissedDeduction: number, pizzalandDebt: number, otherDeductions: number): number => {
    return daysMissedDeduction + pizzalandDebt + otherDeductions
}

// can go negative if the debt is bigger than the salary — createRun skips those, it never saves one
export const computeNet = (gross: number, daysMissedDeduction: number, pizzalandDebt: number, otherDeductions: number): number => {
    return gross - computeTotalDeductions(daysMissedDeduction, pizzalandDebt, otherDeductions)
}

// Runs are keyed on the first day of the month, so "2026-11-15" still lands on November
// UTC on purpose — @db.Date columns come back as UTC midnight
export const startOfMonth = (date: Date): Date => {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
}

// day 0 of next month = last day of this month
export const endOfMonth = (date: Date): Date => {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))
}

// Format money with French thousand separator — plain loop, no regex
// 1500000 -> "1 500 000", -15000 -> "-15 000"
export const formatMoney = (amount: number): string => {
    // format the digits only, the minus sign goes back on at the end
    const s = Math.abs(amount).toString()
    let out = ""
    let count = 0
    for(let i = s.length - 1; i >= 0; i--) {
        out = s[i] + out
        count++
        if(count % 3 === 0 && i !== 0) {
            out = " " + out
        }
    }
    if(amount < 0) {
        return "-" + out
    }
    return out
}
