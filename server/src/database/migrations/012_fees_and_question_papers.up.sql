-- ============================================================================
-- 012 Fees and Question Papers Migration
-- ============================================================================

-- 1. Student Fees Table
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

-- 2. Update notes category check constraint to include QUESTION_PAPER
ALTER TABLE notes DROP CONSTRAINT IF EXISTS notes_category_check;
ALTER TABLE notes ADD CONSTRAINT notes_category_check 
    CHECK (category IN ('LECTURE_NOTES', 'STUDY_MATERIAL', 'PRACTICAL', 'REFERENCE', 'QUESTION_BANK', 'SYLLABUS', 'QUESTION_PAPER', 'OTHER'));
