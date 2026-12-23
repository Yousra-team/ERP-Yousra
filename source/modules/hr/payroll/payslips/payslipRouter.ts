import { Router } from "express";
import { downloadPayslipPdf, getPayslip, listPayslipsForEmployee, updatePayslip } from "./payslip";

const router = Router()

// Payslips — created by the runs, only fixable while the run is DRAFT
router.get("/employee/:matricule", listPayslipsForEmployee)
router.get("/:id", getPayslip)
router.get("/:id/pdf", downloadPayslipPdf)
router.patch("/:id", updatePayslip) // DRAFT only, recomputes the net

export default router
