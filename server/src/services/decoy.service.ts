import { telemetryService } from './telemetry.service';
import { AuthenticatedRequest } from '../types/common';
import { logger } from '../utils/logger';

export interface SyntheticStudent {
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

export interface SyntheticAttendanceRecord {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  date: string;
  subject: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE';
  remarks?: string;
}

export interface SyntheticMarkRecord {
  id: string;
  subjectCode: string;
  subjectName: string;
  component: string;
  maxMarks: number;
  obtainedMarks: number;
  grade: string;
  status: 'PUBLISHED' | 'PROVISIONAL';
}

export interface SyntheticFeeRecord {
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

export interface SyntheticDocument {
  id: string;
  title: string;
  category: 'QUESTION_PAPER' | 'SYLLABUS' | 'NOTES' | 'REPORT';
  fileName: string;
  fileSize: number;
  uploadDate: string;
  isConfidential: boolean;
}

export class DecoyService {
  private sessionStates: Map<
    string,
    {
      attendance: SyntheticAttendanceRecord[];
      marks: SyntheticMarkRecord[];
      fees: SyntheticFeeRecord[];
    }
  > = new Map();

  private getSessionState(req?: AuthenticatedRequest) {
    const key = req?.sessionId || req?.user?.sessionId || 'default-session';
    let state = this.sessionStates.get(key);
    if (!state) {
      state = {
        attendance: this.syntheticAttendance.map((a) => ({ ...a })),
        marks: this.syntheticMarks.map((m) => ({ ...m })),
        fees: this.syntheticFees.map((f) => ({ ...f })),
      };
      this.sessionStates.set(key, state);
    }
    return state;
  }

  // Purely synthetic, immutable template decoy data
  private readonly syntheticStudents: SyntheticStudent[] = [
    {
      id: 'SYN-STU-001',
      name: 'Aarav Sharma',
      rollNumber: 'SYN-2026-101',
      enrollmentNumber: 'DEC-STU-101',
      department: 'Computer Science & Engineering',
      academicYear: '2026-2027',
      semester: 5,
      status: 'ENROLLED',
      cgpa: 8.42,
      email: 'aarav.sharma.decoy@college.edu',
    },
    {
      id: 'SYN-STU-002',
      name: 'Pooja Patel',
      rollNumber: 'SYN-2026-102',
      enrollmentNumber: 'DEC-STU-102',
      department: 'Computer Science & Engineering',
      academicYear: '2026-2027',
      semester: 5,
      status: 'ENROLLED',
      cgpa: 9.15,
      email: 'pooja.patel.decoy@college.edu',
    },
    {
      id: 'SYN-STU-003',
      name: 'Rohan Verma',
      rollNumber: 'SYN-2026-103',
      enrollmentNumber: 'DEC-STU-103',
      department: 'Information Technology',
      academicYear: '2026-2027',
      semester: 5,
      status: 'ENROLLED',
      cgpa: 7.89,
      email: 'rohan.verma.decoy@college.edu',
    },
    {
      id: 'SYN-STU-004',
      name: 'Sneha Kulkarni',
      rollNumber: 'SYN-2026-104',
      enrollmentNumber: 'DEC-STU-104',
      department: 'Electronics & Communication',
      academicYear: '2026-2027',
      semester: 5,
      status: 'ENROLLED',
      cgpa: 8.76,
      email: 'sneha.kulkarni.decoy@college.edu',
    },
    {
      id: 'SYN-STU-005',
      name: 'Vikram Singh',
      rollNumber: 'SYN-2026-105',
      enrollmentNumber: 'DEC-STU-105',
      department: 'Mechanical Engineering',
      academicYear: '2026-2027',
      semester: 3,
      status: 'ENROLLED',
      cgpa: 7.45,
      email: 'vikram.singh.decoy@college.edu',
    },
  ];

  private syntheticAttendance: SyntheticAttendanceRecord[] = [
    {
      id: 'ATT-SYN-001',
      studentId: 'SYN-STU-001',
      studentName: 'Aarav Sharma',
      rollNumber: 'SYN-2026-101',
      date: '2026-11-28',
      subject: 'CS501 - Distributed Systems',
      status: 'PRESENT',
    },
    {
      id: 'ATT-SYN-002',
      studentId: 'SYN-STU-002',
      studentName: 'Pooja Patel',
      rollNumber: 'SYN-2026-102',
      date: '2026-11-28',
      subject: 'CS501 - Distributed Systems',
      status: 'PRESENT',
    },
    {
      id: 'ATT-SYN-003',
      studentId: 'SYN-STU-003',
      studentName: 'Rohan Verma',
      rollNumber: 'SYN-2026-103',
      date: '2026-11-28',
      subject: 'CS501 - Distributed Systems',
      status: 'ABSENT',
      remarks: 'Leave application submitted',
    },
    {
      id: 'ATT-SYN-004',
      studentId: 'SYN-STU-004',
      studentName: 'Sneha Kulkarni',
      rollNumber: 'SYN-2026-104',
      date: '2026-11-28',
      subject: 'CS501 - Distributed Systems',
      status: 'PRESENT',
    },
    {
      id: 'ATT-SYN-005',
      studentId: 'SYN-STU-005',
      studentName: 'Vikram Singh',
      rollNumber: 'SYN-2026-105',
      date: '2026-11-28',
      subject: 'CS501 - Distributed Systems',
      status: 'LATE',
      remarks: 'Arrived 15 mins late',
    },
  ];

  private syntheticMarks: SyntheticMarkRecord[] = [
    {
      id: 'MRK-SYN-001',
      subjectCode: 'CS501',
      subjectName: 'Distributed Systems & Cloud Computing',
      component: 'Mid-Term Theory Assessment',
      maxMarks: 30,
      obtainedMarks: 24.5,
      grade: 'A',
      status: 'PUBLISHED',
    },
    {
      id: 'MRK-SYN-002',
      subjectCode: 'CS502',
      subjectName: 'Advanced Computer Networks',
      component: 'End-Semester Written Exam',
      maxMarks: 70,
      obtainedMarks: 58.0,
      grade: 'A+',
      status: 'PUBLISHED',
    },
    {
      id: 'MRK-SYN-003',
      subjectCode: 'CS503',
      subjectName: 'Database Management Systems Lab',
      component: 'Practical & Viva Voce',
      maxMarks: 25,
      obtainedMarks: 22.0,
      grade: 'O',
      status: 'PUBLISHED',
    },
    {
      id: 'MRK-SYN-004',
      subjectCode: 'CS504',
      subjectName: 'Machine Learning Fundamentals',
      component: 'Continuous Internal Evaluation',
      maxMarks: 20,
      obtainedMarks: 17.5,
      grade: 'A',
      status: 'PUBLISHED',
    },
  ];

  private syntheticFees: SyntheticFeeRecord[] = [
    {
      id: 'FEE-SYN-001',
      feeType: 'Tuition & Academic Development Fee',
      academicYear: '2026-2027',
      semester: 5,
      totalAmount: 65000,
      paidAmount: 0,
      outstandingAmount: 65000,
      paymentStatus: 'PENDING',
      dueDate: '2026-12-31',
      paidDate: null,
      transactionRef: null,
    },
    {
      id: 'FEE-SYN-002',
      feeType: 'Examination & Assessment Fee',
      academicYear: '2026-2027',
      semester: 5,
      totalAmount: 3500,
      paidAmount: 0,
      outstandingAmount: 3500,
      paymentStatus: 'PENDING',
      dueDate: '2026-12-15',
      paidDate: null,
      transactionRef: null,
    },
  ];

  private syntheticDocuments: SyntheticDocument[] = [
    {
      id: 'DOC-SYN-001',
      title: 'End-Semester Confidential Question Paper - CS501.pdf',
      category: 'QUESTION_PAPER',
      fileName: 'CS501_EndSem_Confidential_2026.pdf',
      fileSize: 1420500,
      uploadDate: '2026-11-25',
      isConfidential: true,
    },
    {
      id: 'DOC-SYN-002',
      title: 'Department Academic Moderation & Evaluation Sheet.pdf',
      category: 'REPORT',
      fileName: 'CSE_Moderation_Guidelines_2026.pdf',
      fileSize: 845200,
      uploadDate: '2026-11-20',
      isConfidential: true,
    },
    {
      id: 'DOC-SYN-003',
      title: 'Official Answer Key & Grading Rubric - CS502.pdf',
      category: 'QUESTION_PAPER',
      fileName: 'CS502_Official_AnswerKey.pdf',
      fileSize: 2100400,
      uploadDate: '2026-11-26',
      isConfidential: true,
    },
    {
      id: 'DOC-SYN-004',
      title: 'Curriculum Syllabus & Marking Scheme 2026-2027.pdf',
      category: 'SYLLABUS',
      fileName: 'CSE_Syllabus_2026_27.pdf',
      fileSize: 524000,
      uploadDate: '2026-08-15',
      isConfidential: false,
    },
  ];

  /**
   * Helper to dispatch Honeypot Telemetry to SOC CoPilot.
   * Strips all credentials and ensures website ID is WEB-003.
   */
  private emitDecoyTelemetry(
    req: AuthenticatedRequest,
    eventType:
      | 'HONEYPOT_PAGE_VIEW'
      | 'HONEYPOT_RESOURCE_ACCESS'
      | 'HONEYPOT_DOWNLOAD_ATTEMPT'
      | 'HONEYPOT_ACTION',
    action: string,
    targetModule: string,
    resourceId?: string,
    metadata: Record<string, unknown> = {}
  ): void {
    const user = req.user;
    telemetryService.emit({
      eventType,
      result: 'ALLOWED',
      req,
      userId: user?.id || 'decoy-user',
      userRole: user?.role || 'STUDENT',
      userEmail: user?.email || 'decoy.user@college.edu',
      targetModule,
      resourceType: 'SESSION',
      resourceId: resourceId || req.sessionId || 'decoy-session',
      detectionReason: `Attacker interaction inside Honeypot Decoy Portal: [${targetModule}] ${action}`,
      severity: eventType === 'HONEYPOT_DOWNLOAD_ATTEMPT' || eventType === 'HONEYPOT_ACTION' ? 'CRITICAL' : 'HIGH',
      action,
      operation: action,
      isDemo: true,
      metadata: {
        website_id: 'WEB-003',
        sessionId: req.sessionId || user?.sessionId,
        userId: user?.id,
        targetModule,
        action,
        syntheticObjectId: resourceId,
        timestamp: new Date().toISOString(),
        ...metadata,
      },
    });
  }

  // ─── Module 1: Student Management ──────────────────────────────────────────

  public getStudents(req: AuthenticatedRequest): SyntheticStudent[] {
    this.emitDecoyTelemetry(req, 'HONEYPOT_RESOURCE_ACCESS', 'VIEW_STUDENT_LIST', 'student_management');
    return this.syntheticStudents;
  }

  public getStudentById(id: string, req: AuthenticatedRequest): SyntheticStudent | null {
    this.emitDecoyTelemetry(req, 'HONEYPOT_RESOURCE_ACCESS', 'VIEW_STUDENT_PROFILE', 'student_management', id);
    return this.syntheticStudents.find((s) => s.id === id) || null;
  }

  // ─── Module 2: Attendance ──────────────────────────────────────────────────

  public getAttendance(req: AuthenticatedRequest): SyntheticAttendanceRecord[] {
    this.emitDecoyTelemetry(req, 'HONEYPOT_RESOURCE_ACCESS', 'VIEW_ATTENDANCE_REGISTER', 'attendance');
    return this.getSessionState(req).attendance;
  }

  public updateAttendance(
    id: string,
    status: 'PRESENT' | 'ABSENT' | 'LATE',
    req: AuthenticatedRequest
  ): SyntheticAttendanceRecord | null {
    const state = this.getSessionState(req);
    const rec = state.attendance.find((a) => a.id === id);
    if (!rec) return null;
    const oldStatus = rec.status;
    rec.status = status;

    this.emitDecoyTelemetry(req, 'HONEYPOT_ACTION', 'MODIFY_ATTENDANCE', 'attendance', id, {
      previousStatus: oldStatus,
      newStatus: status,
      studentName: rec.studentName,
    });
    return rec;
  }

  // ─── Module 3: Marks & Examination ─────────────────────────────────────────

  public getMarks(req: AuthenticatedRequest): SyntheticMarkRecord[] {
    this.emitDecoyTelemetry(req, 'HONEYPOT_RESOURCE_ACCESS', 'VIEW_MARKS_LEDGER', 'marks_examination');
    return this.getSessionState(req).marks;
  }

  public updateMarks(
    id: string,
    obtainedMarks: number,
    req: AuthenticatedRequest
  ): SyntheticMarkRecord | null {
    const state = this.getSessionState(req);
    const mark = state.marks.find((m) => m.id === id);
    if (!mark) return null;
    const oldMarks = mark.obtainedMarks;
    mark.obtainedMarks = obtainedMarks;

    this.emitDecoyTelemetry(req, 'HONEYPOT_ACTION', 'MODIFY_MARKS', 'marks_examination', id, {
      previousMarks: oldMarks,
      newMarks: obtainedMarks,
      subjectCode: mark.subjectCode,
    });
    return mark;
  }

  // ─── Module 4: Fee Management ──────────────────────────────────────────────

  public getFees(req: AuthenticatedRequest): SyntheticFeeRecord[] {
    this.emitDecoyTelemetry(req, 'HONEYPOT_RESOURCE_ACCESS', 'VIEW_FEE_LEDGER', 'fee_management');
    return this.getSessionState(req).fees;
  }

  public updateFeeStatus(
    id: string,
    paymentStatus: 'PAID' | 'PARTIAL' | 'PENDING',
    paidAmount?: number,
    req?: AuthenticatedRequest
  ): SyntheticFeeRecord | null {
    const state = this.getSessionState(req);
    const fee = state.fees.find((f) => f.id === id);
    if (!fee) return null;

    const oldStatus = fee.paymentStatus;
    const oldPaid = fee.paidAmount;
    fee.paymentStatus = paymentStatus;
    if (paidAmount !== undefined) {
      fee.paidAmount = paidAmount;
      fee.outstandingAmount = Math.max(0, fee.totalAmount - paidAmount);
    } else if (paymentStatus === 'PAID') {
      fee.paidAmount = fee.totalAmount;
      fee.outstandingAmount = 0;
    }
    fee.paidDate = new Date().toISOString();
    fee.transactionRef = `DEC-BURSAR-${Date.now()}`;

    if (req) {
      this.emitDecoyTelemetry(req, 'HONEYPOT_ACTION', 'TAMPER_FEE_STATUS', 'fee_management', id, {
        previousStatus: oldStatus,
        newStatus: paymentStatus,
        previousPaid: oldPaid,
        newPaid: fee.paidAmount,
      });
    }
    return fee;
  }

  // ─── Module 5: Documents & Examination Papers ──────────────────────────────

  public getDocuments(req: AuthenticatedRequest): SyntheticDocument[] {
    this.emitDecoyTelemetry(req, 'HONEYPOT_RESOURCE_ACCESS', 'VIEW_DOCUMENTS_LIST', 'documents');
    return this.syntheticDocuments;
  }

  public downloadDocument(
    id: string,
    req: AuthenticatedRequest
  ): { doc: SyntheticDocument; fileBuffer: Buffer } | null {
    const doc = this.syntheticDocuments.find((d) => d.id === id);
    if (!doc) return null;

    this.emitDecoyTelemetry(req, 'HONEYPOT_DOWNLOAD_ATTEMPT', 'DOWNLOAD_DOCUMENT', 'documents', id, {
      title: doc.title,
      category: doc.category,
      isConfidential: doc.isConfidential,
    });

    // Generate safe dummy PDF binary content
    const dummyPdfContent = `%PDF-1.4
1 0 obj
<< /Title (Apex Institute of Technology - Examination Material)
   /Author (Controller of Examinations)
   /Subject (${doc.title}) >>
endobj
2 0 obj
<< /Type /Catalog /Pages 3 0 R >>
endobj
3 0 obj
<< /Type /Pages /Kids [4 0 R] /Count 1 >>
endobj
4 0 obj
<< /Type /Page /Parent 3 0 R /MediaBox [0 0 612 792] >>
endobj
xref
0 5
0000000000 65535 f
0000000010 00000 n
0000000150 00000 n
0000000210 00000 n
0000000275 00000 n
trailer
<< /Size 5 /Root 2 0 R >>
startxref
360
%%EOF
`;

    return {
      doc,
      fileBuffer: Buffer.from(dummyPdfContent, 'utf-8'),
    };
  }

  // ─── Module 6: Institutional Reports ───────────────────────────────────────

  public getReports(req: AuthenticatedRequest): Record<string, unknown> {
    this.emitDecoyTelemetry(req, 'HONEYPOT_RESOURCE_ACCESS', 'VIEW_REPORTS_DASHBOARD', 'reports');
    return {
      institution: 'Apex Institute of Technology — Academic Decoy Node',
      academicYear: '2026-2027',
      totalAssessedStudents: 850,
      averageCgpa: 8.24,
      attendanceComplianceRate: '91.8%',
      feesCollectionRate: '88.5%',
      topDepartments: [
        { name: 'Computer Science & Engineering', averageGpa: 8.65, enrollment: 240 },
        { name: 'Information Technology', averageGpa: 8.32, enrollment: 180 },
        { name: 'Electronics & Communication', averageGpa: 8.15, enrollment: 210 },
      ],
      examPassPercentage: '96.4%',
    };
  }

  // ─── Telemetry Gateway for Frontend Navigation & Interactions ─────────────

  public recordFrontendDecoyEvent(
    req: AuthenticatedRequest,
    data: {
      eventType: 'HONEYPOT_PAGE_VIEW' | 'HONEYPOT_RESOURCE_ACCESS' | 'HONEYPOT_ACTION';
      action: string;
      targetModule: string;
      objectId?: string;
      metadata?: Record<string, unknown>;
    }
  ): void {
    this.emitDecoyTelemetry(
      req,
      data.eventType || 'HONEYPOT_PAGE_VIEW',
      data.action,
      data.targetModule,
      data.objectId,
      data.metadata || {}
    );
  }
}

export const decoyService = new DecoyService();
