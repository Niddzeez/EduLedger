import { createContext, useCallback, useContext, useRef, useState } from "react";
import { apiClient } from "../services/apiClient";
import type {
  AdjustmentType,
  ChargeCategory,
  FinancialAccountSnapshot,
  FinancialAccountSummary,
  FinancialPayment,
  PaymentMode,
} from "../types/Finance";

type FinanceContextValue = {
  loading: boolean;
  error: string | null;
  getAccountSnapshot: (studentId: string, academicSessionId?: string) => Promise<FinancialAccountSnapshot | null>;
  refreshAccountSnapshot: (studentId: string, academicSessionId?: string) => Promise<FinancialAccountSnapshot | null>;
  getAccountSummaries: (academicSessionId: string) => Promise<FinancialAccountSummary[]>;
  provisionAccount: (studentId: string) => Promise<void>;
  recordPayment: (input: {
    studentId: string;
    academicSessionId: string;
    amount: number;
    mode: PaymentMode;
    collectedBy: string;
    reference?: string;
    purpose?: ChargeCategory;
  }) => Promise<FinancialPayment>;
  addAdjustment: (input: {
    studentId: string;
    academicSessionId: string;
    category?: ChargeCategory;
    type: AdjustmentType;
    amount: number;
    reason: string;
    approvedBy: string;
  }) => Promise<void>;
};

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const cache = useRef(new Map<string, FinancialAccountSnapshot>());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keyFor = (studentId: string, sessionId?: string) => `${studentId}:${sessionId ?? "all"}`;

  const getAccountSnapshot = useCallback(async (studentId: string, academicSessionId?: string) => {
    const key = keyFor(studentId, academicSessionId);
    const cached = cache.current.get(key);
    if (cached) return cached;
    try {
      setLoading(true);
      setError(null);
      return await apiClient.get<FinancialAccountSnapshot>(
        `/api/financial-accounts/${studentId}${academicSessionId ? `?academicSessionId=${academicSessionId}` : ""}`
      ).then((snapshot) => {
        cache.current.set(key, snapshot);
        return snapshot;
      });
    } catch (err: any) {
      if (String(err?.message ?? "").toLowerCase().includes("not found")) return null;
      setError(err.message || "Failed to load financial account");
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAccountSnapshot = useCallback(async (studentId: string, academicSessionId?: string) => {
    cache.current.delete(keyFor(studentId, academicSessionId));
    return getAccountSnapshot(studentId, academicSessionId);
  }, [getAccountSnapshot]);

  const getAccountSummaries = useCallback(async (academicSessionId: string) => {
    return apiClient.get<FinancialAccountSummary[]>(
      `/api/financial-accounts?academicSessionId=${academicSessionId}`
    );
  }, []);

  const provisionAccount = useCallback(async (studentId: string) => {
    await apiClient.post(`/api/financial-accounts/${studentId}`);
    for (const key of cache.current.keys()) {
      if (key.startsWith(`${studentId}:`)) cache.current.delete(key);
    }
  }, []);

  const recordPayment = useCallback(async (input: {
    studentId: string;
    academicSessionId: string;
    amount: number;
    mode: PaymentMode;
    collectedBy: string;
    reference?: string;
    purpose?: ChargeCategory;
  }) => {
    try {
      setError(null);
      const payment = await apiClient.post<FinancialPayment>(
        `/api/financial-accounts/${input.studentId}/payments`,
        input
      );
      await refreshAccountSnapshot(input.studentId, input.academicSessionId);
      return payment;
    } catch (err: any) {
      setError(err.message || "Failed to record payment");
      throw err;
    }
  }, [refreshAccountSnapshot]);

  const addAdjustment = useCallback(async (input: {
    studentId: string;
    academicSessionId: string;
    category?: ChargeCategory;
    type: AdjustmentType;
    amount: number;
    reason: string;
    approvedBy: string;
  }) => {
    await apiClient.post(
      `/api/financial-accounts/${input.studentId}/adjustments`,
      {
        academicSessionId: input.academicSessionId,
        category: input.category,
        type: input.type,
        amount: input.amount,
        reason: input.reason,
        approvedBy: input.approvedBy,
      }
    );
    await refreshAccountSnapshot(input.studentId, input.academicSessionId);
  }, [refreshAccountSnapshot]);

  return (
    <FinanceContext.Provider value={{
      loading,
      error,
      getAccountSnapshot,
      refreshAccountSnapshot,
      getAccountSummaries,
      provisionAccount,
      recordPayment,
      addAdjustment,
    }}>
      {children}
    </FinanceContext.Provider>
  );
}

export function useFinance() {
  const context = useContext(FinanceContext);
  if (!context) throw new Error("useFinance must be used within FinanceProvider");
  return context;
}
