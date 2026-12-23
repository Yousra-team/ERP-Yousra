import * as z from "zod";

export const employeeLoginSchema = z.object({
    matricule : z.string(),
    password: z.string()
});