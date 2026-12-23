import * as z from "zod";
import { PayrollStatus } from "../../../../../generated/prisma/enums";

// what HR types per employee for the month — debt is typed by hand until the Pizzaland integration
const payslipInputSchema = z.object({
    matricule: z.string().min(1),
    daysMissed: z.int("Must be an integer").nonnegative("Not less than zero").default(0),
    pizzalandDebt: z.int("Must be an integer").nonnegative("Not less than zero").default(0),
    otherDeductions: z.int("Must be an integer").nonnegative("Not less than zero").default(0),
})

export const createRunSchema = z.object({
    period: z.coerce.date(),
    payslips: z.array(payslipInputSchema).min(1),
})

// ?status=DRAFT or ?status=FINALIZED, nothing else
export const listRunsQuerySchema = z.object({
    status: z.enum(PayrollStatus).optional(),
})
