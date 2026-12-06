export type SupplyItemType = "STATIONERY" | "UNIFORM";

export type SupplyCatalogItem = {
  id: string;
  academicSessionId: string;
  classId: string;
  itemType: SupplyItemType;
  code: string;
  name: string;
  partName: string | null;
  size: string | null;
  unitPrice: number;
  openingQuantity: number;
  issuedQuantity: number;
  availableQuantity: number;
  isActive: boolean;
};

export type SupplyOrderItem = {
  id: string;
  catalogItemId: string;
  financialChargeId: string | null;
  itemType: SupplyItemType;
  itemName: string;
  partName: string | null;
  size: string | null;
  unitPrice: number;
  quantity: number;
};

export type SupplyOrder = {
  id: string;
  student_id: string;
  academic_session_id: string;
  status: string;
  created_at?: string;
  items: SupplyOrderItem[];
};

export type Trip = {
  id: string;
  academicSessionId: string;
  name: string;
  description: string | null;
  tripDate: string | null;
  fee: number;
  registrationDeadline: string | null;
  status: "DRAFT" | "OPEN" | "CLOSED" | "CANCELLED";
  registeredCount: number;
};
