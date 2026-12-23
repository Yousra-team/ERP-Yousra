// This file contains all the code to auth our employees on other systems

import type { Request, Response } from "express";
import {prisma} from "../../../../lib/prisma";
import * as z from "zod";
import { employeeLoginSchema } from "./authschema";
import { verifyPassword } from "../../../../lib/password";

export const loginEmployees = async (req: Request , res: Response): Promise<void> => {
    try {
        const result = employeeLoginSchema.safeParse(req.body)
        if(!result.success) {
         const fieldErrors = z.flattenError(result.error)
         res.status(400).json({message:"Bad Schema" , error: fieldErrors.fieldErrors})
         return
      };
     
      const data = result.data

      const employee = await prisma.employee.findUniqueOrThrow({
          where: {employeeMatricule : data.matricule},
          include: {user : true}
      });

      if(!employee.user) {
        res.status(404).json({failureCode : "USER_ACCOUNT_NOT_FOUND", message: "There is no user account call HR"})
        return;
      }

      const comparePassword = verifyPassword(data.password , employee.user.password)


    } catch (error) {
       res.status(500).json({message: "Internal server error could not respond", error: error}) 
       console.log(error)
    }
};