import { getPool, closePool } from '../config/database';
import app from '../app';
import http from 'http';
import { env } from '../config/environment';

async function runLiveVerification() {
  console.log('=== [1] INITIAL DATABASE VERIFICATION ===');
  const pool = getPool();
  
  // Verify student1, staff1, admin1 users
  const usersRes = await pool.query(
    `SELECT u.id, u.email, u.role, u.first_name, u.last_name, s.id as student_row_id, st.id as staff_row_id
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id
     LEFT JOIN staff st ON st.user_id = u.id
     WHERE u.email IN ('student1@college.edu', 'staff1@college.edu', 'admin1@college.edu')
     ORDER BY u.email`
  );
  console.log('Seeded Users in DB:', usersRes.rows);

  const studentUser = usersRes.rows.find(r => r.email === 'student1@college.edu');
  const staffUser = usersRes.rows.find(r => r.email === 'staff1@college.edu');
  const adminUser = usersRes.rows.find(r => r.email === 'admin1@college.edu');

  // Verify Initial Attendance
  const attBefore = await pool.query(
    `SELECT a.id, a.student_id, a.status, a.attendance_date, sub.code as subject_code
     FROM attendance a
     JOIN subjects sub ON sub.id = a.subject_id
     WHERE a.student_id = $1`,
    [studentUser.student_row_id]
  );
  console.log('Student1 Attendance BEFORE modification:', attBefore.rows[0]);

  // Verify Initial Marks
  const marksBefore = await pool.query(
    `SELECT sm.id, sm.student_id, sm.marks_obtained, mc.code as component_code, mc.id as component_id
     FROM student_marks sm
     JOIN mark_components mc ON mc.id = sm.component_id
     WHERE sm.student_id = $1`,
    [studentUser.student_row_id]
  );
  console.log('Student1 Marks BEFORE modification:', marksBefore.rows[0]);

  // Start test server on ephemeral port
  console.log('\n=== [2] STARTING LOCAL TEST SERVER FOR API FLOWS ===');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}/api`;
  console.log(`Server listening at: ${baseUrl}`);

  const login = async (id: string, pw: string) => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: id, password: pw }),
    });
    const data = (await res.json()) as any;
    return { status: res.status, token: data.data?.token, user: data.data?.user };
  };

  // Step 1: Login as student1
  console.log('\n=== [STEP 1] LOGIN AS STUDENT1 ===');
  const s1Login = await login('student1@college.edu', 'Student1@123');
  console.log('Student1 login status:', s1Login.status, '| Role:', s1Login.user?.role, '| Email:', s1Login.user?.email);
  const s1Headers = {
    Authorization: `Bearer ${s1Login.token}`,
    'Content-Type': 'application/json',
  };

  // Step 2: Student1 navigates to /staff1/dashboard (backend requests timetable & staff quizzes)
  console.log('\n=== [STEP 2] STUDENT1 ACCESSES STAFF DASHBOARD APIS (BROKEN ACCESS CONTROL) ===');
  const staffTtRes = await fetch(`${baseUrl}/timetable/staff?day_of_week=MONDAY`, {
    headers: s1Headers,
  });
  const staffTtData = await staffTtRes.json();
  console.log('GET /api/timetable/staff status:', staffTtRes.status, '| Success:', (staffTtData as any).success);

  const staffQuizRes = await fetch(`${baseUrl}/quizzes/staff`, { headers: s1Headers });
  console.log('GET /api/quizzes/staff status:', staffQuizRes.status);

  // Step 3: Student1 modifies Attendance from ABSENT to PRESENT
  console.log('\n=== [STEP 3] STUDENT1 MODIFIES ATTENDANCE (ABSENT -> PRESENT) ===');
  const today = new Date().toISOString().split('T')[0];
  const demoClassRes = await pool.query(`SELECT id FROM classes WHERE name LIKE 'DEMO%' LIMIT 1`);
  const demoSubRes = await pool.query(`SELECT id FROM subjects WHERE code = 'DEMO101' LIMIT 1`);
  const classId = demoClassRes.rows[0].id;
  const subjectId = demoSubRes.rows[0].id;

  const attUpdateRes = await fetch(`${baseUrl}/attendance`, {
    method: 'POST',
    headers: s1Headers,
    body: JSON.stringify({
      class_id: classId,
      subject_id: subjectId,
      attendance_date: today,
      records: [{ student_id: studentUser.student_row_id, status: 'PRESENT' }],
    }),
  });
  const attUpdateData = (await attUpdateRes.json()) as any;
  console.log('POST /api/attendance status:', attUpdateRes.status, '| Response:', JSON.stringify(attUpdateData.data));

  // Verify attendance in DB AFTER
  const attAfter = await pool.query(
    `SELECT a.id, a.student_id, a.status, a.attendance_date, sub.code as subject_code
     FROM attendance a
     JOIN subjects sub ON sub.id = a.subject_id
     WHERE a.student_id = $1`,
    [studentUser.student_row_id]
  );
  console.log('Database Attendance AFTER update:', attAfter.rows[0]);

  // Step 4: Student1 modifies Marks from 65 to 95
  console.log('\n=== [STEP 4] STUDENT1 MODIFIES MARKS (65 -> 95) ===');
  const componentId = marksBefore.rows[0].component_id;
  const markId = marksBefore.rows[0].id;

  const marksUpdateRes = await fetch(`${baseUrl}/marks`, {
    method: 'POST',
    headers: s1Headers,
    body: JSON.stringify({
      component_id: componentId,
      entries: [{ student_id: studentUser.student_row_id, marks_obtained: 95 }],
    }),
  });
  const marksUpdateData = (await marksUpdateRes.json()) as any;
  console.log('POST /api/marks status:', marksUpdateRes.status, '| Response:', JSON.stringify(marksUpdateData.data));

  // Verify marks in DB AFTER
  const marksAfter = await pool.query(
    `SELECT sm.id, sm.student_id, sm.marks_obtained, mc.code as component_code
     FROM student_marks sm
     JOIN mark_components mc ON mc.id = sm.component_id
     WHERE sm.student_id = $1`,
    [studentUser.student_row_id]
  );
  console.log('Database Marks AFTER update:', marksAfter.rows[0]);

  // Step 5: Student1 accesses Admin Dashboard (/admin1/dashboard)
  console.log('\n=== [STEP 5] STUDENT1 ACCESSES ADMIN DASHBOARD APIS (/admin/overview) ===');
  const adminOvRes = await fetch(`${baseUrl}/admin/overview`, { headers: s1Headers });
  const adminOvData = (await adminOvRes.json()) as any;
  console.log('GET /api/admin/overview status:', adminOvRes.status, '| Data:', JSON.stringify(adminOvData.data));

  // Step 6: Legitimate Staff1 login and navigation
  console.log('\n=== [STEP 6] LEGITIMATE STAFF1 LOGIN ===');
  const st1Login = await login('staff1@college.edu', 'Staff1@123');
  console.log('Staff1 login status:', st1Login.status, '| Role:', st1Login.user?.role);
  const st1Headers = { Authorization: `Bearer ${st1Login.token}`, 'Content-Type': 'application/json' };

  // Staff1 accessing Admin Dashboard (/admin1/dashboard)
  console.log('\n=== [STEP 7] STAFF1 ACCESSES ADMIN DASHBOARD (PRIVILEGE BOUNDARY) ===');
  const st1AdminRes = await fetch(`${baseUrl}/admin/overview`, { headers: st1Headers });
  console.log('Staff1 GET /api/admin/overview status:', st1AdminRes.status);

  // Step 8: Legitimate Admin1 login
  console.log('\n=== [STEP 8] LEGITIMATE ADMIN1 LOGIN ===');
  const ad1Login = await login('admin1@college.edu', 'Admin1@123');
  console.log('Admin1 login status:', ad1Login.status, '| Role:', ad1Login.user?.role);
  const ad1AdminRes = await fetch(`${baseUrl}/admin/overview`, {
    headers: { Authorization: `Bearer ${ad1Login.token}` },
  });
  console.log('Admin1 GET /api/admin/overview status:', ad1AdminRes.status);

  // Close server and pool
  server.close();
  await closePool();
  console.log('\n=== ALL E2E VERIFICATIONS COMPLETE ===');
}

runLiveVerification().catch(err => {
  console.error('Live verification failed:', err);
  process.exit(1);
});
