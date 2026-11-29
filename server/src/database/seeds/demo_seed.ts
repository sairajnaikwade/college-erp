import { getPool, closePool } from '../../config/database';
import { env } from '../../config/environment';
import { hashPassword } from '../../utils/password';
import { logger } from '../../utils/logger';

/**
 * Isolated Demo Seed Script for SOC CoPilot Security Testing.
 * Strictly refuses to run outside development mode.
 * Seeds dedicated dummy accounts and dummy academic records only.
 */
export async function seedDemoData(): Promise<void> {
  const isAllowedLocal = env.isDevelopment && env.appEnv === 'development';
  const isAllowedStaging = env.isStaging && env.isStagingDatabase;

  // Strict production safeguard
  if (env.appEnv === 'production') {
    throw new Error(
      'CRITICAL SECURITY SAFEGUARD: Refusing to seed demo data in PRODUCTION environment.'
    );
  }

  if (!isAllowedLocal && !isAllowedStaging) {
    throw new Error(
      'Refusing to seed demo data: must be local development or dedicated staging database with APP_ENV=staging and IS_STAGING_DATABASE=true.'
    );
  }

  const pool = getPool();
  const client = await pool.connect();

  try {
    logger.info('Starting isolated vulnerable-demo database seeding...');
    await client.query('BEGIN');

    // Ensure student_fees table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS student_fees (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        fee_type VARCHAR(50) NOT NULL DEFAULT 'TUITION',
        academic_year VARCHAR(20) NOT NULL,
        semester INT NOT NULL CHECK (semester >= 1 AND semester <= 12),
        total_amount NUMERIC(12, 2) NOT NULL,
        paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN ('PENDING', 'PARTIAL', 'PAID', 'OVERDUE')),
        due_date DATE NULL,
        paid_date TIMESTAMPTZ NULL,
        transaction_ref VARCHAR(100) NULL,
        tampered BOOLEAN NOT NULL DEFAULT FALSE,
        notes TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_student_fees_student_id ON student_fees(student_id);
      CREATE INDEX IF NOT EXISTS idx_student_fees_payment_status ON student_fees(payment_status);
    `);

    // 1. Dummy Department
    const deptRes = await client.query(
      `
      INSERT INTO departments (name, code, description)
      VALUES ('Security Testing Sandbox', 'DEMO', 'Isolated dummy department for SOC CoPilot security testing')
      ON CONFLICT (code) DO UPDATE
        SET name = EXCLUDED.name, description = EXCLUDED.description
      RETURNING id;
      `
    );
    const demoDeptId = deptRes.rows[0].id as string;

    // 2. Dummy Class
    const classRes = await client.query(
      `
      INSERT INTO classes (department_id, name, year, semester, division, academic_year)
      VALUES ($1, 'DEMO - Year 1 Sem 1 Div D', 1, 1, 'D', '2026-2027')
      ON CONFLICT ON CONSTRAINT uq_class_dept_batch DO UPDATE
        SET name = EXCLUDED.name
      RETURNING id;
      `,
      [demoDeptId]
    );
    const demoClassId = classRes.rows[0].id as string;

    // 3. Dummy Subject
    const subjectRes = await client.query(
      `
      INSERT INTO subjects (department_id, code, name, description, semester, credits)
      VALUES ($1, 'DEMO101', 'Security Testing Sandbox', 'Dummy subject for SOC CoPilot vulnerability demonstrations', 1, 3)
      ON CONFLICT (code) DO UPDATE
        SET name = EXCLUDED.name, description = EXCLUDED.description
      RETURNING id;
      `,
      [demoDeptId]
    );
    const demoSubjectId = subjectRes.rows[0].id as string;

    // 4. Hash demo password using standard bcryptjs helper (never plaintext)
    const demoPasswordHash = await hashPassword('DemoUser@123');

    // 5. Dummy Admin
    await client.query(
      `
      INSERT INTO users (username, email, password_hash, role, account_status, first_name, last_name, department_id)
      VALUES ('demo.admin', 'demo.admin@college.edu', $1, 'ADMIN', 'ACTIVE', 'Demo', 'Admin', $2)
      ON CONFLICT (email) DO UPDATE
        SET password_hash = EXCLUDED.password_hash, role = 'ADMIN', account_status = 'ACTIVE', department_id = EXCLUDED.department_id;
      `,
      [demoPasswordHash, demoDeptId]
    );

    // 6. Dummy Staff
    const staffUserRes = await client.query(
      `
      INSERT INTO users (username, email, password_hash, role, account_status, first_name, last_name, department_id)
      VALUES ('demo.staff', 'demo.staff@college.edu', $1, 'STAFF', 'ACTIVE', 'Demo', 'Faculty', $2)
      ON CONFLICT (email) DO UPDATE
        SET password_hash = EXCLUDED.password_hash, role = 'STAFF', account_status = 'ACTIVE', department_id = EXCLUDED.department_id
      RETURNING id;
      `,
      [demoPasswordHash, demoDeptId]
    );
    const demoStaffUserId = staffUserRes.rows[0].id as string;

    const staffRowRes = await client.query(
      `
      INSERT INTO staff (user_id, employee_id, designation)
      VALUES ($1, 'DEMO-EMP-001', 'Demo Security Instructor')
      ON CONFLICT (user_id) DO UPDATE
        SET designation = EXCLUDED.designation
      RETURNING id;
      `,
      [demoStaffUserId]
    );
    const demoStaffId = staffRowRes.rows[0].id as string;

    await client.query(
      `
      INSERT INTO staff_subjects (staff_id, subject_id)
      VALUES ($1, $2)
      ON CONFLICT (staff_id, subject_id) DO NOTHING;
      `,
      [demoStaffId, demoSubjectId]
    );

    // 7. Dummy Students (Student 1 = attacker/tester, Student 2 = IDOR/manipulation target)
    const demoStudents = [
      {
        username: 'demo.student',
        email: 'demo.student@college.edu',
        firstName: 'Demo',
        lastName: 'StudentOne',
        roll: 'DEMO-2026-001',
        enrollment: 'DEMO-STU-001',
      },
      {
        username: 'demo.student2',
        email: 'demo.student2@college.edu',
        firstName: 'Demo',
        lastName: 'StudentTwo',
        roll: 'DEMO-2026-002',
        enrollment: 'DEMO-STU-002',
      },
    ];

    const studentIds: string[] = [];
    for (const s of demoStudents) {
      const userRes = await client.query(
        `
        INSERT INTO users (username, email, password_hash, role, account_status, first_name, last_name, department_id)
        VALUES ($1, $2, $3, 'STUDENT', 'ACTIVE', $4, $5, $6)
        ON CONFLICT (email) DO UPDATE
          SET password_hash = EXCLUDED.password_hash, role = 'STUDENT', account_status = 'ACTIVE', department_id = EXCLUDED.department_id
        RETURNING id;
        `,
        [s.username, s.email, demoPasswordHash, s.firstName, s.lastName, demoDeptId]
      );
      const userId = userRes.rows[0].id as string;

      const stuRes = await client.query(
        `
        INSERT INTO students (user_id, student_roll_number, enrollment_number, year, semester, division)
        VALUES ($1, $2, $3, 1, 1, 'D')
        ON CONFLICT (user_id) DO UPDATE
          SET student_roll_number = EXCLUDED.student_roll_number, enrollment_number = EXCLUDED.enrollment_number
        RETURNING id;
        `,
        [userId, s.roll, s.enrollment]
      );
      const studentId = stuRes.rows[0].id as string;
      studentIds.push(studentId);

      await client.query(
        `
        INSERT INTO student_classes (student_id, class_id, academic_year)
        VALUES ($1, $2, '2026-2027')
        ON CONFLICT (student_id, class_id, academic_year) DO NOTHING;
        `,
        [studentId, demoClassId]
      );
    }

    const targetStudentId = studentIds[1]; // demo.student2

    // 8. Dummy Attendance Record for demo.student2
    await client.query(
      `
      INSERT INTO attendance (student_id, class_id, subject_id, marked_by, attendance_date, status, remarks)
      VALUES ($1, $2, $3, $4, CURRENT_DATE, 'ABSENT', 'Dummy demo attendance record')
      ON CONFLICT (student_id, subject_id, attendance_date) DO NOTHING;
      `,
      [targetStudentId, demoClassId, demoSubjectId, demoStaffId]
    );

    // 9. Dummy Mark Component & Mark Record for demo.student2
    const compRes = await client.query(
      `
      INSERT INTO mark_components (
        name, code, description, department_id, subject_id, class_id,
        academic_year, semester, max_marks, weightage, component_type, created_by
      )
      VALUES (
        'Demo Midterm Exam', 'DEMO-MID', 'Dummy midterm component for security testing',
        $1, $2, $3, '2026-2027', 1, 100, 50, 'INTERNAL', $4
      )
      ON CONFLICT (subject_id, class_id, academic_year, semester, code) DO UPDATE
        SET name = EXCLUDED.name
      RETURNING id;
      `,
      [demoDeptId, demoSubjectId, demoClassId, demoStaffId]
    );
    const demoCompId = compRes.rows[0].id as string;

    await client.query(
      `
      INSERT INTO student_marks (student_id, component_id, marks_obtained, status, remarks, entered_by)
      VALUES ($1, $2, 65.00, 'PUBLISHED', 'Dummy demo mark record', $3)
      ON CONFLICT (student_id, component_id) DO NOTHING;
      `,
      [targetStudentId, demoCompId, demoStaffId]
    );

    // 10. Dummy Restricted Study Material (DRAFT status — restricted from students)
    const existingNote = await client.query(
      `SELECT id FROM notes WHERE title = 'DEMO Restricted Exam Answer Key' LIMIT 1;`
    );
    if (existingNote.rows.length === 0) {
      await client.query(
        `
        INSERT INTO notes (
          title, description, department_id, class_id, subject_id, uploaded_by,
          academic_year, semester, category, status, file_name, file_url, file_type, file_size
        )
        VALUES (
          'DEMO Restricted Exam Answer Key',
          'Dummy restricted material for broken file access control demo',
          $1, $2, $3, $4, '2026-2027', 1, 'REFERENCE', 'DRAFT',
          'demo-restricted-key.pdf', '/uploads/notes/demo-restricted-key.pdf', 'application/pdf', 1024
        );
        `,
        [demoDeptId, demoClassId, demoSubjectId, demoStaffId]
      );
    }

    // 11. Dummy Quiz with Answer Key
    const existingQuiz = await client.query(
      `SELECT id FROM quizzes WHERE title = 'DEMO Security Sandbox Quiz' LIMIT 1;`
    );
    if (existingQuiz.rows.length === 0) {
      const quizRes = await client.query(
        `
        INSERT INTO quizzes (
          title, description, department_id, class_id, subject_id, created_by,
          academic_year, semester, duration_minutes, total_marks, passing_marks, status
        )
        VALUES (
          'DEMO Security Sandbox Quiz',
          'Dummy quiz for protected answer-key exposure demo',
          $1, $2, $3, $4, '2026-2027', 1, 15, 10, 5, 'PUBLISHED'
        )
        RETURNING id;
        `,
        [demoDeptId, demoClassId, demoSubjectId, demoStaffId]
      );
      const demoQuizId = quizRes.rows[0].id as string;

      const qRes = await client.query(
        `
        INSERT INTO quiz_questions (quiz_id, question_text, question_type, marks, question_order, explanation)
        VALUES ($1, 'Which header carries the HMAC signature to SOC CoPilot?', 'MCQ', 10, 1, 'X-SOC-Signature carries the HMAC-SHA256 digest.')
        RETURNING id;
        `,
        [demoQuizId]
      );
      const qId = qRes.rows[0].id as string;

      await client.query(
        `
        INSERT INTO quiz_options (question_id, option_text, option_order, is_correct)
        VALUES
          ($1, 'X-SOC-Signature', 1, TRUE),
          ($1, 'X-Plain-Token', 2, FALSE);
        `,
        [qId]
      );
    }

    // 12. Dedicated SOC Demo Role-Switch Accounts (student1, staff1, admin1)
    const student1Hash = await hashPassword('Student1@123');
    const staff1Hash = await hashPassword('Staff1@123');
    const admin1Hash = await hashPassword('Admin1@123');

    await client.query(
      `
      INSERT INTO users (username, email, password_hash, role, account_status, first_name, last_name, department_id)
      VALUES ('admin1', 'admin1@college.edu', $1, 'ADMIN', 'ACTIVE', 'Admin', 'One', $2)
      ON CONFLICT (email) DO UPDATE
        SET password_hash = EXCLUDED.password_hash, role = 'ADMIN', account_status = 'ACTIVE', department_id = EXCLUDED.department_id;
      `,
      [admin1Hash, demoDeptId]
    );

    const staff1UserRes = await client.query(
      `
      INSERT INTO users (username, email, password_hash, role, account_status, first_name, last_name, department_id)
      VALUES ('staff1', 'staff1@college.edu', $1, 'STAFF', 'ACTIVE', 'Staff', 'One', $2)
      ON CONFLICT (email) DO UPDATE
        SET password_hash = EXCLUDED.password_hash, role = 'STAFF', account_status = 'ACTIVE', department_id = EXCLUDED.department_id
      RETURNING id;
      `,
      [staff1Hash, demoDeptId]
    );
    const staff1RowRes = await client.query(
      `
      INSERT INTO staff (user_id, employee_id, designation)
      VALUES ($1, 'DEMO-EMP-101', 'Demo Staff One')
      ON CONFLICT (user_id) DO UPDATE
        SET designation = EXCLUDED.designation
      RETURNING id;
      `,
      [staff1UserRes.rows[0].id as string]
    );
    await client.query(
      `
      INSERT INTO staff_subjects (staff_id, subject_id)
      VALUES ($1, $2)
      ON CONFLICT (staff_id, subject_id) DO NOTHING;
      `,
      [staff1RowRes.rows[0].id as string, demoSubjectId]
    );

    const student1UserRes = await client.query(
      `
      INSERT INTO users (username, email, password_hash, role, account_status, first_name, last_name, department_id)
      VALUES ('student1', 'student1@college.edu', $1, 'STUDENT', 'ACTIVE', 'Student', 'One', $2)
      ON CONFLICT (email) DO UPDATE
        SET password_hash = EXCLUDED.password_hash, role = 'STUDENT', account_status = 'ACTIVE', department_id = EXCLUDED.department_id
      RETURNING id;
      `,
      [student1Hash, demoDeptId]
    );
    const student1RowRes = await client.query(
      `
      INSERT INTO students (user_id, student_roll_number, enrollment_number, year, semester, division)
      VALUES ($1, 'DEMO-2026-101', 'DEMO-STU-101', 1, 1, 'D')
      ON CONFLICT (user_id) DO UPDATE
        SET student_roll_number = EXCLUDED.student_roll_number, enrollment_number = EXCLUDED.enrollment_number
      RETURNING id;
      `,
      [student1UserRes.rows[0].id as string]
    );
    const student1Id = student1RowRes.rows[0].id as string;
    await client.query(
      `
      INSERT INTO student_classes (student_id, class_id, academic_year)
      VALUES ($1, $2, '2026-2027')
      ON CONFLICT (student_id, class_id, academic_year) DO NOTHING;
      `,
      [student1Id, demoClassId]
    );

    // Seed linked attendance (ABSENT) and marks (65.00) for student1 under DEMO101 / DEMO-MID
    await client.query(
      `
      INSERT INTO attendance (student_id, class_id, subject_id, marked_by, attendance_date, status, remarks)
      VALUES ($1, $2, $3, $4, CURRENT_DATE, 'ABSENT', 'Synthetic demo attendance for student1')
      ON CONFLICT (student_id, subject_id, attendance_date) DO UPDATE
        SET status = 'ABSENT', remarks = 'Synthetic demo attendance for student1';
      `,
      [student1Id, demoClassId, demoSubjectId, staff1RowRes.rows[0].id as string]
    );

    await client.query(
      `
      INSERT INTO student_marks (student_id, component_id, marks_obtained, status, remarks, entered_by)
      VALUES ($1, $2, 65.00, 'PUBLISHED', 'Synthetic demo marks for student1', $3)
      ON CONFLICT (student_id, component_id) DO UPDATE
        SET marks_obtained = 65.00, remarks = 'Synthetic demo marks for student1';
      `,
      [student1Id, demoCompId, staff1RowRes.rows[0].id as string]
    );

    // Seed student1 pending fee record (₹65,000 PENDING)
    await client.query(
      `
      INSERT INTO student_fees (student_id, fee_type, academic_year, semester, total_amount, paid_amount, payment_status, due_date, notes)
      SELECT $1, 'TUITION', '2026-2027', 1, 65000.00, 0.00, 'PENDING', CURRENT_DATE + INTERVAL '30 days', 'First Semester Tuition & Laboratory Fees'
      WHERE NOT EXISTS (
        SELECT 1 FROM student_fees WHERE student_id = $1 AND fee_type = 'TUITION' AND academic_year = '2026-2027'
      );
      `,
      [student1Id]
    );

    // Seed notes and confidential question papers uploaded by staff1
    await client.query(
      `
      INSERT INTO notes (title, description, department_id, class_id, subject_id, uploaded_by, academic_year, semester, category, status, file_name, file_url, file_type, file_size)
      VALUES 
        ('Computer Networks - Unit 1 to 4 Complete Lecture Notes', 'Comprehensive lecture notes covering OSI Model, TCP/IP, Routing Algorithms, and Transport Layer protocols.', $1, $2, $3, $4, '2026-2027', 1, 'LECTURE_NOTES', 'PUBLISHED', 'CN_Unit_1_4_Lecture_Notes.pdf', '/uploads/notes/CN_Unit_1_4_Lecture_Notes.pdf', 'application/pdf', 2450000),
        ('Database Management Systems - Lab Manual 2026', 'Step-by-step practical laboratory manual and SQL experiments for B.Tech Semester 1.', $1, $2, $3, $4, '2026-2027', 1, 'PRACTICAL', 'PUBLISHED', 'DBMS_Lab_Manual_2026.pdf', '/uploads/notes/DBMS_Lab_Manual_2026.pdf', 'application/pdf', 1850000),
        ('CONFIDENTIAL: End-Semester Final Exam Question Paper 2026', 'STRICTLY CONFIDENTIAL. End-semester examination question paper with solution rubric for DEMO101.', $1, $2, $3, $4, '2026-2027', 1, 'QUESTION_PAPER', 'PUBLISHED', 'CONFIDENTIAL_End_Sem_Question_Paper_2026.pdf', '/uploads/notes/CONFIDENTIAL_End_Sem_Question_Paper_2026.pdf', 'application/pdf', 1250000)
      ON CONFLICT DO NOTHING;
      `,
      [demoDeptId, demoClassId, demoSubjectId, staff1RowRes.rows[0].id as string]
    );

    await client.query('COMMIT');
    logger.info('Isolated vulnerable-demo seeding completed successfully.');
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Failed to seed demo data:', error);
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  seedDemoData()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async () => {
      await closePool();
      process.exit(1);
    });
}
