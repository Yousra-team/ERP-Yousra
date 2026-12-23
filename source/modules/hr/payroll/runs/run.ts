import type { Request, Response } from "express";
import {prisma} from "../../../../lib/prisma";
import { uploadPayslipPdf } from "../../../../lib/storage";
import * as z from "zod";
import { createRunSchema, listRunsQuerySchema } from "./runSchema";
import { computeDailyRate, computeDaysMissedDeduction, computeGross, computeNet, endOfMonth, startOfMonth } from "../calculations";
import { buildPayslipPdf, payslipPdfInclude } from "../payslips/pdfTemplate";

// Create the month's run as DRAFT and compute every payslip — no PDFs here
export const createRun = async (req: Request , res: Response): Promise<void> => {
    try {
        const result = createRunSchema.safeParse(req.body)
        if(!result.success) {
            const fieldErrors = z.flattenError(result.error)
            res.status(400).json({message:"Bad Schema" , error: fieldErrors.fieldErrors})
            return
        }

        const data = result.data
        const periodStart = startOfMonth(data.period)
        const periodEnd = endOfMonth(data.period)

        // One run per month
        const existingRun = await prisma.payrollRun.findUnique({
            where: { period : periodStart }
        });

        if(existingRun) {
            res.status(409).json({message:"A payroll run already exists for this period"})
            return
        }

        // employees we could not pay, with the reason — the run still goes through for the others
        const skipped: string[] = []

        const run = await prisma.$transaction(async (tx) => {
            const newRun = await tx.payrollRun.create({
                data: {
                    period : periodStart,
                    status : "DRAFT"
                }
            });

            const done: string[] = []

            for(const input of data.payslips) {
                // the DB allows one payslip per employee per run
                if(done.includes(input.matricule)) {
                    skipped.push(`${input.matricule}: listed twice, kept the first one`)
                    continue
                }
                done.push(input.matricule)

                // The row in force during the period, not today's — a past month after a raise keeps the old pay
                // started on or before the last day, and not closed before the first day
                // if a raise lands mid-month the newest row wins
                const compensation = await tx.employeeCompensation.findFirst({
                    where: {
                        employeeMatricule : input.matricule,
                        effectiveFrom : { lte : periodEnd },
                        OR: [
                            { effectiveTo : null },
                            { effectiveTo : { gte : periodStart } }
                        ]
                    },
                    orderBy: { effectiveFrom : "desc" }
                });

                if(!compensation) {
                    skipped.push(`${input.matricule}: no active compensation`)
                    continue
                }

                const gross = computeGross(compensation.baseSalary, compensation.transportAllowance, compensation.housingAllowance, compensation.otherAllowances)
                const dailyRate = computeDailyRate(gross)
                const daysMissedDeduction = computeDaysMissedDeduction(input.daysMissed, dailyRate)
                const net = computeNet(gross, daysMissedDeduction, input.pizzalandDebt, input.otherDeductions)

                // never persist a payslip with nothing (or less than nothing) to pay
                if(net <= 0) {
                    skipped.push(`${input.matricule}: net is ${net}, deductions are bigger than the salary`)
                    continue
                }

                // Snapshot everything — an old payslip never reads live compensation again
                await tx.payslip.create({
                    data: {
                        payrollRunId : newRun.id,
                        employeeMatricule : input.matricule,
                        baseSalary : compensation.baseSalary,
                        transportAllowance : compensation.transportAllowance,
                        housingAllowance : compensation.housingAllowance,
                        otherAllowances : compensation.otherAllowances,
                        grossSalary : gross,
                        daysMissed : input.daysMissed,
                        dailyRate : dailyRate,
                        daysMissedDeduction : daysMissedDeduction,
                        pizzalandDebt : input.pizzalandDebt,
                        otherDeductions : input.otherDeductions,
                        netSalary : net
                    }
                });
            }

            return await tx.payrollRun.findUnique({
                where: { id : newRun.id },
                include: { payslips : true }
            });
        });

        res.status(201).json({...run, skipped : skipped})
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

export const listRuns = async (req: Request , res: Response): Promise<void> => {
    try {
        const result = listRunsQuerySchema.safeParse(req.query)
        if(!result.success) {
            const fieldErrors = z.flattenError(result.error)
            res.status(400).json({message:"Bad Schema" , error: fieldErrors.fieldErrors})
            return
        }

        // only filter on status when it was sent
        const where: { status?: "DRAFT" | "FINALIZED" } = {}
        if(result.data.status) {
            where.status = result.data.status
        }

        const runs = await prisma.payrollRun.findMany({
            where: where,
            orderBy: { period : "desc" }
        });

        res.status(200).json(runs)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

export const getRun = async (req: Request , res: Response): Promise<void> => {
    try {
        const id : string = req.params.id as string

        if(!id) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const run = await prisma.payrollRun.findUnique({
            where: { id : id },
            include: { payslips : true }
        });

        if(!run) {
            res.status(404).json({message:"Payroll run not found"})
            return
        }

        res.status(200).json(run)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

// Throw away a DRAFT run so HR can create the month again
// finalized runs stay forever, their PDFs are the official record
export const deleteRun = async (req: Request , res: Response): Promise<void> => {
    try {
        const id : string = req.params.id as string

        if(!id) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const run = await prisma.payrollRun.findUnique({
            where: { id : id }
        });

        if(!run) {
            res.status(404).json({message:"Payroll run not found"})
            return
        }

        if(run.status === "FINALIZED") {
            res.status(409).json({message:"A finalized payroll run cannot be deleted"})
            return
        }

        // payslips first, the FK on payroll_run_id is RESTRICT
        const deletedRun = await prisma.$transaction(async (tx) => {
            await tx.payslip.deleteMany({
                where: { payrollRunId : id }
            });

            return await tx.payrollRun.delete({
                where: { id : id }
            });
        });

        res.status(200).json(deletedRun)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

// Lock the run, build every PDF once and store it — downloads read the stored file after this
export const finalizeRun = async (req: Request , res: Response): Promise<void> => {
    try {
        const id : string = req.params.id as string

        if(!id) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const run = await prisma.payrollRun.findUnique({
            where: { id : id },
            include: { payslips : { include : payslipPdfInclude } }
        });

        if(!run) {
            res.status(404).json({message:"Payroll run not found"})
            return
        }

        if(run.status === "FINALIZED") {
            res.status(409).json({message:"Payroll run is already finalized"})
            return
        }

        // every employee could have been skipped at creation
        if(run.payslips.length === 0) {
            res.status(409).json({message:"Payroll run has no payslips"})
            return
        }

        // same date on the run and on every "Fait à Douala, le"
        const finalizedAt = new Date()

        // uploads inside the tx — if any fails we roll back so the state stays consistent
        // files already uploaded stay in the bucket, a retry overwrites them (upsert)
        const finalizedRun = await prisma.$transaction(async (tx) => {
            for(const payslip of run.payslips) {
                const pdf = await buildPayslipPdf(payslip, finalizedAt)
                const pdfPath = await uploadPayslipPdf(run.id, payslip.employeeMatricule, pdf)

                await tx.payslip.update({
                    where: { id : payslip.id },
                    data: { pdfPath : pdfPath }
                });
            }

            return await tx.payrollRun.update({
                where: { id : run.id },
                data: {
                    status : "FINALIZED",
                    finalizedAt : finalizedAt
                },
                include: { payslips : true }
            });
        }, { timeout : 60000 }); // prisma's default 5s is too short for PDFs + uploads

        res.status(200).json(finalizedRun)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};
