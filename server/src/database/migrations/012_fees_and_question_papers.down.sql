-- ============================================================================
-- 012 Fees and Question Papers Rollback Migration
-- ============================================================================

DROP TABLE IF EXISTS student_fees CASCADE;

ALTER TABLE notes DROP CONSTRAINT IF EXISTS notes_category_check;
ALTER TABLE notes ADD CONSTRAINT notes_category_check 
    CHECK (category IN ('LECTURE_NOTES', 'STUDY_MATERIAL', 'PRACTICAL', 'REFERENCE', 'QUESTION_BANK', 'SYLLABUS', 'OTHER'));
