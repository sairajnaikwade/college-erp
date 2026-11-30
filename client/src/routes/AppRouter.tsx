import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { useAuth } from '../hooks/useAuth';
import { useDemoMode } from '../hooks/useDemoMode';
import type { UserRole } from '../types';

const isDesignatedDemoStudentUser = (user: { role?: UserRole; email?: string; username?: string } | null): boolean => {
  if (!user || user.role !== 'STUDENT') return false;
  const email = user.email?.trim().toLowerCase();
  const username = user.username?.trim().toLowerCase();
  return (
    email === 'demo.student@college.edu' ||
    username === 'demo.student' ||
    email === 'student1@college.edu' ||
    username === 'student1'
  );
};

const isDesignatedDemoStaffUser = (user: { role?: UserRole; email?: string; username?: string } | null): boolean => {
  if (!user || user.role !== 'STAFF') return false;
  const email = user.email?.trim().toLowerCase();
  const username = user.username?.trim().toLowerCase();
  return (
    email === 'demo.staff@college.edu' ||
    username === 'demo.staff' ||
    email === 'staff1@college.edu' ||
    username === 'staff1'
  );
};

const AdminAttendanceRoute: React.FC = () => {
  const { user } = useAuth();
  const { isDemoMode } = useDemoMode();
  const isDemoStudent = isDemoMode && isDesignatedDemoStudentUser(user);

  return isDemoStudent ? <StaffAttendancePage /> : <AttendancePage />;
};
import {
  LoginPage,
  StudentDashboard,
  StaffDashboard,
  AdminDashboard,
  ProfilePage,
  AttendancePage,
  StaffAttendancePage,
  QuizzesPage,
  QuizAttemptPage,
  QuizAnalyticsPage,
  TimetablePage,
  AssignmentsPage,
  NotesPage,
  NoticesPage,
  NotFoundPage,
  DepartmentsPage,
  ClassesPage,
  SubjectsPage,
  StudentsPage,
  StaffPage,
  MarksPage,
  ResultsPage,
  ReportsPage,
} from '../pages';
import AdminFeesPage from '../pages/AdminFeesPage';
import StudentFeesPage from '../pages/StudentFeesPage';
import { DecoyPortalPage } from '../pages/DecoyPortalPage';

interface ProtectedRouteProps {
  allowedRole?: UserRole;
  allowDemoStudent?: boolean;
  allowDemoStaff?: boolean;
  isDecoyRoute?: boolean;
  children: React.ReactNode;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  allowedRole,
  allowDemoStudent = false,
  allowDemoStaff = false,
  isDecoyRoute = false,
  children,
}) => {
  const { isAuthenticated, user, isLoading } = useAuth();
  const { isDemoMode, isCheckingDemoMode } = useDemoMode();

  if (isLoading || ((allowDemoStudent || allowDemoStaff) && isCheckingDemoMode)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-50">
        <div className="w-8 h-8 border-4 border-primary-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  // Exact-Session Honeypot diversion: If session is flagged diverted, enforce decoy portal
  const isDiverted =
    typeof window !== 'undefined' &&
    sessionStorage.getItem('erp_session_diverted') === 'true';

  if (isDiverted && !isDecoyRoute) {
    return <Navigate to="/decoy/portal" replace />;
  }

  if (!isDiverted && isDecoyRoute) {
    return <Navigate to={`/${user.role.toLowerCase()}/dashboard`} replace />;
  }

  const isDesignatedDemoStudent =
    allowDemoStudent && isDemoMode && isDesignatedDemoStudentUser(user);
  const isDesignatedDemoStaff =
    allowDemoStaff && isDemoMode && isDesignatedDemoStaffUser(user);

  if (
    allowedRole &&
    user.role !== allowedRole &&
    !isDesignatedDemoStudent &&
    !isDesignatedDemoStaff
  ) {
    // Redirect to user's assigned portal
    return <Navigate to={`/${user.role.toLowerCase()}/dashboard`} replace />;
  }

  return <>{children}</>;
};

export const AppRouter: React.FC = () => {
  const { user } = useAuth();

  return (
    <Routes>
      {/* Root redirect */}
      <Route
        path="/"
        element={
          user ? (
            <Navigate to={`/${user.role.toLowerCase()}/dashboard`} replace />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />

      {/* Auth */}
      <Route path="/login" element={<LoginPage />} />

      {/* Student Routes */}
      <Route
        path="/student"
        element={
          <ProtectedRoute allowedRole="STUDENT">
            <DashboardLayout role="STUDENT" />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/student/dashboard" replace />} />
        <Route path="dashboard" element={<StudentDashboard />} />
        <Route path="attendance" element={<AttendancePage />} />
        <Route path="timetable" element={<TimetablePage />} />
        <Route path="assignments" element={<AssignmentsPage />} />
        <Route path="notes" element={<NotesPage />} />
        <Route path="notices" element={<NoticesPage />} />
        <Route path="quizzes" element={<QuizzesPage />} />
        <Route path="quizzes/:quizId/attempt/:attemptId" element={<QuizAttemptPage />} />
        <Route path="results" element={<ResultsPage />} />
        <Route path="results/:subjectId" element={<ResultsPage />} />
        <Route path="marks" element={<ResultsPage />} />
        <Route path="fees" element={<StudentFeesPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {/* Staff Routes */}
      <Route
        path="/staff"
        element={
          <ProtectedRoute allowedRole="STAFF" allowDemoStudent>
            <DashboardLayout role="STAFF" />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/staff/dashboard" replace />} />
        <Route path="dashboard" element={<StaffDashboard />} />
        <Route path="attendance" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><StaffAttendancePage /></ProtectedRoute>} />
        <Route path="timetable" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><TimetablePage /></ProtectedRoute>} />
        <Route path="assignments" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><AssignmentsPage /></ProtectedRoute>} />
        <Route path="notes" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><NotesPage /></ProtectedRoute>} />
        <Route path="notices" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><NoticesPage /></ProtectedRoute>} />
        <Route path="quizzes" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><QuizzesPage /></ProtectedRoute>} />
        <Route path="quizzes/:id/analytics" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><QuizAnalyticsPage /></ProtectedRoute>} />
        <Route path="marks" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><MarksPage /></ProtectedRoute>} />
        <Route path="marks/components" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><MarksPage /></ProtectedRoute>} />
        <Route path="results" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><ResultsPage /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><ReportsPage /></ProtectedRoute>} />
        <Route path="reports/attendance" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><ReportsPage /></ProtectedRoute>} />
        <Route path="reports/performance" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><ReportsPage /></ProtectedRoute>} />
        <Route path="profile" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><ProfilePage /></ProtectedRoute>} />
      </Route>

      {/* Admin Routes */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff>
            <DashboardLayout role="ADMIN" />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboard />} />
        <Route path="departments" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><DepartmentsPage /></ProtectedRoute>} />
        <Route path="classes" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><ClassesPage /></ProtectedRoute>} />
        <Route path="subjects" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><SubjectsPage /></ProtectedRoute>} />
        <Route path="students" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><StudentsPage /></ProtectedRoute>} />
        <Route path="staff" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><StaffPage /></ProtectedRoute>} />
        <Route path="attendance" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><AdminAttendanceRoute /></ProtectedRoute>} />
        <Route path="assignments" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><AssignmentsPage /></ProtectedRoute>} />
        <Route path="notes" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><NotesPage /></ProtectedRoute>} />
        <Route path="notices" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><NoticesPage /></ProtectedRoute>} />
        <Route path="timetable" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><TimetablePage /></ProtectedRoute>} />
        <Route path="quizzes" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><QuizzesPage /></ProtectedRoute>} />
        <Route path="quizzes/:id/analytics" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><QuizAnalyticsPage /></ProtectedRoute>} />
        <Route path="marks" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><MarksPage /></ProtectedRoute>} />
        <Route path="results" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><ResultsPage /></ProtectedRoute>} />
        <Route path="fees" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><AdminFeesPage /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><ReportsPage /></ProtectedRoute>} />
        <Route path="reports/department" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><ReportsPage /></ProtectedRoute>} />
        <Route path="profile" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff><ProfilePage /></ProtectedRoute>} />
      </Route>

      {/* Dedicated Demo Role-Switch Dashboard Routes */}
      <Route
        path="/student1/dashboard"
        element={
          <ProtectedRoute allowedRole="STUDENT">
            <DashboardLayout role="STUDENT">
              <StudentDashboard />
            </DashboardLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/staff1/dashboard"
        element={
          <ProtectedRoute allowedRole="STAFF" allowDemoStudent>
            <DashboardLayout role="STAFF">
              <StaffDashboard />
            </DashboardLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin1/dashboard"
        element={
          <ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff>
            <DashboardLayout role="ADMIN">
              <AdminDashboard />
            </DashboardLayout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/student1"
        element={
          <ProtectedRoute allowedRole="STUDENT">
            <DashboardLayout role="STUDENT" />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/student1/dashboard" replace />} />
        <Route path="dashboard" element={<StudentDashboard />} />
      </Route>

      <Route
        path="/staff1"
        element={
          <ProtectedRoute allowedRole="STAFF" allowDemoStudent>
            <DashboardLayout role="STAFF" />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/staff1/dashboard" replace />} />
        <Route path="dashboard" element={<StaffDashboard />} />
        <Route path="attendance" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><StaffAttendancePage /></ProtectedRoute>} />
        <Route path="marks" element={<ProtectedRoute allowedRole="STAFF" allowDemoStudent><MarksPage /></ProtectedRoute>} />
      </Route>

      <Route
        path="/admin1"
        element={
          <ProtectedRoute allowedRole="ADMIN" allowDemoStudent allowDemoStaff>
            <DashboardLayout role="ADMIN" />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/admin1/dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboard />} />
        <Route path="attendance" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent><AdminAttendanceRoute /></ProtectedRoute>} />
        <Route path="marks" element={<ProtectedRoute allowedRole="ADMIN" allowDemoStudent><MarksPage /></ProtectedRoute>} />
      </Route>

      {/* Direct profile fallback */}
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <Navigate
              to={user ? `/${user.role.toLowerCase()}/profile` : '/login'}
              replace
            />
          </ProtectedRoute>
        }
      />

      {/* Institutional Honeypot Decoy Portal */}
      <Route
        path="/decoy/portal"
        element={
          <ProtectedRoute isDecoyRoute>
            <DecoyPortalPage />
          </ProtectedRoute>
        }
      />
      <Route path="/decoy" element={<Navigate to="/decoy/portal" replace />} />

      {/* 404 Catch-All */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
};
