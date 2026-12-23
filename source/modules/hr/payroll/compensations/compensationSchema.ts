import * as z from "zod";
import { CompensationReason } from "../../../../../generated/prisma/enums";

// amounts are whole XAF, no floats for money
// allowances have no .default(0) on purpose — zod 4 keeps defaults inside .partial(),
// so a PATCH would reset them to 0. the DB columns already default to 0
export const createCompensationSchema = z.object({
    employeeMatricule: z.string().min(1),
    effectiveFrom: z.coerce.date(),
    baseSalary: z.int("Must be an integer").nonnegative("Not less than zero"),
    transportAllowance: z.int("Must be an integer").nonnegative("Not less than zero").optional(),
    housingAllowance: z.int("Must be an integer").nonnegative("Not less than zero").optional(),
    otherAllowances: z.int("Must be an integer").nonnegative("Not less than zero").optional(),
    reason: z.enum(CompensationReason),
    contractId: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
})

// typo fixes only — moving a row to another employee is not a typo
export const updateCompensationSchema = createCompensationSchema.omit({ employeeMatricule: true }).partial()
