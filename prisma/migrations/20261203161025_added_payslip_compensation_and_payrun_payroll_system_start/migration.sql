-- CreateEnum
CREATE TYPE "CompensationReason" AS ENUM ('HIRE', 'RAISE', 'PROMOTION', 'ADJUSTMENT', 'ALLOWANCE_CHANGE', 'CONTRACT_RENEWAL');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'FINALIZED');

-- CreateTable
CREATE TABLE "employee_compensations" (
    "id" TEXT NOT NULL,
    "employee_matricule" TEXT NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "base_salary" INTEGER NOT NULL,
    "transport_allowance" INTEGER NOT NULL DEFAULT 0,
    "housing_allowance" INTEGER NOT NULL DEFAULT 0,
    "other_allowances" INTEGER NOT NULL DEFAULT 0,
    "reason" "CompensationReason" NOT NULL,
    "contract_id" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_compensations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" TEXT NOT NULL,
    "period" DATE NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalized_at" TIMESTAMP(3),

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslips" (
    "id" TEXT NOT NULL,
    "payroll_run_id" TEXT NOT NULL,
    "employee_matricule" TEXT NOT NULL,
    "base_salary" INTEGER NOT NULL,
    "transport_allowance" INTEGER NOT NULL,
    "housing_allowance" INTEGER NOT NULL,
    "other_allowances" INTEGER NOT NULL,
    "gross_salary" INTEGER NOT NULL,
    "days_missed" INTEGER NOT NULL,
    "daily_rate" INTEGER NOT NULL,
    "days_missed_deduction" INTEGER NOT NULL,
    "pizzaland_debt" INTEGER NOT NULL DEFAULT 0,
    "other_deductions" INTEGER NOT NULL DEFAULT 0,
    "net_salary" INTEGER NOT NULL,
    "pdf_path" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_compensations_employee_matricule_effective_from_idx" ON "employee_compensations"("employee_matricule", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_period_key" ON "payroll_runs"("period");

-- CreateIndex
CREATE UNIQUE INDEX "payslips_payroll_run_id_employee_matricule_key" ON "payslips"("payroll_run_id", "employee_matricule");

-- AddForeignKey
ALTER TABLE "employee_compensations" ADD CONSTRAINT "employee_compensations_employee_matricule_fkey" FOREIGN KEY ("employee_matricule") REFERENCES "Employees"("employee_matricule") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_compensations" ADD CONSTRAINT "employee_compensations_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("contract_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employee_matricule_fkey" FOREIGN KEY ("employee_matricule") REFERENCES "Employees"("employee_matricule") ON DELETE RESTRICT ON UPDATE CASCADE;
