import { getPool } from '../config/database';
import { AccountStatus } from '../types/common';
import { UserRole } from '../types/security-events';

export interface UserRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  role: UserRole;
  account_status: AccountStatus;
  first_name: string;
  last_name: string;
  phone: string | null;
  department_id: string | null;
  profile_photo_url: string | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface UserWithProfile extends Omit<UserRow, 'password_hash'> {
  department_name?: string;
  department_code?: string;
  // Student specific
  student_roll_number?: string;
  enrollment_number?: string;
  year?: number;
  semester?: number;
  division?: string;
  // Staff specific
  employee_id?: string;
  designation?: string;
}

export class UserRepository {
  /**
   * Resolves an ERP user by external identifier (student roll number, enrollment number,
   * staff employee ID, username, email, or internal UUID).
   */
  public async findAccountByExternalId(externalId: string): Promise<UserRow | null> {
    const cleanId = (externalId || '').trim();
    if (!cleanId) return null;

    const pool = getPool();
    const query = `
      SELECT u.*
      FROM users u
      LEFT JOIN students s ON u.id = s.user_id
      LEFT JOIN staff st ON u.id = st.user_id
      WHERE 
        -- 1. Exact match on student enrollment or roll number
        LOWER(s.enrollment_number) = LOWER($1)
        OR LOWER(s.student_roll_number) = LOWER($1)
        -- 2. Alphanumeric normalized match (e.g. STU1024 matching STU-1024 or DEMO-STU-1024)
        OR REPLACE(REPLACE(REPLACE(LOWER(s.enrollment_number), '-', ''), '_', ''), ' ', '') = REPLACE(REPLACE(REPLACE(LOWER($1), '-', ''), '_', ''), ' ', '')
        OR REPLACE(REPLACE(REPLACE(LOWER(s.student_roll_number), '-', ''), '_', ''), ' ', '') = REPLACE(REPLACE(REPLACE(LOWER($1), '-', ''), '_', ''), ' ', '')
        OR REPLACE(REPLACE(REPLACE(REPLACE(LOWER(s.enrollment_number), 'demo', ''), '-', ''), '_', ''), ' ') = REPLACE(REPLACE(REPLACE(REPLACE(LOWER($1), 'demo', ''), '-', ''), '_', ''), ' ')
        -- 3. Prefix / partial match on student enrollment
        OR LOWER(s.enrollment_number) = LOWER('DEMO-' || $1)
        OR LOWER('DEMO-' || s.enrollment_number) = LOWER($1)
        OR s.enrollment_number ILIKE '%' || $1
        -- 4. Exact or normalized match on staff employee_id
        OR LOWER(st.employee_id) = LOWER($1)
        OR REPLACE(REPLACE(REPLACE(LOWER(st.employee_id), '-', ''), '_', ''), ' ', '') = REPLACE(REPLACE(REPLACE(LOWER($1), '-', ''), '_', ''), ' ', '')
        OR REPLACE(REPLACE(REPLACE(REPLACE(LOWER(st.employee_id), 'demo', ''), '-', ''), '_', ''), ' ') = REPLACE(REPLACE(REPLACE(REPLACE(LOWER($1), 'demo', ''), '-', ''), '_', ''), ' ')
        OR LOWER(st.employee_id) = LOWER('DEMO-' || $1)
        OR LOWER('DEMO-' || st.employee_id) = LOWER($1)
        OR st.employee_id ILIKE '%' || $1
        -- 5. Match on username or email
        OR LOWER(u.username) = LOWER($1)
        OR REPLACE(REPLACE(REPLACE(LOWER(u.username), '-', ''), '_', ''), ' ', '') = REPLACE(REPLACE(REPLACE(LOWER($1), '-', ''), '_', ''), ' ', '')
        OR LOWER(u.email) = LOWER($1)
        OR LOWER(u.email) LIKE LOWER($1 || '@%')
        -- 6. Match on UUID if valid UUID format
        OR (CASE WHEN $1 ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN u.id = $1::uuid ELSE false END)
      ORDER BY 
        CASE 
          WHEN LOWER(s.enrollment_number) = LOWER($1) THEN 1
          WHEN LOWER(st.employee_id) = LOWER($1) THEN 2
          WHEN LOWER(u.username) = LOWER($1) THEN 3
          WHEN LOWER(u.email) = LOWER($1) THEN 4
          WHEN REPLACE(REPLACE(LOWER(s.enrollment_number), '-', ''), '_', '') = REPLACE(REPLACE(LOWER($1), '-', ''), '_', '') THEN 5
          WHEN REPLACE(REPLACE(LOWER(st.employee_id), '-', ''), '_', '') = REPLACE(REPLACE(LOWER($1), '-', ''), '_', '') THEN 6
          WHEN s.enrollment_number ILIKE '%' || $1 THEN 7
          WHEN st.employee_id ILIKE '%' || $1 THEN 8
          ELSE 9
        END
      LIMIT 1;
    `;
    const res = await pool.query<UserRow>(query, [cleanId]);
    return res.rows[0] || null;
  }

  /**
   * Finds user by email or username (for login lookup).
   */
  public async findByEmailOrUsername(identifier: string): Promise<UserRow | null> {
    const pool = getPool();
    const query = `
      SELECT *
      FROM users
      WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1)
      LIMIT 1;
    `;
    const res = await pool.query<UserRow>(query, [identifier.trim()]);
    return res.rows[0] || null;
  }

  /**
   * Finds user by ID.
   */
  public async findById(id: string): Promise<UserRow | null> {
    const pool = getPool();
    const query = `SELECT * FROM users WHERE id = $1 LIMIT 1;`;
    const res = await pool.query<UserRow>(query, [id]);
    return res.rows[0] || null;
  }

  /**
   * Finds user with full department & role-specific profile (student/staff).
   */
  public async findWithProfileById(id: string): Promise<UserWithProfile | null> {
    const pool = getPool();
    const query = `
      SELECT 
        u.id, u.username, u.email, u.role, u.account_status,
        u.first_name, u.last_name, u.phone, u.department_id,
        u.profile_photo_url, u.last_login_at, u.created_at, u.updated_at,
        d.name AS department_name, d.code AS department_code,
        s.student_roll_number, s.enrollment_number, s.year, s.semester, s.division,
        st.employee_id, st.designation
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      LEFT JOIN students s ON u.id = s.user_id
      LEFT JOIN staff st ON u.id = st.user_id
      WHERE u.id = $1
      LIMIT 1;
    `;
    const res = await pool.query<UserWithProfile>(query, [id]);
    return res.rows[0] || null;
  }

  /**
   * Updates user's last_login_at timestamp.
   */
  public async updateLastLogin(id: string): Promise<void> {
    const pool = getPool();
    await pool.query(
      `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1;`,
      [id]
    );
  }

  /**
   * Updates user account status (ACTIVE, DISABLED, LOCKED).
   */
  public async updateStatus(id: string, status: AccountStatus): Promise<void> {
    const pool = getPool();
    await pool.query(
      `UPDATE users SET account_status = $1, updated_at = NOW() WHERE id = $2;`,
      [status, id]
    );
  }
}

export const userRepository = new UserRepository();
