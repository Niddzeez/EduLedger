import { createContext, useCallback, useContext, useRef, useState } from "react";
import { apiClient } from "../services/apiClient";

import type { StudentFeeLedger } from "../types/StudentFeeLedger";
import type { LedgerAdjustment, LedgerAdjustmentType } from "../types/LedgerAdjustments";
import type { Payment, PaymentMode } from "../types/Payments";
import type { Expense } from "../types/Expenses";

type ChargeCategory = "TUITION" | "STATIONERY" | "UNIFORM" | "TRIP" | "OTHER";
type ChargeSourceType =
  | "FEE_STRUCTURE"
  | "MANUAL"
  | "SUPPLY_ORDER_ITEM"
  | "TRIP_REGISTRATION";

type NormalizedCharge = {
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

type NormalizedPayment = {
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
  }>;
};

type NormalizedAdjustment = {
  id: string;
  chargeId: string;
  type: LedgerAdjustmentType;
  amount: number;
  reason: string;
  approvedBy: string;
  createdAt: string;
};

type AccountSnapshot = {
  account: {
    studentId: string;
    status: string;
    leftAt: string | null;
    resolvedAt: string | null;
  };
  charges: NormalizedCharge[];
  carryForwards: Array<{
    id: string;
    sourceChargeId: string;
    fromAcademicSessionId: string;
    toAcademicSessionId: string;
    carriedAmount: number;
    createdAt: string;
  }>;
  payments: NormalizedPayment[];
  adjustments: NormalizedAdjustment[];
  balance: number;
};

type AccountSummary = {
  studentId: string;
  status: string;
  outstandingAmount: number;
  openChargeCount: number;
};

export type LedgerSummary = {
  baseTotal: number;
  adjustmentsTotal: number;
  finalFee: number;
  paid: number;
  paidTotal: number;
  pending: number;
  status: "PAID" | "PARTIAL" | "PENDING";
};

type FeeLedgerContextType = {
  ledgers: StudentFeeLedger[];
  adjustments: LedgerAdjustment[];
  payments: Payment[];
  expenses: Expense[];
  loading: boolean;
  error: string | null;
  createLedger: (
    studentId: string,
    classId: string,
    academicSessionId: string,
    baseComponents: { name: string; amount: number }[]
  ) => Promise<void>;
  upsertLedgerFromFeeStructure: (
    studentId: string,
    classId: string,
    academicSessionId: string,
    baseComponents: { name: string; amount: number }[]
  ) => Promise<void>;
  addAdjustment: (
    adjustment: Omit<LedgerAdjustment, "id" | "createdAt"> & {
      type: LedgerAdjustmentType;
      approvedBy: string;
    }
  ) => Promise<void>;
  addPayment: (
    payment: Omit<Payment, "id" | "createdAt"> & {
      mode: PaymentMode;
      collectedBy: string;
      reference?: string;
    }
  ) => Promise<void>;
  addExpense: (expense: Omit<Expense, "id" | "recordedAt">) => Promise<void>;
  getLedgerSummary: (ledgerId: string) => Promise<LedgerSummary>;
  getLedgerByStudentYear: (
    studentId: string,
    academicSessionId: string
  ) => Promise<StudentFeeLedger | undefined>;
  getReceiptNumber: (paymentId: string) => string;
  getLedgerSummariesByYear: (yearId: string) => Promise<StudentFeeLedger[]>;
};

const FeeLedgerContext = createContext<FeeLedgerContextType | null>(null);

const ledgerKey = (studentId: string, academicSessionId: string) =>
  `normalized:${studentId}:${academicSessionId}`;

function parseLedgerKey(id: string): { studentId: string; academicSessionId: string } {
  const parts = id.split(":");
  if (parts.length !== 3 || parts[0] !== "normalized") {
    throw new Error("This screen contains a legacy ledger reference. Reload the page.");
  }
  return { studentId: parts[1], academicSessionId: parts[2] };
}

function toCompatibilityLedger(
  snapshot: AccountSnapshot,
  academicSessionId: string,
  classId = ""
): StudentFeeLedger {
  return {
    id: ledgerKey(snapshot.account.studentId, academicSessionId),
    studentId: snapshot.account.studentId,
    classId,
    academicSessionId,
    baseComponents: snapshot.charges.map((charge) => ({
      name: charge.description,
      amount: charge.amount,
    })),
    createdAt: snapshot.charges[0]?.createdAt ?? new Date().toISOString(),
  };
}

function toSummary(snapshot: AccountSnapshot): LedgerSummary {
  const baseTotal = snapshot.charges.reduce((sum, charge) => sum + charge.amount, 0);
  const adjustmentsTotal = snapshot.charges.reduce(
    (sum, charge) => sum + charge.adjustmentsTotal,
    0
  );
  const paidTotal = snapshot.charges.reduce(
    (sum, charge) => sum + charge.allocatedTotal,
    0
  );
  const pending = Math.max(0, snapshot.balance);
  return {
    baseTotal,
    adjustmentsTotal,
    finalFee: Math.max(0, baseTotal + adjustmentsTotal),
    paid: paidTotal,
    paidTotal,
    pending,
    status: pending === 0 ? "PAID" : paidTotal > 0 ? "PARTIAL" : "PENDING",
  };
}

export function FeeLedgerProvider({ children }: { children: React.ReactNode }) {
  const snapshotCache = useRef(new Map<string, AccountSnapshot>());
  const [ledgers, setLedgers] = useState<StudentFeeLedger[]>([]);
  const [adjustments, setAdjustments] = useState<LedgerAdjustment[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const loading = false;
  const [error, setError] = useState<string | null>(null);

  const mapPayments = useCallback((snapshot: AccountSnapshot, sessionId: string): Payment[] => {
    const id = ledgerKey(snapshot.account.studentId, sessionId);
    return snapshot.payments.map((payment) => ({
      id: payment.id,
      ledgerId: id,
      studentId: payment.studentId,
      amount: payment.amount,
      mode: payment.mode,
      reference: payment.reference ?? undefined,
      collectedBy: payment.collectedBy,
      createdAt: payment.receivedAt,
    }));
  }, []);

  const mapAdjustments = useCallback((snapshot: AccountSnapshot, sessionId: string): LedgerAdjustment[] => {
    const chargeIds = new Set(snapshot.charges.map((charge) => charge.id));
    const id = ledgerKey(snapshot.account.studentId, sessionId);
    return snapshot.adjustments
      .filter((adjustment) => chargeIds.has(adjustment.chargeId))
      .map((adjustment) => ({
        id: adjustment.id,
        ledgerId: id,
        type: adjustment.type,
        amount: adjustment.amount,
        reason: adjustment.reason,
        approvedBy: adjustment.approvedBy,
        createdAt: adjustment.createdAt,
      }));
  }, []);

  const cacheSnapshot = useCallback((snapshot: AccountSnapshot, sessionId: string) => {
    snapshotCache.current.set(ledgerKey(snapshot.account.studentId, sessionId), snapshot);
    setPayments(mapPayments(snapshot, sessionId));
    setAdjustments(mapAdjustments(snapshot, sessionId));
  }, [mapAdjustments, mapPayments]);

  const fetchSnapshot = useCallback(async (
    studentId: string,
    academicSessionId: string
  ): Promise<AccountSnapshot | null> => {
    const key = ledgerKey(studentId, academicSessionId);
    const cached = snapshotCache.current.get(key);
    if (cached) return cached;
    try {
      const snapshot = await apiClient.get<AccountSnapshot>(
        `/api/financial-accounts/${studentId}?academicSessionId=${academicSessionId}`
      );
      snapshotCache.current.set(key, snapshot);
      return snapshot;
    } catch (err: any) {
      if (String(err?.message ?? "").toLowerCase().includes("not found")) return null;
      throw err;
    }
  }, []);

  const refreshSnapshot = useCallback(async (studentId: string, academicSessionId: string) => {
    snapshotCache.current.delete(ledgerKey(studentId, academicSessionId));
    const snapshot = await fetchSnapshot(studentId, academicSessionId);
    if (snapshot) cacheSnapshot(snapshot, academicSessionId);
    return snapshot;
  }, [cacheSnapshot, fetchSnapshot]);

  const getLedgerSummariesByYear = useCallback(async (yearId: string) => {
    const data = await apiClient.get<AccountSummary[]>(
      `/api/financial-accounts?academicSessionId=${yearId}`
    );
    const result = data.map((summary) => ({
      id: ledgerKey(summary.studentId, yearId),
      studentId: summary.studentId,
      classId: "",
      academicSessionId: yearId,
      baseComponents: [],
      createdAt: new Date().toISOString(),
      pending: summary.outstandingAmount,
    }));
    setLedgers(result);
    return result;
  }, []);

  // Legacy compatibility only. Active pages load normalized finance data on demand;
  // fetching every account and every expense at application startup made the
  // dashboard wait on an unnecessary full-school finance query.

  const provision = useCallback(async (studentId: string) => {
    await apiClient.post(`/api/financial-accounts/${studentId}`);
  }, []);

  const createLedger = useCallback(async (
    studentId: string,
    _classId: string,
    academicSessionId: string,
    baseComponents: { name: string; amount: number }[]
  ) => {
    try {
      setError(null);
      await provision(studentId);
      for (const component of baseComponents) {
        await apiClient.post(`/api/financial-accounts/${studentId}/charges`, {
          academicSessionId,
          category: "TUITION" as ChargeCategory,
          sourceType: "FEE_STRUCTURE" as ChargeSourceType,
          description: component.name,
          amount: component.amount,
        });
      }
      await refreshSnapshot(studentId, academicSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to create financial charges");
      throw err;
    }
  }, [provision, refreshSnapshot]);

  const upsertLedgerFromFeeStructure = useCallback(async (
    studentId: string,
    classId: string,
    academicSessionId: string,
    baseComponents: { name: string; amount: number }[]
  ) => {
    try {
      setError(null);
      await provision(studentId);
      const current = await refreshSnapshot(studentId, academicSessionId);
      const existingStructureCharges = current?.charges.filter(
        (charge) => charge.academicSessionId === academicSessionId &&
          charge.sourceType === "FEE_STRUCTURE"
      ) ?? [];
      if (existingStructureCharges.length === 0) {
        await createLedger(studentId, classId, academicSessionId, baseComponents);
      } else if (current) {
        const ledger = toCompatibilityLedger(current, academicSessionId, classId);
        setLedgers((previous) => [
          ...previous.filter((item) => item.id !== ledger.id),
          ledger,
        ]);
      }
    } catch (err: any) {
      setError(err.message || "Failed to set up financial charges");
      throw err;
    }
  }, [createLedger, provision, refreshSnapshot]);

  const getLedgerByStudentYear = useCallback(async (
    studentId: string,
    academicSessionId: string
  ): Promise<StudentFeeLedger | undefined> => {
    try {
      setError(null);
      const snapshot = await fetchSnapshot(studentId, academicSessionId);
      if (!snapshot) return undefined;
      cacheSnapshot(snapshot, academicSessionId);
      const ledger = toCompatibilityLedger(snapshot, academicSessionId);
      setLedgers((previous) => [
        ...previous.filter((item) => item.id !== ledger.id),
        ledger,
      ]);
      return ledger;
    } catch (err: any) {
      setError(err.message || "Failed to retrieve financial account");
      throw err;
    }
  }, [cacheSnapshot, fetchSnapshot]);

  const getLedgerSummary = useCallback(async (id: string): Promise<LedgerSummary> => {
    const { studentId, academicSessionId } = parseLedgerKey(id);
    const snapshot = await fetchSnapshot(studentId, academicSessionId);
    if (!snapshot) throw new Error("Student financial account not found");
    cacheSnapshot(snapshot, academicSessionId);
    return toSummary(snapshot);
  }, [cacheSnapshot, fetchSnapshot]);

  const addPayment = useCallback(async (
    payment: Omit<Payment, "id" | "createdAt"> & {
      mode: PaymentMode;
      collectedBy: string;
      reference?: string;
    }
  ) => {
    try {
      setError(null);
      const { studentId, academicSessionId } = parseLedgerKey(payment.ledgerId);
      const created = await apiClient.post<NormalizedPayment>(
        `/api/financial-accounts/${studentId}/payments`,
        {
          academicSessionId,
          amount: payment.amount,
          mode: payment.mode,
          collectedBy: payment.collectedBy,
          reference: payment.reference,
        }
      );
      const snapshot = await refreshSnapshot(studentId, academicSessionId);
      if (snapshot) {
        setPayments(mapPayments(snapshot, academicSessionId));
        setAdjustments(mapAdjustments(snapshot, academicSessionId));
      } else {
        setPayments((previous) => [
          ...previous,
          {
            id: created.id,
            ledgerId: payment.ledgerId,
            studentId,
            amount: created.amount,
            mode: created.mode,
            reference: created.reference ?? undefined,
            collectedBy: created.collectedBy,
            createdAt: created.receivedAt,
          },
        ]);
      }
    } catch (err: any) {
      setError(err.message || "Failed to record payment");
      throw err;
    }
  }, [mapAdjustments, mapPayments, refreshSnapshot]);

  const addAdjustment = useCallback(async (
    adjustment: Omit<LedgerAdjustment, "id" | "createdAt"> & {
      type: LedgerAdjustmentType;
      approvedBy: string;
    }
  ) => {
    try {
      setError(null);
      const { studentId, academicSessionId } = parseLedgerKey(adjustment.ledgerId);
      const snapshot = await fetchSnapshot(studentId, academicSessionId);
      if (!snapshot) throw new Error("Student financial account not found");
      const eligibleCharges = snapshot.charges.filter((charge) =>
        charge.academicSessionId === academicSessionId && !charge.voidedAt
      );
      const charge = eligibleCharges.find((item) => item.category === "TUITION") ?? eligibleCharges[0];
      if (!charge) throw new Error("No charge is available for this adjustment");

      await apiClient.post(
        `/api/financial-accounts/${studentId}/charges/${charge.id}/adjustments`,
        {
          type: adjustment.type,
          amount: adjustment.amount,
          reason: adjustment.reason,
          approvedBy: adjustment.approvedBy,
        }
      );
      await refreshSnapshot(studentId, academicSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to add adjustment");
      throw err;
    }
  }, [fetchSnapshot, refreshSnapshot]);

  const addExpense = useCallback(async (expense: Omit<Expense, "id" | "recordedAt">) => {
    try {
      setError(null);
      const created = await apiClient.post<Expense>("/api/expenses", expense);
      setExpenses((previous) => [...previous, created]);
    } catch (err: any) {
      setError(err.message || "Failed to add expense");
      throw err;
    }
  }, []);

  const getReceiptNumber = useCallback((paymentId: string) =>
    `REC-${paymentId.slice(0, 8).toUpperCase()}`,
  []);

  return (
    <FeeLedgerContext.Provider
      value={{
        ledgers,
        adjustments,
        payments,
        expenses,
        loading,
        error,
        createLedger,
        upsertLedgerFromFeeStructure,
        addAdjustment,
        addPayment,
        addExpense,
        getLedgerSummary,
        getLedgerByStudentYear,
        getReceiptNumber,
        getLedgerSummariesByYear,
      }}
    >
      {children}
    </FeeLedgerContext.Provider>
  );
}

export function useFeeLedger() {
  const ctx = useContext(FeeLedgerContext);
  if (!ctx) throw new Error("useFeeLedger must be used within FeeLedgerProvider");
  return ctx;
}
