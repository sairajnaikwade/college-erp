import { getPool } from '../config/database';

export interface StudentFee {
  id: string;
  student_id: string;
  student_name?: string;
  enrollment_number?: string;
  student_roll_number?: string;
  fee_type: string;
  academic_year: string;
  semester: number;
  total_amount: number;
  paid_amount: number;
  payment_status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';
  due_date: string | null;
  paid_date: string | null;
  transaction_ref: string | null;
  tampered: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export class FeeRepository {
  async findAll(): Promise<StudentFee[]> {
    const pool = getPool();
    const result = await pool.query(
      `
      SELECT 
        sf.*,
        COALESCE(u.first_name || ' ' || u.last_name, u.username) as student_name,
        s.enrollment_number,
        s.student_roll_number
      FROM student_fees sf
      JOIN students s ON sf.student_id = s.id
      JOIN users u ON s.user_id = u.id
      ORDER BY sf.created_at DESC
      `
    );
    return result.rows;
  }

  async findByStudentUserId(userId: string): Promise<StudentFee[]> {
    const pool = getPool();
    const result = await pool.query(
      `
      SELECT 
        sf.*,
        COALESCE(u.first_name || ' ' || u.last_name, u.username) as student_name,
        s.enrollment_number,
        s.student_roll_number
      FROM student_fees sf
      JOIN students s ON sf.student_id = s.id
      JOIN users u ON s.user_id = u.id
      WHERE u.id = $1
      ORDER BY sf.created_at DESC
      `,
      [userId]
    );
    return result.rows;
  }

  async findById(id: string): Promise<StudentFee | null> {
    const pool = getPool();
    const result = await pool.query(
      `
      SELECT 
        sf.*,
        COALESCE(u.first_name || ' ' || u.last_name, u.username) as student_name,
        s.enrollment_number,
        s.student_roll_number
      FROM student_fees sf
      JOIN students s ON sf.student_id = s.id
      JOIN users u ON s.user_id = u.id
      WHERE sf.id = $1
      `,
      [id]
    );
    return result.rows[0] || null;
  }

  async updatePaymentStatus(
    id: string,
    paymentStatus: string,
    paidAmount?: number,
    transactionRef?: string,
    tampered: boolean = false,
    paidDate?: string | Date | null
  ): Promise<StudentFee | null> {
    const pool = getPool();
    const result = await pool.query(
      `
      UPDATE student_fees
      SET 
        payment_status = $1::varchar,
        paid_amount = COALESCE($2::numeric, paid_amount),
        paid_date = CASE 
          WHEN $1::varchar = 'PAID' AND $5::timestamptz IS NOT NULL THEN $5::timestamptz
          WHEN $1::varchar = 'PAID' AND paid_date IS NULL THEN NOW() 
          WHEN $1::varchar != 'PAID' THEN NULL
          ELSE paid_date 
        END,
        transaction_ref = COALESCE($3::varchar, transaction_ref),
        tampered = $4::boolean,
        updated_at = NOW()
      WHERE id = $6::uuid
      RETURNING *
      `,
      [paymentStatus, paidAmount, transactionRef, tampered, paidDate || null, id]
    );
    return result.rows[0] || null;
  }
}

export const feeRepository = new FeeRepository();
