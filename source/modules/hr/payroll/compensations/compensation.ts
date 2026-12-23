import type { Request, Response } from "express";
import {prisma} from "../../../../lib/prisma";
import * as z from "zod";
import { createCompensationSchema, updateCompensationSchema } from "./compensationSchema";

const ONE_DAY = 24 * 60 * 60 * 1000

// New pay rule for an employee — closes the active one in the same tx
// first row ever for an employee is the HIRE case, updateMany just closes nothing
export const createCompensation = async (req: Request , res: Response): Promise<void> => {
    try {
        const result = createCompensationSchema.safeParse(req.body)
        if(!result.success) {
            const fieldErrors = z.flattenError(result.error)
            res.status(400).json({message:"Bad Schema" , error: fieldErrors.fieldErrors})
            return
        }

        const data = result.data

        const employee = await prisma.employee.findUnique({
            where: { employeeMatricule : data.employeeMatricule }
        });

        if(!employee) {
            res.status(404).json({message:"Employee not found"})
            return
        }

        // The new row must start after the active one, or the closing date lands before its start
        const active = await prisma.employeeCompensation.findFirst({
            where: {
                employeeMatricule : data.employeeMatricule,
                effectiveTo : null
            }
        });

        if(active && data.effectiveFrom <= active.effectiveFrom) {
            res.status(409).json({message:"New compensation must start after the current one"})
            return
        }

        const newCompensation = await prisma.$transaction(async (tx) => {
            // close the active row the day before the new one starts
            await tx.employeeCompensation.updateMany({
                where: {
                    employeeMatricule : data.employeeMatricule,
                    effectiveTo : null
                },
                data: {
                    effectiveTo : new Date(data.effectiveFrom.getTime() - ONE_DAY)
                }
            });

            return await tx.employeeCompensation.create({
                data: {
                    ...data
                }
            });
        });

        res.status(201).json(newCompensation)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

// Full pay history of one employee, newest first
export const listCompensations = async (req: Request , res: Response): Promise<void> => {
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

        const compensations = await prisma.employeeCompensation.findMany({
            where: { employeeMatricule : matricule },
            orderBy: { effectiveFrom : "desc" }
        });

        res.status(200).json(compensations)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

export const getCurrentCompensation = async (req: Request , res: Response): Promise<void> => {
    try {
        const matricule : string = req.params.matricule as string

        if(!matricule) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const compensation = await prisma.employeeCompensation.findFirst({
            where: {
                employeeMatricule : matricule,
                effectiveTo : null
            }
        });

        if(!compensation) {
            res.status(404).json({message:"No active compensation for this employee"})
            return
        }

        res.status(200).json(compensation)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};

// Typo corrections only — raises go through createCompensation so history is kept
export const updateCompensation = async (req: Request , res: Response): Promise<void> => {
    try {
        const id : string = req.params.id as string

        if(!id) {
            res.status(400).json({message:"Invalid Parameters"})
            return
        }

        const result = updateCompensationSchema.safeParse(req.body)
        if(!result.success) {
            const fieldErrors = z.flattenError(result.error)
            res.status(400).json({message:"Bad Schema" , error: fieldErrors.fieldErrors})
            return
        }

        const data = result.data

        const existing = await prisma.employeeCompensation.findUnique({
            where: { id : id }
        });

        if(!existing) {
            res.status(404).json({message:"Compensation not found"})
            return
        }

        const compensation = await prisma.employeeCompensation.update({
            where: { id : id },
            data: {
                ...data
            }
        });

        res.status(200).json(compensation)
    } catch (error) {
        res.status(500).json({message:"Internal server error"})
        console.log(error)
    }
};
