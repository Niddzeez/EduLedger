export type Expense = {
  id: string;
  academicSessionId: string | null;

  category: "SALARY" | "UTILITY" | "MAINTENANCE" | "PURCHASE" | "OTHER";
  description: string;

  amount: number;
  expenseDate: string;

  paidTo: string;
  mode: "CASH" | "BANK" | "UPI";

  recordedBy: string;
  reference?: string; 
  recordedAt: string;  
};
