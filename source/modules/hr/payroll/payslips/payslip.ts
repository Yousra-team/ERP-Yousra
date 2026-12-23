import type { Request, Response } from "express";
import {prisma} from "../../../../lib/prisma";
import { downloadPayslipPdf as downloadFromStorage } from "../../../../lib/storage";
import * as z from "zod";
import { updatePayslipSchema } from "./payslipSchema";
import { computeDaysMissedDeduction, computeNet } from "../calculations";

// Payslips are created by the runs — here we read them, and fix them while the run is still DRAFT

export const getPayslip = async (req: Request , res: Response): Promise<void> => {
    try {
        const id : string = req.params.id as string

        if(!id) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const payslip = await prisma.payslip.findUnique({
            where: { id : id },
            include: {
                employee : true,
                payrollRun : true
            }
        });

        if(!payslip) {
            res.status(404).json({message:"Payslip not found"})
            return
        }

        res.status(200).json(payslip)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

// Every month for one employee, newest first
export const listPayslipsForEmployee = async (req: Request , res: Response): Promise<void> => {
    try {
        const matricule : string = req.params.matricule as string

        if(!matricule) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const employee = await prisma.employee.findUnique({
            where: { employeeMatricule : matricule }
        });

        if(!employee) {
            res.status(404).json({message:"Employee not found"})
            return
        }

        const payslips = await prisma.payslip.findMany({
            where: { employeeMatricule : matricule },
            include: { payrollRun : true },
            orderBy: { payrollRun : { period : "desc" } }
        });

        res.status(200).json(payslips)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

// Fix days missed / deductions on a DRAFT payslip and recompute the net
// salary amounts stay as snapshotted, a pay change goes through compensations + a new run
export const updatePayslip = async (req: Request , res: Response): Promise<void> => {
    try {
        const id : string = req.params.id as string

        if(!id) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const result = updatePayslipSchema.safeParse(req.body)
        if(!result.success) {
            const fieldErrors = z.flattenError(result.error)
            res.status(400).json({message:"Bad Schema" , error: fieldErrors.fieldErrors})
            return
        }

        const data = result.data

        const payslip = await prisma.payslip.findUnique({
            where: { id : id },
            include: { payrollRun : true }
        });

        if(!payslip) {
            res.status(404).json({message:"Payslip not found"})
            return
        }

        // finalized = the PDF is already stored, the numbers can't move anymore
        if(payslip.payrollRun.status === "FINALIZED") {
            res.status(409).json({message:"Payslip belongs to a finalized run"})
            return
        }

        // whatever wasn't sent keeps its current value
        const daysMissed = data.daysMissed ?? payslip.daysMissed
        const pizzalandDebt = data.pizzalandDebt ?? payslip.pizzalandDebt
        const otherDeductions = data.otherDeductions ?? payslip.otherDeductions

        // recompute from the snapshot, not from today's compensation
        const daysMissedDeduction = computeDaysMissedDeduction(daysMissed, payslip.dailyRate)
        const net = computeNet(payslip.grossSalary, daysMissedDeduction, pizzalandDebt, otherDeductions)

        // same rule as createRun, never persist a payslip with nothing to pay
        if(net <= 0) {
            res.status(409).json({message:`Net would be ${net}, deductions are bigger than the salary`})
            return
        }

        const updated = await prisma.payslip.update({
            where: { id : id },
            data: {
                daysMissed : daysMissed,
                daysMissedDeduction : daysMissedDeduction,
                pizzalandDebt : pizzalandDebt,
                otherDeductions : otherDeductions,
                netSalary : net
            }
        });

        res.status(200).json(updated)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

// Streams the PDF stored at finalize — never regenerated here
export const downloadPayslipPdf = async (req: Request , res: Response): Promise<void> => {
    try {
        const id : string = req.params.id as string

        if(!id) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const payslip = await prisma.payslip.findUnique({
            where: { id : id },
            include: { payrollRun : true }
        });

        if(!payslip) {
            res.status(404).json({message:"Payslip not found"})
            return
        }

        if(!payslip.pdfPath) {
            res.status(404).json({message:"Payslip not finalized yet"})
            return
        }

        const pdf = await downloadFromStorage(payslip.pdfPath)

        // 2026-11-01 -> 2026-11
        const period = payslip.payrollRun.period.toISOString().slice(0, 7)

        res.setHeader("Content-Type", "application/pdf")
        res.setHeader("Content-Disposition", `attachment; filename="bulletin_${payslip.employeeMatricule}_${period}.pdf"`)
        res.status(200).send(pdf)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};
