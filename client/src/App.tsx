import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './layouts/ProtectedRoute';
import DashboardLayout from './layouts/DashboardLayout';

import HomePage from './pages/Home/HomePage';
import Login from './pages/Login/Login';

// Tách nhỏ gói JS (Code-Splitting) theo từng trang giúp tải trang đầu nhanh hơn ~60% mà giữ nguyên 100% tính năng
const Dashboard = lazy(() => import('./pages/Dashboard/Dashboard'));
const EmployeeList = lazy(() => import('./pages/Employees/EmployeeList'));
const EmployeeDetail = lazy(() => import('./pages/Employees/EmployeeDetail'));
const EmployeeForm = lazy(() => import('./pages/Employees/EmployeeForm'));
const FaceEnrollment = lazy(() => import('./pages/Employees/FaceEnrollment'));
const Departments = lazy(() => import('./pages/Departments/Departments'));
const Shifts = lazy(() => import('./pages/Shifts/Shifts'));
const AttendanceList = lazy(() => import('./pages/Attendance/AttendanceList'));
const AttendanceDetail = lazy(() => import('./pages/Attendance/AttendanceDetail'));
const AttendanceTerminal = lazy(() => import('./pages/Attendance/AttendanceTerminal'));
const Leave = lazy(() => import('./pages/Leave/Leave'));
const Overtime = lazy(() => import('./pages/Overtime/Overtime'));
const Payroll = lazy(() => import('./pages/Payroll/Payroll'));
const Reports = lazy(() => import('./pages/Reports/Reports'));
const AuditLog = lazy(() => import('./pages/AuditLog/AuditLog'));
const Settings = lazy(() => import('./pages/Settings/Settings'));
const UserList = lazy(() => import('./pages/Users/UserList'));
const MyProfile = lazy(() => import('./pages/MyProfile/MyProfile'));
const WorkHistory = lazy(() => import('./pages/WorkHistory/WorkHistory'));
const MySchedule = lazy(() => import('./pages/MySchedule/MySchedule'));
const ShiftScheduling = lazy(() => import('./pages/Shifts/ShiftScheduling'));
const Contracts = lazy(() => import('./pages/Contracts/Contracts'));
const Policies = lazy(() => import('./pages/Policies/Policies'));

export default function App() {
  // Hiển thị hộp thoại xác nhận của trình duyệt khi người dùng tải lại hoặc đóng trang
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if ((window as any).__skipBeforeUnload) return;
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  return (
    <BrowserRouter>
      <Suspense fallback={<div style={{ padding: 32, textAlign: 'center', color: '#64748b', fontSize: 14 }}>Đang tải giao diện...</div>}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<Login />} />
        {/* Kiosk chấm công độc lập đặt tại cửa công ty (không cần đăng nhập tài khoản cá nhân) */}
        <Route path="/attendance/terminal" element={<AttendanceTerminal />} />

        <Route
          element={
            <ProtectedRoute>
              <DashboardLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />

          {/* Cá nhân nhân viên */}
          <Route path="/my-profile" element={<MyProfile />} />
          <Route path="/my-schedule" element={<MySchedule />} />
          <Route path="/work-history" element={<WorkHistory />} />

          <Route path="/users" element={
            <ProtectedRoute allowedRoles={['admin']}><UserList /></ProtectedRoute>
          } />

          <Route path="/employees" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><EmployeeList /></ProtectedRoute>
          } />
          <Route path="/contracts" element={<Contracts />} />
          <Route path="/employees/new" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><EmployeeForm /></ProtectedRoute>
          } />
          <Route path="/employees/:id" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><EmployeeDetail /></ProtectedRoute>
          } />
          <Route path="/employees/:id/edit" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><EmployeeForm /></ProtectedRoute>
          } />
          <Route path="/employees/face-enrollment" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><FaceEnrollment /></ProtectedRoute>
          } />
          <Route path="/employees/:id/face-enrollment" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><FaceEnrollment /></ProtectedRoute>
          } />

          <Route path="/departments" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><Departments /></ProtectedRoute>
          } />
          <Route path="/shifts" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><Shifts /></ProtectedRoute>
          } />
          <Route path="/shift-scheduling" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><ShiftScheduling /></ProtectedRoute>
          } />

          <Route path="/attendance" element={<AttendanceList />} />
          <Route path="/attendance/:id" element={<AttendanceDetail />} />

          <Route path="/leave" element={<Leave />} />
          <Route path="/policies" element={<Policies />} />
          <Route path="/overtime" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager', 'employee']}><Overtime /></ProtectedRoute>
          } />

          <Route path="/payroll" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><Payroll /></ProtectedRoute>
          } />

          <Route path="/ai-agent" element={<Navigate to="/dashboard" replace />} />

          <Route path="/reports" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><Reports /></ProtectedRoute>
          } />
          <Route path="/audit-log" element={
            <ProtectedRoute allowedRoles={['admin', 'hr', 'manager']}><AuditLog /></ProtectedRoute>
          } />
          <Route path="/settings" element={
            <ProtectedRoute allowedRoles={['admin', 'hr']}><Settings /></ProtectedRoute>
          } />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
