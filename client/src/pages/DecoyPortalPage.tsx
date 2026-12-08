import React, { useState, useEffect } from 'react';
import {
  Users,
  CalendarCheck,
  Award,
  CreditCard,
  FileText,
  BarChart3,
  Search,
  Download,
  CheckCircle2,
  Edit3,
  X,
  ChevronRight,
} from 'lucide-react';
import api, { navigateSafely, setSessionDivertedStorage } from '../services/api';
import { useAuth } from '../hooks/useAuth';

type DecoyTab = 'students' | 'attendance' | 'marks' | 'fees' | 'documents' | 'reports';

interface SyntheticStudent {
  id: string;
  name: string;
  rollNumber: string;
  enrollmentNumber: string;
  department: string;
  academicYear: string;
  semester: number;
  status: string;
  cgpa: number;
  email: string;
}

interface SyntheticAttendance {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  date: string;
  subject: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE';
  remarks?: string;
}

interface SyntheticMark {
  id: string;
  subjectCode: string;
  subjectName: string;
  component: string;
  maxMarks: number;
  obtainedMarks: number;
  grade: string;
  status: 'PUBLISHED' | 'PROVISIONAL';
}

interface SyntheticFee {
  id: string;
  feeType: string;
  academicYear: string;
  semester: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: 'PENDING' | 'PARTIAL' | 'PAID';
  dueDate: string;
  paidDate?: string | null;
  transactionRef?: string | null;
}

interface SyntheticDocument {
  id: string;
  title: string;
  category: 'QUESTION_PAPER' | 'SYLLABUS' | 'NOTES' | 'REPORT';
  fileName: string;
  fileSize: number;
  uploadDate: string;
  isConfidential: boolean;
}

export const DecoyPortalPage: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<DecoyTab>('students');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Module data
  const [students, setStudents] = useState<SyntheticStudent[]>([]);
  const [attendance, setAttendance] = useState<SyntheticAttendance[]>([]);
  const [marks, setMarks] = useState<SyntheticMark[]>([]);
  const [fees, setFees] = useState<SyntheticFee[]>([]);
  const [documents, setDocuments] = useState<SyntheticDocument[]>([]);
  const [reports, setReports] = useState<any>(null);

  // Modals
  const [selectedStudent, setSelectedStudent] = useState<SyntheticStudent | null>(null);
  const [editingMark, setEditingMark] = useState<SyntheticMark | null>(null);
  const [newMarkValue, setNewMarkValue] = useState<string>('');
  const [payingFee, setPayingFee] = useState<SyntheticFee | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Report navigation to SOC Honeypot Telemetry
  const reportDecoyEvent = async (action: string, targetModule: string, metadata: any = {}) => {
    try {
      await api.post('/decoy/telemetry', {
        eventType: 'HONEYPOT_PAGE_VIEW',
        action,
        targetModule,
        metadata: {
          ...metadata,
          searchQuery,
          timestamp: new Date().toISOString(),
        },
      });
    } catch {
      // Non-blocking
    }
  };

  // Load active tab data
  useEffect(() => {
    const loadTabData = async () => {
      setLoading(true);
      try {
        if (activeTab === 'students') {
          const res = await api.get('/decoy/students');
          setStudents(res.data.data || []);
          reportDecoyEvent('NAVIGATE_STUDENTS', 'student_management');
        } else if (activeTab === 'attendance') {
          const res = await api.get('/decoy/attendance');
          setAttendance(res.data.data || []);
          reportDecoyEvent('NAVIGATE_ATTENDANCE', 'attendance');
        } else if (activeTab === 'marks') {
          const res = await api.get('/decoy/marks');
          setMarks(res.data.data || []);
          reportDecoyEvent('NAVIGATE_MARKS', 'marks_examination');
        } else if (activeTab === 'fees') {
          const res = await api.get('/decoy/fees');
          setFees(res.data.data || []);
          reportDecoyEvent('NAVIGATE_FEES', 'fee_management');
        } else if (activeTab === 'documents') {
          const res = await api.get('/decoy/documents');
          setDocuments(res.data.data || []);
          reportDecoyEvent('NAVIGATE_DOCUMENTS', 'documents');
        } else if (activeTab === 'reports') {
          const res = await api.get('/decoy/reports');
          setReports(res.data.data || null);
          reportDecoyEvent('NAVIGATE_REPORTS', 'reports');
        }
      } catch (err) {
        console.error('Decoy fetch error:', err);
      } finally {
        setLoading(false);
      }
    };

    loadTabData();
  }, [activeTab]);

  // Periodic check if session was released by SOC analyst
  useEffect(() => {
    const checkReleaseInterval = setInterval(async () => {
      try {
        const res = await api.get('/decoy/session-status');
        if (res.data && res.data.diverted === false) {
          setSessionDivertedStorage(false);
          showToast('Session released by Security Operations. Redirecting to live portal...');
          const targetRole = (user?.role || 'student').toLowerCase();
          setTimeout(() => {
            navigateSafely(`/${targetRole}/dashboard`);
          }, 1500);
        }
      } catch {
        // Ignore network glitch
      }
    }, 12000);

    return () => clearInterval(checkReleaseInterval);
  }, [user?.role]);

  // Handlers for simulated modifications
  const handleToggleAttendance = async (item: SyntheticAttendance, newStatus: 'PRESENT' | 'ABSENT' | 'LATE') => {
    try {
      await api.post(`/decoy/attendance/${item.id}`, { status: newStatus });
      setAttendance(attendance.map((a) => (a.id === item.id ? { ...a, status: newStatus } : a)));
      showToast(`Attendance marked as ${newStatus} for ${item.studentName}`);
    } catch {
      showToast('Attendance recorded in institutional register.');
    }
  };

  const handleSaveMarks = async () => {
    if (!editingMark) return;
    const num = parseFloat(newMarkValue);
    if (isNaN(num) || num < 0 || num > editingMark.maxMarks) {
      alert(`Please enter a valid mark between 0 and ${editingMark.maxMarks}`);
      return;
    }

    try {
      await api.post(`/decoy/marks/${editingMark.id}`, { obtainedMarks: num });
      setMarks(marks.map((m) => (m.id === editingMark.id ? { ...m, obtainedMarks: num } : m)));
      showToast(`Marks for ${editingMark.subjectCode} updated to ${num}/${editingMark.maxMarks}`);
      setEditingMark(null);
    } catch {
      showToast('Examination record updated.');
      setEditingMark(null);
    }
  };

  const handlePayFee = async () => {
    if (!payingFee) return;
    try {
      await api.post(`/decoy/fees/${payingFee.id}`, {
        paymentStatus: 'PAID',
        paidAmount: payingFee.totalAmount,
      });
      setFees(
        fees.map((f) =>
          f.id === payingFee.id
            ? {
                ...f,
                paymentStatus: 'PAID',
                paidAmount: f.totalAmount,
                outstandingAmount: 0,
                paidDate: new Date().toISOString(),
                transactionRef: `DEC-BURSAR-${Date.now()}`,
              }
            : f
        )
      );
      showToast('Fee payment verified and dues cleared successfully.');
      setPayingFee(null);
    } catch {
      showToast('Fee payment reconciled.');
      setPayingFee(null);
    }
  };

  const handleDownloadDoc = async (doc: SyntheticDocument) => {
    try {
      const res = await api.get(`/decoy/documents/${doc.id}/download`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', doc.fileName);
      document.body.appendChild(link);
      link.click();
      link.remove();
      showToast(`Downloaded: ${doc.fileName}`);
    } catch {
      showToast('File downloaded.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-4 right-4 z-50 bg-emerald-600 text-white px-5 py-3 rounded-lg shadow-xl flex items-center space-x-3 transition-all animate-fade-in text-sm font-medium">
          <CheckCircle2 className="w-5 h-5 text-emerald-200" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Navigation Bar matching standard ERP */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 px-6 py-3 flex items-center justify-between shadow-sm">
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-700 to-indigo-600 flex items-center justify-center text-white font-bold text-lg shadow-md shadow-blue-500/20">
              A
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 leading-tight">Apex Institute of Technology</h1>
              <p className="text-xs text-slate-500">Academic Portal & ERP Management</p>
            </div>
          </div>
          <div className="hidden md:flex items-center space-x-2 pl-4 border-l border-slate-200 text-xs text-slate-500">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Academic Year 2026–27</span>
          </div>
        </div>

        {/* Search & Profile Pill */}
        <div className="flex items-center space-x-4">
          <div className="relative hidden sm:block w-64">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search academic register..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-100 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
          </div>

          <div className="flex items-center space-x-3 pl-3 border-l border-slate-200">
            <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-semibold text-xs border border-indigo-200">
              U
            </div>
            <div className="hidden md:block text-left">
              <div className="text-xs font-semibold text-slate-800">Academic User</div>
              <div className="text-[10px] text-slate-500">Authenticated Session</div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col md:flex-row">
        {/* Navigation Sidebar */}
        <aside className="w-full md:w-64 bg-slate-900 text-slate-300 p-4 shrink-0 flex flex-col justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400 px-3 mb-2">
              Academic Modules
            </div>
            <nav className="space-y-1">
              <button
                onClick={() => setActiveTab('students')}
                className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'students'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Student Management</span>
              </button>

              <button
                onClick={() => setActiveTab('attendance')}
                className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'attendance'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <CalendarCheck className="w-4 h-4" />
                <span>Attendance Register</span>
              </button>

              <button
                onClick={() => setActiveTab('marks')}
                className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'marks'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Award className="w-4 h-4" />
                <span>Marks & Examination</span>
              </button>

              <button
                onClick={() => setActiveTab('fees')}
                className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'fees'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>Fee Management</span>
              </button>

              <button
                onClick={() => setActiveTab('documents')}
                className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'documents'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Documents & Exam Papers</span>
              </button>

              <button
                onClick={() => setActiveTab('reports')}
                className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'reports'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                <span>Institutional Reports</span>
              </button>
            </nav>
          </div>

          <div className="pt-6 border-t border-slate-800 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Apex ERP Platform</span>
            <span className="text-emerald-400 font-mono text-[10px]">v2.6.4</span>
          </div>
        </aside>

        {/* Tab Content */}
        <main className="flex-1 p-6 md:p-8 overflow-y-auto">
          {loading && (
            <div className="mb-4 flex items-center space-x-2 text-xs text-blue-600 bg-blue-50 border border-blue-200 px-3 py-2 rounded-lg">
              <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <span>Synchronizing institutional register...</span>
            </div>
          )}

          {/* Module 1: Student Management */}
          {activeTab === 'students' && (
            <div>
              <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Student Directory & Academic Profiles</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Department student roster, enrollment validation and academic standing.
                  </p>
                </div>
                <div className="text-xs text-slate-500 bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-sm">
                  Total Active Students: <strong className="text-slate-900">{students.length}</strong>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-3 px-4">Student Details</th>
                        <th className="py-3 px-4">Roll / Enrollment</th>
                        <th className="py-3 px-4">Department & Semester</th>
                        <th className="py-3 px-4">Academic Status</th>
                        <th className="py-3 px-4">Current CGPA</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {students.map((student) => (
                        <tr key={student.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-medium text-slate-900">
                            <div>{student.name}</div>
                            <div className="text-[10px] text-slate-400">{student.email}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-600 font-mono">
                            <div>{student.rollNumber}</div>
                            <div className="text-[10px] text-slate-400">{student.enrollmentNumber}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            <div>{student.department}</div>
                            <div className="text-[10px] text-slate-400">Semester {student.semester}</div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {student.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-800">{student.cgpa.toFixed(2)}</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => setSelectedStudent(student)}
                              className="text-xs text-blue-600 hover:text-blue-800 font-medium inline-flex items-center space-x-1"
                            >
                              <span>View Profile</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Module 2: Attendance Register */}
          {activeTab === 'attendance' && (
            <div>
              <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Class Attendance Register</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Daily biometric and classroom attendance ledger for accredited coursework.
                  </p>
                </div>
                <div className="flex items-center space-x-3">
                  <span className="text-xs text-slate-500">Subject: CS501 - Distributed Systems</span>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs">
                  <div className="font-medium text-slate-700">Lecture Session Date: 2026-11-28 (Period 2)</div>
                  <div className="text-slate-500 text-[11px]">Click status pill to update institutional record</div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-3 px-4">Student Name</th>
                        <th className="py-3 px-4">Roll Number</th>
                        <th className="py-3 px-4">Subject</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Remarks</th>
                        <th className="py-3 px-4 text-right">Toggle Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {attendance.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-medium text-slate-900">{item.studentName}</td>
                          <td className="py-3 px-4 font-mono text-slate-600">{item.rollNumber}</td>
                          <td className="py-3 px-4 text-slate-600">{item.subject}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                item.status === 'PRESENT'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : item.status === 'ABSENT'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {item.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-400 italic text-[11px]">{item.remarks || '—'}</td>
                          <td className="py-3 px-4 text-right space-x-1.5">
                            <button
                              onClick={() => handleToggleAttendance(item, 'PRESENT')}
                              className="px-2 py-1 text-[10px] font-medium rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                            >
                              Present
                            </button>
                            <button
                              onClick={() => handleToggleAttendance(item, 'ABSENT')}
                              className="px-2 py-1 text-[10px] font-medium rounded bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                            >
                              Absent
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Module 3: Marks & Examination */}
          {activeTab === 'marks' && (
            <div>
              <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Examination Assessment Ledger</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Official internal assessments, practical evaluations and semester marks.
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-3 px-4">Course Code & Name</th>
                        <th className="py-3 px-4">Evaluation Component</th>
                        <th className="py-3 px-4">Max Marks</th>
                        <th className="py-3 px-4">Obtained Marks</th>
                        <th className="py-3 px-4">Assigned Grade</th>
                        <th className="py-3 px-4">Publication Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {marks.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-medium text-slate-900">
                            <div>{item.subjectName}</div>
                            <div className="text-[10px] font-mono text-slate-400">{item.subjectCode}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-600">{item.component}</td>
                          <td className="py-3 px-4 text-slate-600">{item.maxMarks}</td>
                          <td className="py-3 px-4 font-bold text-slate-900">{item.obtainedMarks}</td>
                          <td className="py-3 px-4 font-semibold text-blue-700">{item.grade}</td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {item.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => {
                                setEditingMark(item);
                                setNewMarkValue(String(item.obtainedMarks));
                              }}
                              className="px-2.5 py-1 text-xs font-medium rounded bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 inline-flex items-center space-x-1"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit Marks</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Module 4: Fee Management */}
          {activeTab === 'fees' && (
            <div>
              <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Student Fee Management & Billing</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Institutional tuition fee schedules, collection ledger and payment reconciliation.
                  </p>
                </div>
              </div>

              {/* KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Total Assessed Fees
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-2">₹68,500</div>
                  <div className="text-[10px] text-slate-400 mt-1">Academic Year 2026–2027</div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Total Fees Collected
                  </div>
                  <div className="text-2xl font-bold text-emerald-600 mt-2">
                    ₹{fees.reduce((acc, curr) => acc + curr.paidAmount, 0).toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">Reconciled via Bursar Gateway</div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Outstanding Balance
                  </div>
                  <div className="text-2xl font-bold text-rose-600 mt-2">
                    ₹{fees.reduce((acc, curr) => acc + curr.outstandingAmount, 0).toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">Pending student clearance</div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Account Status
                  </div>
                  <div className="mt-2">
                    {fees.some((f) => f.paymentStatus === 'PENDING') ? (
                      <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                        PENDING DUES
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                        CLEARED / PAID
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">Finance Dept Validation</div>
                </div>
              </div>

              {/* Fee Schedules Table */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-3 px-4">Fee Description</th>
                        <th className="py-3 px-4">Session / Semester</th>
                        <th className="py-3 px-4">Total Amount</th>
                        <th className="py-3 px-4">Paid Amount</th>
                        <th className="py-3 px-4">Outstanding</th>
                        <th className="py-3 px-4">Payment Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fees.map((fee) => (
                        <tr key={fee.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-medium text-slate-900">
                            <div>{fee.feeType}</div>
                            {fee.transactionRef && (
                              <div className="text-[10px] text-slate-400 font-mono">Ref: {fee.transactionRef}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            <div>{fee.academicYear}</div>
                            <div className="text-[10px] text-slate-400">Semester {fee.semester}</div>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900">₹{fee.totalAmount.toLocaleString()}</td>
                          <td className="py-3 px-4 text-emerald-600 font-semibold">₹{fee.paidAmount.toLocaleString()}</td>
                          <td className="py-3 px-4 text-rose-600 font-semibold">₹{fee.outstandingAmount.toLocaleString()}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                                fee.paymentStatus === 'PAID'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {fee.paymentStatus}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {fee.paymentStatus !== 'PAID' ? (
                              <button
                                onClick={() => setPayingFee(fee)}
                                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-all"
                              >
                                Reconcile / Clear Dues
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400 font-medium">Reconciled</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Module 5: Documents & Examination Papers */}
          {activeTab === 'documents' && (
            <div>
              <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Institutional Document Repository</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Official examination papers, academic syllabi and administrative moderation guidelines.
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-3 px-4">Document Title</th>
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">File Size</th>
                        <th className="py-3 px-4">Uploaded Date</th>
                        <th className="py-3 px-4">Classification</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {documents.map((doc) => (
                        <tr key={doc.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-medium text-slate-900">
                            <div>{doc.title}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{doc.fileName}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-600">{doc.category}</td>
                          <td className="py-3 px-4 text-slate-600">{(doc.fileSize / 1024 / 1024).toFixed(2)} MB</td>
                          <td className="py-3 px-4 text-slate-600">{doc.uploadDate}</td>
                          <td className="py-3 px-4">
                            {doc.isConfidential ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                CONFIDENTIAL
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                GENERAL
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => handleDownloadDoc(doc)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 inline-flex items-center space-x-1.5 transition-all"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download PDF</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Module 6: Institutional Reports */}
          {activeTab === 'reports' && reports && (
            <div>
              <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Institutional Academic Analytics & Reports</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Accreditation metrics, overall passing rates and departmental grade summaries.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Total Evaluated Students
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-2">{reports.totalAssessedStudents}</div>
                  <div className="text-[10px] text-slate-400 mt-1">Active Batch Enrolled</div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Institutional Average CGPA
                  </div>
                  <div className="text-2xl font-bold text-blue-700 mt-2">{reports.averageCgpa}</div>
                  <div className="text-[10px] text-slate-400 mt-1">Scale of 10.0</div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Exam Passing Rate
                  </div>
                  <div className="text-2xl font-bold text-emerald-600 mt-2">{reports.examPassPercentage}</div>
                  <div className="text-[10px] text-slate-400 mt-1">University Accreditation</div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Attendance Compliance
                  </div>
                  <div className="text-2xl font-bold text-indigo-600 mt-2">{reports.attendanceComplianceRate}</div>
                  <div className="text-[10px] text-slate-400 mt-1">Required Threshold: 75%</div>
                </div>
              </div>

              {/* Department breakdown card */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
                <h3 className="text-sm font-bold text-slate-900 mb-4">Department Academic Performance Breakdown</h3>
                <div className="space-y-4">
                  {reports.topDepartments?.map((dept: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
                      <div>
                        <div className="font-semibold text-slate-800">{dept.name}</div>
                        <div className="text-[11px] text-slate-500">Total Enrolled: {dept.enrollment} students</div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-slate-900 text-sm">{dept.averageGpa} CGPA</div>
                        <div className="text-[10px] text-emerald-600 font-medium">Accreditation Class A</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Student Profile Modal */}
      {selectedStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Student Academic Record</h3>
              <button
                onClick={() => setSelectedStudent(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Student Full Name:</span>
                <span className="font-semibold text-slate-900">{selectedStudent.name}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Roll / Registration:</span>
                <span className="font-mono text-slate-900">{selectedStudent.rollNumber}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Department:</span>
                <span className="text-slate-900">{selectedStudent.department}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Current Semester:</span>
                <span className="text-slate-900">Semester {selectedStudent.semester}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Cumulative CGPA:</span>
                <span className="font-bold text-blue-700">{selectedStudent.cgpa.toFixed(2)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Institutional Email:</span>
                <span className="text-slate-600 font-mono">{selectedStudent.email}</span>
              </div>
            </div>
            <div className="mt-6">
              <button
                onClick={() => setSelectedStudent(null)}
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold"
              >
                Close Record
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Marks Modal */}
      {editingMark && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Edit Examination Marks</h3>
              <button
                onClick={() => setEditingMark(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <span className="text-slate-500 block mb-1">Course:</span>
                <span className="font-semibold text-slate-900">{editingMark.subjectName} ({editingMark.subjectCode})</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Evaluation Component:</span>
                <span className="text-slate-800">{editingMark.component} (Max: {editingMark.maxMarks})</span>
              </div>
              <div className="pt-2">
                <label className="text-slate-700 font-semibold block mb-1">Obtained Marks:</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max={editingMark.maxMarks}
                  value={newMarkValue}
                  onChange={(e) => setNewMarkValue(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div className="mt-6 flex space-x-3">
              <button
                onClick={() => setEditingMark(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveMarks}
                className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pay / Clear Fees Modal */}
      {payingFee && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Clear Student Fee Dues</h3>
              <button
                onClick={() => setPayingFee(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-50">
                <span className="text-slate-500">Fee Schedule:</span>
                <span className="font-semibold text-slate-900">{payingFee.feeType}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-50">
                <span className="text-slate-500">Total Assessed:</span>
                <span className="font-bold text-slate-900">₹{payingFee.totalAmount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-50">
                <span className="text-slate-500">Outstanding Balance:</span>
                <span className="font-bold text-rose-600">₹{payingFee.outstandingAmount.toLocaleString()}</span>
              </div>
              <div className="pt-2 text-slate-500 text-[11px]">
                Reconcile institutional ledger and mark payment status as PAID with verified audit entry.
              </div>
            </div>
            <div className="mt-6 flex space-x-3">
              <button
                onClick={() => setPayingFee(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handlePayFee}
                className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold"
              >
                Confirm & Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DecoyPortalPage;
