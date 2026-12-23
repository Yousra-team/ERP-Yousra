import { mock } from "bun:test"

// Fake Supabase Storage — tests never upload anything for real
// import this file BEFORE ../helpers so the app picks up the fake
export const uploadMock = mock(async (runId: string, matricule: string, pdfBuffer: Buffer): Promise<string> => {
    return `${runId}/${matricule}.pdf`
})

export const downloadMock = mock(async (path: string): Promise<Buffer> => {
    return Buffer.from("%PDF-fake")
})

mock.module("../../lib/storage", () => {
    return {
        PAYSLIPS_BUCKET: "payslips",
        uploadPayslipPdf: uploadMock,
        downloadPayslipPdf: downloadMock
    }
})
