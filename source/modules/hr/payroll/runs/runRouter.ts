import { Router } from "express";
import { createRun, deleteRun, finalizeRun, getRun, listRuns } from "./run";

const router = Router()

// Runs
router.post("/" , createRun)
router.get("/" , listRuns) // ?status=DRAFT or FINALIZED
router.get("/:id", getRun)
router.post("/:id/finalize", finalizeRun) // builds + stores the PDFs, no edits after this
router.delete("/:id", deleteRun) // DRAFT only

export default router
