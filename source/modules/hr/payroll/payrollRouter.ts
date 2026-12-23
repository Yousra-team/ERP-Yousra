import { Router } from "express";
import { requireRole } from "../../../lib/auth.middleware";
import compensationRouter from "./compensations/compensationRouter";
import runRouter from "./runs/runRouter";
import payslipRouter from "./payslips/payslipRouter";

const router = Router()

// Payroll — HR only, reads included, salaries are not for every logged-in user
// ALLOW EMPLOYEES TO READ THEIR OWN PAYSLIPS LATER
router.use("/compensations", requireRole(["HR"]), compensationRouter)
router.use("/runs", requireRole(["HR"]), runRouter)
router.use("/payslips", requireRole(["HR"]), payslipRouter)

export default router
