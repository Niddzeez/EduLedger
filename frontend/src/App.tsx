import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

/* Providers */
import { AuthProvider } from "./context/AuthContext";
import { StudentProvider } from "./context/StudentContext";
import { TeacherProvider } from "./context/TeacherContext";
import { SectionProvider } from "./context/SectionContext";
import { ClassProvider } from "./context/ClassContext";
import { FeeStructureProvider } from "./context/FeeStructureContext";
import { FeeLedgerProvider } from "./context/FeeLedgerContext";
import { FinanceProvider } from "./context/FinanceContext";
import { SystemLogProvider } from "./context/SystemLogContext";
import { AcademicYearProvider } from "./context/AcademicYearContext";

/* Auth */
import RequireAuth from "./auth/RequireAuth";

/* Layouts */
import AdminLayout from "./components/LayoutShell/Layout";
import TeacherLayout from "./components/LayoutShell/TeacherLayout";

/* Dashboards */
import DashboardRouter from "./pages/Dashboard/DashboardRouter";
import AdminDashboard from "./pages/Dashboard/AdminDashboard";
import TeacherDashboard from "./pages/Dashboard/TeacherDashboard";

/* Auth Pages */
import Login from "./pages/Auth/Login";

/* Pages */
import Students from "./pages/Students/Students";
import StudentDetails from "./pages/Students/StudentDetails";
import Teachers from "./pages/Teachers/Teachers";
import TeacherDetails from "./pages/Teachers/TeacherDetails";
import AdmissionForm from "./pages/Students/AdmissionForm";
import AdmissionPrint from "./pages/Students/AdmissionPrint";

import Classes from "./pages/Class/Classes";
import FeeStructures from "./pages/Fees/FeeStructure";
import Expenses from "./pages/Expenses/Expenses";
import ReportsPage from "./pages/Reports/ReportsPage";
import AcademicYearAdmin from "./pages/Admin/AcademicYear";
import FeeStatement from "./pages/Fees/FeeStatement";
import PaymentReceipt from "./pages/Fees/PaymentReceipt";
import PendingFees from "./pages/Fees/PendingFees";
import ClassFeeSummary from "./pages/Fees/ClassFeeSummary";
import TeachersForm from "./pages/Teachers/TeacherForm";
import RoleLayout from "./components/LayoutShell/RoleLayout";
import SettingsPage from "./pages/Admin/Settings";
import SystemOperations from "./pages/Admin/SystemOperations";
import CollectionDesk from "./pages/Fees/CollectionDesk";
import ReceiptHistory from "./pages/Fees/ReceiptHistory";
import SupplyManager from "./pages/Fees/SupplyManager";
import TripManager from "./pages/Fees/TripManager";

function App() {
  return (
    <SystemLogProvider>
      <AuthProvider>
        <AcademicYearProvider>
          <FeeLedgerProvider>
            <FinanceProvider>
              <FeeStructureProvider>
              <ClassProvider>
                <SectionProvider>
                  <TeacherProvider>
                    <StudentProvider>
                      <BrowserRouter>
                        <Routes>

                          {/* ===== ROOT REDIRECT ===== */}
                          <Route path="/" element={<Navigate to="/login" replace />} />

                          {/* ===== PUBLIC ===== */}
                          <Route path="/login" element={<Login />} />

                          {/* ===== PROTECTED ===== */}
                          <Route
                            path="/*"
                            element={
                              <RequireAuth>
                                <Routes>

                                  {/* Shared */}

                                  <Route path="/dashboard" element={<DashboardRouter />} />

                                  <Route element={<RoleLayout />}>
                                    <Route path="/admission/print" element={<AdmissionPrint />} /><Route path="/students" element={<Students />} />
                                    <Route path="/students/:id" element={<StudentDetails />} />
                                    <Route path="/allclasses" element={<Classes />} />
                                    <Route path="/students/:id/statement" element={<FeeStatement />} />
                                    <Route path="/students/:id/receipts" element={<ReceiptHistory />} />
                                    <Route path="/receipts/:paymentId" element={<PaymentReceipt />} />
                                    <Route path="/students/admission/print" element={<AdmissionPrint />} />
                                  </Route>

                                  {/* ===== ADMIN AREA ===== */}
                                  <Route element={<AdminLayout />}>
                                    <Route path="/dashboard/admin" element={<AdminDashboard />} />
                                    <Route path="/students" element={<Students />} />
                                    <Route path="/students/:id" element={<StudentDetails />} />
                                    <Route path="/teachers" element={<Teachers />} />
                                    <Route path="/teachers/:id" element={<TeacherDetails />} />
                                    <Route path="/admissionForm" element={<AdmissionForm />} />
                                    <Route path="/teachersForm" element={<TeachersForm />} />
                                    <Route path="/allclasses" element={<Classes />} />
                                    <Route path="/feestructure" element={<FeeStructures />} />
                                    <Route path="/expenses" element={<Expenses />} />
                                    <Route path="/reports/*" element={<ReportsPage />} />
                                    <Route path="/admin/academic-year" element={<AcademicYearAdmin />} />
                                    <Route path="/students/:id/statement" element={<FeeStatement />} />
                                    <Route path="/receipts/:paymentId" element={<PaymentReceipt />} />
                                    <Route path="/dashboard/admin/pending-fees" element={<PendingFees />} />
                                    <Route path="/dashboard/admin/class-fee-summary" element={<ClassFeeSummary />} />
                                    <Route path="/students/admission/print" element={<AdmissionPrint />} />
                                    <Route path="settings" element={<SettingsPage />} />
                                    <Route path="/admin/system-operations" element={<SystemOperations />} />
                                    <Route path="/collection-desk" element={<CollectionDesk />} />
                                    <Route path="/supplies" element={<SupplyManager />} />
                                    <Route path="/trips" element={<TripManager />} />
                                  </Route>

                                  {/* ===== TEACHER AREA ===== */}
                                  <Route element={<TeacherLayout />}>
                                    <Route path="/dashboard/teacher" element={<TeacherDashboard />} />
                                    <Route path="/students" element={<Students />} />
                                    <Route path="/students/:id" element={<StudentDetails />} />
                                    <Route path="/allclasses" element={<Classes />} />
                                    <Route path="/students/admission/print" element={<AdmissionPrint />} />
                                    <Route path="/students/:id/statement" element={<FeeStatement />} />
                                    <Route path="/receipts/:paymentId" element={<PaymentReceipt />} />
                                  </Route>

                                </Routes>
                              </RequireAuth>
                            }
                          />

                        </Routes>
                      </BrowserRouter>
                    </StudentProvider>
                  </TeacherProvider>
                </SectionProvider>
              </ClassProvider>
              </FeeStructureProvider>
            </FinanceProvider>
          </FeeLedgerProvider>
        </AcademicYearProvider>
      </AuthProvider>
    </SystemLogProvider>



  );
}

export default App;
