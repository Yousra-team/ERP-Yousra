import { Router } from "express";
import { createCompensation, getCurrentCompensation, listCompensations, updateCompensation } from "./compensation";

const router = Router()

// Compensations
router.post("/" , createCompensation)
router.get("/:matricule/current", getCurrentCompensation) // longer path first so the intent is obvious
router.get("/:matricule", listCompensations)
router.patch("/:id", updateCompensation)

export default router
