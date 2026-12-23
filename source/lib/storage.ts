import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export const PAYSLIPS_BUCKET = "payslips"

// Service role — backend only, bypasses RLS
// created on first use, not at import: createClient throws without SUPABASE_PROJECT_URL,
// and that would take the whole app (and the tests) down on configs that don't have it yet
let supabase: SupabaseClient | null = null

const getClient = (): SupabaseClient => {
    if(!supabase) {
        supabase = createClient(
            process.env.SUPABASE_PROJECT_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )
    }
    return supabase
}

// Upload a PDF buffer and return the storage path
export const uploadPayslipPdf = async (runId: string, matricule: string, pdfBuffer: Buffer): Promise<string> => {
    const path = `${runId}/${matricule}.pdf`
    const { error } = await getClient().storage
        .from(PAYSLIPS_BUCKET)
        .upload(path, pdfBuffer, {
            contentType: "application/pdf",
            upsert: true,   // re-finalize should overwrite
        })
    if(error) throw error
    return path
}

// Download the raw bytes for streaming back to the client
export const downloadPayslipPdf = async (path: string): Promise<Buffer> => {
    const { data, error } = await getClient().storage
        .from(PAYSLIPS_BUCKET)
        .download(path)
    if(error) throw error
    const arrayBuffer = await data.arrayBuffer()
    return Buffer.from(arrayBuffer)
}
