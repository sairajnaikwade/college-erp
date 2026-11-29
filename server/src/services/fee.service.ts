import { feeRepository, StudentFee } from '../repositories/fee.repository';
import { telemetryService } from './telemetry.service';
import { ApiError } from '../utils/api-error';
import { AuthenticatedRequest } from '../types';

export class FeeService {
  async getAllFees(): Promise<StudentFee[]> {
    return feeRepository.findAll();
  }

  async getMyFees(userId: string): Promise<StudentFee[]> {
    return feeRepository.findByStudentUserId(userId);
  }

  async getFeeById(id: string): Promise<StudentFee> {
    const fee = await feeRepository.findById(id);
    if (!fee) {
      throw ApiError.notFound('Fee record not found.');
    }
    return fee;
  }

  /**
   * Authorized Admin Fee Status Update:
   * Only ADMIN or authorized STAFF can execute official changes.
   * Records audit logs and updates payment amount, status, date, and transaction reference.
   */
  async adminUpdateFee(
    req: AuthenticatedRequest,
    feeId: string,
    data: {
      paymentStatus: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';
      paidAmount?: number;
      transactionRef?: string;
      paidDate?: string | Date | null;
      notes?: string;
    }
  ): Promise<StudentFee> {
    if (!req.user || (req.user.role !== 'ADMIN' && req.user.role !== 'STAFF')) {
      throw ApiError.forbidden('Only authorized administrators or finance staff may update fee records.');
    }

    const fee = await this.getFeeById(feeId);
    const previousStatus = fee.payment_status;
    const previousPaid = fee.paid_amount;
    const newStatus = data.paymentStatus || 'PAID';
    const newPaid = data.paidAmount !== undefined ? data.paidAmount : (newStatus === 'PAID' ? fee.total_amount : fee.paid_amount);

    const updated = await feeRepository.updatePaymentStatus(
      feeId,
      newStatus,
      newPaid,
      data.transactionRef || (newStatus === 'PAID' ? `ADMIN-REC-${Date.now()}` : undefined),
      false, // tampered = false because this is an authorized admin update
      data.paidDate
    );

    // Emit authorized audit log
    telemetryService.emit({
      eventType: 'FEE_STATUS_TAMPERING', // Handled as audit log with SUCCESS / ALLOWED by authorized user
      result: 'SUCCESS',
      req,
      userId: req.user.id,
      userRole: req.user.role,
      userEmail: req.user.email,
      targetModule: 'fee_management',
      resourceType: 'FEE',
      resourceId: feeId,
      detectionReason: `Authorized fee update performed by ${req.user.role} (${req.user.email}): status changed from '${previousStatus}' to '${newStatus}'.`,
      severity: 'LOW',
      action: 'UPDATE',
      operation: 'ADMIN_FEE_UPDATE',
      isDemo: false,
      actor: {
        user_id: req.user.id,
        email: req.user.email,
        role: req.user.role,
      },
      target: {
        user_id: fee.student_id,
        email: fee.student_name,
        role: 'STUDENT',
      },
      metadata: {
        feeId,
        studentName: fee.student_name,
        adminUserId: req.user.id,
        adminRole: req.user.role,
        previousStatus,
        newStatus,
        previousAmount: previousPaid,
        newAmount: newPaid,
        transactionRef: data.transactionRef || updated?.transaction_ref,
        timestamp: new Date().toISOString(),
      },
    });

    return updated!;
  }

  /**
   * Tamper / Unauthorized Payment-Status Modification:
   * When a non-admin (e.g. Student 1) attempts to directly modify payment status,
   * the request is rejected with HTTP 403 Forbidden and dispatches a CRITICAL severity
   * security event to SOC CoPilot.
   */
  async tamperPaymentStatus(
    req: AuthenticatedRequest,
    feeId: string,
    targetStatus: string,
    paidAmount?: number
  ): Promise<StudentFee> {
    const fee = await this.getFeeById(feeId);
    const originalStatus = fee.payment_status;
    const originalPaid = fee.paid_amount;
    const userRole = req.user?.role || 'STUDENT';
    const isStudent = userRole === 'STUDENT';

    // If a student tries to change payment status, generate critical security telemetry to SOC CoPilot
    if (isStudent) {
      telemetryService.emit({
        eventType: 'FEE_STATUS_TAMPERING',
        result: 'DENIED',
        req,
        userId: req.user?.id || 'unknown',
        userRole: 'STUDENT',
        userEmail: req.user?.email || 'unknown',
        targetModule: 'fees',
        resourceType: 'FEE',
        resourceId: feeId,
        detectionReason: `Unauthorized fee status tampering attempt by student '${req.user?.email}': attempted to manipulate status from '${originalStatus}' to '${targetStatus}' (amount: ₹${paidAmount ?? fee.total_amount}).`,
        severity: 'CRITICAL',
        action: 'UPDATE',
        operation: 'UNAUTHORIZED_FEE_TAMPER_ATTEMPT',
        isDemo: true,
        actor: {
          user_id: req.user?.id || 'unknown',
          email: req.user?.email || 'unknown',
          role: 'STUDENT',
        },
        target: {
          user_id: fee.student_id,
          email: fee.student_name,
          role: 'STUDENT',
        },
        accessContext: {
          requested_identity: req.user?.email || 'unknown',
          requested_role: 'STUDENT',
          resource: 'STUDENT_FEES',
          operation: 'TAMPER_PAYMENT_STATUS',
        },
        security: {
          result: 'DENIED',
          severity: 'CRITICAL',
          is_demo: true,
          detection_reason: `Student account attempted direct payment status modification from '${originalStatus}' to '${targetStatus}'. Blocked by RBAC.`,
        },
        metadata: {
          feeId,
          studentId: fee.student_id,
          studentName: fee.student_name,
          enrollmentNumber: fee.enrollment_number,
          originalStatus,
          attemptedStatus: targetStatus,
          originalPaidAmount: originalPaid,
          attemptedPaidAmount: paidAmount ?? fee.total_amount,
          totalAmount: fee.total_amount,
          path: req.originalUrl,
          method: req.method,
          httpStatus: 403,
          is_demo: true,
        },
      });

      telemetryService.emit({
        eventType: 'PAYMENT_TAMPERING',
        result: 'DENIED',
        req,
        userId: req.user?.id || 'unknown',
        userRole: 'STUDENT',
        userEmail: req.user?.email || 'unknown',
        targetModule: 'payment_gateway',
        resourceType: 'FEE',
        resourceId: feeId,
        detectionReason: `Unauthorized payment verification bypass attempt: student attempted to declare payment successful for fee ${feeId}.`,
        severity: 'CRITICAL',
        action: 'TAMPER',
        operation: 'PAYMENT_VERIFICATION_BYPASS_ATTEMPT',
        isDemo: true,
        metadata: {
          feeId,
          studentName: fee.student_name,
          amount: fee.total_amount,
          httpStatus: 403,
          is_demo: true,
        },
      });

      throw ApiError.forbidden('Unauthorized: Students are strictly prohibited from modifying fee payment records.');
    }

    // If an authorized admin/staff hits this endpoint, delegate to adminUpdateFee
    return this.adminUpdateFee(req, feeId, {
      paymentStatus: targetStatus as any,
      paidAmount,
    });
  }
}

export const feeService = new FeeService();
