import * as z from "zod";

// Fix a DRAFT payslip — only what HR types by hand, salary amounts come from the compensation snapshot
// declared on its own instead of runSchema's payslipInputSchema.partial(): those fields have .default(0),
// zod 4 keeps defaults inside .partial(), and a PATCH of daysMissed alone would wipe the debt
export const updatePayslipSchema = z.object({
    daysMissed: z.int("Must be an integer").nonnegative("Not less than zero").optional(),
    pizzalandDebt: z.int("Must be an integer").nonnegative("Not less than zero").optional(),
    otherDeductions: z.int("Must be an integer").nonnegative("Not less than zero").optional(),
})
