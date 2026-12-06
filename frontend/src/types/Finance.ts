export type ChargeCategory = "TUITION" | "STATIONERY" | "UNIFORM" | "TRIP" | "OTHER";
export type ChargeSourceType =
  | "FEE_STRUCTURE"
  | "MANUAL"
  | "SUPPLY_ORDER_ITEM"
  | "TRIP_REGISTRATION";

export type PaymentMode = "CASH" | "UPI" | "BANK" | "CARD" | "CHEQUE";
export type AdjustmentType = "DISCOUNT" | "CONCESSION" | "WAIVER" | "EXTRA" | "LATE_FEE";

export type FinancialCharge = {
  id: string;
  studentId: string;
  academicSessionId: string;
  academicSessionName: string;
  category: ChargeCategory;
  sourceType: ChargeSourceType;
  sourceEntityId: string | null;
  description: string;
  amount: number;
  adjustmentsTotal: number;
  allocatedTotal: number;
  outstandingAmount: number;
  priority: number;
  dueDate: string | null;
  voidedAt: string | null;
  createdAt: string;
};

export type FinancialPayment = {
  id: string;
  studentId: string;
  amount: number;
  mode: PaymentMode;
  reference: string | null;
  collectedBy: string;
  receivedAt: string;
  allocations: Array<{
    chargeId: string;
    amount: number;
    category: ChargeCategory;
    description: string;
  }>;
};

export type FinancialAdjustment = {
  id: string;
  chargeId: string;
  type: AdjustmentType;
  amount: number;
  reason: string;
  approvedBy: string;
  createdAt: string;
};

export type CarryForward = {
  id: string;
  sourceChargeId: string;
  fromAcademicSessionId: string;
  toAcademicSessionId: string;
  carriedAmount: number;
  createdAt: string;
};

export type FinancialAccountSnapshot = {
  account: {
    studentId: string;
    status: string;
    leftAt: string | null;
    resolvedAt: string | null;
  };
  charges: FinancialCharge[];
  carryForwards: CarryForward[];
  payments: FinancialPayment[];
  adjustments: FinancialAdjustment[];
  balance: number;
};

export type FinancialAccountSummary = {
  studentId: string;
  status: string;
  outstandingAmount: number;
  openChargeCount: number;
};

export type FinancialSummary = {
  totalCharges: number;
  adjustments: number;
  netCharges: number;
  paid: number;
  outstanding: number;
  status: "PAID" | "PARTIAL" | "PENDING";
};

export function summarizeAccount(snapshot: FinancialAccountSnapshot): FinancialSummary {
  const totalCharges = snapshot.charges.reduce((sum, charge) => sum + charge.amount, 0);
  const adjustments = snapshot.charges.reduce((sum, charge) => sum + charge.adjustmentsTotal, 0);
  const paid = snapshot.charges.reduce((sum, charge) => sum + charge.allocatedTotal, 0);
  const outstanding = Math.max(0, snapshot.balance);
  return {
    totalCharges,
    adjustments,
    netCharges: Math.max(0, totalCharges + adjustments),
    paid,
    outstanding,
    status: outstanding === 0 ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING",
  };
}
