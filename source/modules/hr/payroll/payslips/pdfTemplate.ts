import pdfmake from "pdfmake";
import type { TDocumentDefinitions } from "pdfmake/interfaces";
import type { Prisma } from "../../../../../generated/prisma/client";
import { computeTotalDeductions, formatMoney } from "../calculations";

// Printed on Yousra's papier d'en-tête — the letterhead already has the logo, name, address and contacts
// so NONE of that goes in here. Black on white only, the letterhead carries the brand

// Roboto ships with pdfmake, no custom font files
const fontFile = (name: string): string => {
    return require.resolve(`pdfmake/fonts/Roboto/${name}`)
}
const FONT_FILES = [
    fontFile("Roboto-Regular.ttf"),
    fontFile("Roboto-Medium.ttf"),
    fontFile("Roboto-Italic.ttf"),
    fontFile("Roboto-MediumItalic.ttf"),
]

pdfmake.setFonts({
    Roboto: {
        normal: FONT_FILES[0]!,
        bold: FONT_FILES[1]!,
        italics: FONT_FILES[2]!,
        bolditalics: FONT_FILES[3]!
    }
})

// we never load images or files from the doc, only the fonts above
pdfmake.setUrlAccessPolicy(() => false)
pdfmake.setLocalAccessPolicy((path) => FONT_FILES.includes(path))

// What finalize has to load for each payslip — employee, active primary position + department, run
export const payslipPdfInclude = {
    payrollRun: true,
    employee: {
        include: {
            positions: {
                where: { endDate : null, assignmentType : "PRIMARY" },
                include: { position : { include : { department : true } } }
            }
        }
    }
} satisfies Prisma.PayslipInclude

export type PayslipWithEmployee = Prisma.PayslipGetPayload<{ include: typeof payslipPdfInclude }>

const FRENCH_MONTHS = ["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"]

// UTC getters — @db.Date comes back as UTC midnight, local time could slip it to the day before
const frenchMonth = (d: Date): string => `${FRENCH_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`

// DD/MM/YYYY
const formatDate = (d: Date): string => {
    const day = d.getUTCDate().toString().padStart(2, "0")
    const month = (d.getUTCMonth() + 1).toString().padStart(2, "0")
    return `${day}/${month}/${d.getUTCFullYear()}`
}

// "Jean Pierre Mbarga" — middle name only when there is one
const fullName = (employee: PayslipWithEmployee["employee"]): string => {
    if(employee.middleName) {
        return `${employee.firstName} ${employee.middleName} ${employee.lastName}`
    }
    return `${employee.firstName} ${employee.lastName}`
}

// one row of the GAINS / RETENUES tables: label, helper text, amount on the right
const moneyRow = (label: string, helper: string, amount: number, bold: boolean = false) => {
    return [
        { text: label, bold: bold },
        { text: helper, fontSize: 9 },
        { text: formatMoney(amount), alignment: "right" as const, bold: bold }
    ]
}

// Plain object, kept apart from the rendering so it can be tested without opening a PDF
// signedAt is the run's finalizedAt — it isn't saved on the run yet when the PDFs are built
export const buildPayslipDocDefinition = (payslip: PayslipWithEmployee, signedAt: Date): TDocumentDefinitions => {
    const employee = payslip.employee

    // TODO: pick the right one when someone holds two PRIMARY positions, takes the first for now
    const assignment = employee.positions[0]
    const positionTitle = assignment ? assignment.position.title : ""
    const departmentName = assignment ? assignment.position.department.name : ""

    const totalDeductions = computeTotalDeductions(payslip.daysMissedDeduction, payslip.pizzalandDebt, payslip.otherDeductions)

    return {
        pageSize: "A4",
        // left, top, right, bottom — top and bottom clear the letterhead, change once the developer measures the paper
        pageMargins: [40, 150, 40, 90],
        defaultStyle: { font: "Roboto", fontSize: 10, color: "black" },
        styles: {
            title: { fontSize: 18, bold: true, alignment: "center" },
            subtitle: { fontSize: 12, alignment: "center", margin: [0, 4, 0, 16] },
            sectionHeader: { bold: true }
        },
        content: [
            // Title
            { text: "BULLETIN DE PAIE", style: "title" },
            { text: `Période : ${frenchMonth(payslip.payrollRun.period)}`, style: "subtitle" },

            // Employee
            {
                layout: "noBorders",
                margin: [0, 0, 0, 14],
                table: {
                    widths: [110, "*"],
                    body: [
                        ["Nom complet :", fullName(employee)],
                        ["Matricule :", payslip.employeeMatricule],
                        ["Date d'embauche :", formatDate(employee.hireDate)],
                        ["Poste :", positionTitle],
                        ["Département :", departmentName]
                    ]
                }
            },

            // Gains
            {
                margin: [0, 0, 0, 12],
                table: {
                    headerRows: 1,
                    widths: ["*", "auto", 110],
                    body: [
                        [
                            { text: "GAINS", style: "sectionHeader" },
                            "",
                            { text: "Montant (FCFA)", style: "sectionHeader", alignment: "right" }
                        ],
                        moneyRow("Salaire de base", "", payslip.baseSalary),
                        moneyRow("Indemnité de transport", "", payslip.transportAllowance),
                        moneyRow("Indemnité de logement", "", payslip.housingAllowance),
                        moneyRow("Autres primes", "", payslip.otherAllowances),
                        moneyRow("SALAIRE BRUT", "", payslip.grossSalary, true)
                    ]
                }
            },

            // Retenues
            {
                margin: [0, 0, 0, 16],
                table: {
                    headerRows: 1,
                    widths: ["*", "auto", 110],
                    body: [
                        [
                            { text: "RETENUES", style: "sectionHeader" },
                            "",
                            { text: "Montant (FCFA)", style: "sectionHeader", alignment: "right" }
                        ],
                        moneyRow("Jours d'absence", `(${payslip.daysMissed} × ${formatMoney(payslip.dailyRate)})`, payslip.daysMissedDeduction),
                        moneyRow("Dette Pizzaland", "", payslip.pizzalandDebt),
                        moneyRow("Autres retenues", "", payslip.otherDeductions),
                        moneyRow("TOTAL RETENUES", "", totalDeductions, true)
                    ]
                }
            },

            // Net — the one line people actually read, single border around it
            {
                margin: [0, 0, 0, 24],
                table: {
                    widths: ["*"],
                    body: [[
                        { text: `NET À PAYER : ${formatMoney(payslip.netSalary)} FCFA`, fontSize: 14, bold: true, alignment: "center", margin: [0, 6, 0, 6] }
                    ]]
                }
            },

            // Footer — inside the content, the letterhead has its own page footer
            { text: `Fait à Douala, le ${formatDate(signedAt)}`, margin: [0, 0, 0, 0] },
            {
                // ~2 cm (57pt) of blank space above each line to sign on paper
                margin: [0, 57, 0, 0],
                columns: [
                    { text: "______________________\nSignature employeur", alignment: "center" },
                    { text: "______________________\nSignature employé", alignment: "center" }
                ]
            }
        ]
    }
}

export const buildPayslipPdf = async (payslip: PayslipWithEmployee, signedAt: Date): Promise<Buffer> => {
    const docDefinition = buildPayslipDocDefinition(payslip, signedAt)
    return await pdfmake.createPdf(docDefinition).getBuffer()
}
