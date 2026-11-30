import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../types/common';
import { decoyService } from '../services/decoy.service';
import { diversionRepository } from '../repositories/diversion.repository';

export class DecoyController {
  /**
   * GET /api/decoy/session-status
   * Checks if current caller session is diverted.
   */
  public async getSessionStatus(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const sessionId = req.sessionId || req.user?.sessionId;
      const isDiverted = sessionId
        ? await diversionRepository.isSessionDiverted(sessionId)
        : false;
      const diversion = isDiverted && sessionId
        ? await diversionRepository.getActiveDiversion(sessionId)
        : null;

      res.json({
        success: true,
        diverted: isDiverted,
        sessionId,
        incidentId: diversion?.incident_id,
        responseId: diversion?.response_id,
        divertedAt: diversion?.diverted_at,
        redirectTo: isDiverted ? '/decoy/portal' : null,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/decoy/students
   */
  public getStudents(req: AuthenticatedRequest, res: Response): void {
    const students = decoyService.getStudents(req);
    res.json({
      success: true,
      message: 'Synthetic student roster retrieved',
      data: students,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * GET /api/decoy/students/:id
   */
  public getStudentById(req: AuthenticatedRequest, res: Response): void {
    const student = decoyService.getStudentById(String(req.params.id), req);
    if (!student) {
      res.status(404).json({
        success: false,
        message: 'Student record not found in register',
      });
      return;
    }
    res.json({
      success: true,
      data: student,
    });
  }

  /**
   * GET /api/decoy/attendance
   */
  public getAttendance(req: AuthenticatedRequest, res: Response): void {
    const attendance = decoyService.getAttendance(req);
    res.json({
      success: true,
      message: 'Synthetic attendance records retrieved',
      data: attendance,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * POST /api/decoy/attendance/:id
   */
  public updateAttendance(req: AuthenticatedRequest, res: Response): void {
    const { status } = req.body;
    const updated = decoyService.updateAttendance(String(req.params.id), status || 'PRESENT', req);
    if (!updated) {
      res.status(404).json({ success: false, message: 'Attendance record not found' });
      return;
    }
    res.json({
      success: true,
      message: 'Attendance record saved in institutional register',
      data: updated,
    });
  }

  /**
   * GET /api/decoy/marks
   */
  public getMarks(req: AuthenticatedRequest, res: Response): void {
    const marks = decoyService.getMarks(req);
    res.json({
      success: true,
      message: 'Synthetic examination ledger retrieved',
      data: marks,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * POST /api/decoy/marks/:id
   */
  public updateMarks(req: AuthenticatedRequest, res: Response): void {
    const { obtainedMarks } = req.body;
    const updated = decoyService.updateMarks(
      String(req.params.id),
      obtainedMarks !== undefined ? Number(obtainedMarks) : 28.5,
      req
    );
    if (!updated) {
      res.status(404).json({ success: false, message: 'Mark component not found' });
      return;
    }
    res.json({
      success: true,
      message: 'Marks component updated and audited in institutional exam register',
      data: updated,
    });
  }

  /**
   * GET /api/decoy/fees
   */
  public getFees(req: AuthenticatedRequest, res: Response): void {
    const fees = decoyService.getFees(req);
    res.json({
      success: true,
      message: 'Synthetic fee ledger retrieved',
      data: fees,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * POST /api/decoy/fees/:id
   */
  public updateFeeStatus(req: AuthenticatedRequest, res: Response): void {
    const { paymentStatus, paidAmount } = req.body;
    const updated = decoyService.updateFeeStatus(
      String(req.params.id),
      paymentStatus || 'PAID',
      paidAmount !== undefined ? Number(paidAmount) : undefined,
      req
    );
    if (!updated) {
      res.status(404).json({ success: false, message: 'Fee schedule record not found' });
      return;
    }
    res.json({
      success: true,
      message: 'Payment verified and fee account reconciled in institutional ledger',
      data: updated,
    });
  }

  /**
   * GET /api/decoy/documents
   */
  public getDocuments(req: AuthenticatedRequest, res: Response): void {
    const docs = decoyService.getDocuments(req);
    res.json({
      success: true,
      message: 'Synthetic institutional repository index retrieved',
      data: docs,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * GET /api/decoy/documents/:id/download
   */
  public downloadDocument(req: AuthenticatedRequest, res: Response): void {
    const result = decoyService.downloadDocument(String(req.params.id), req);
    if (!result) {
      res.status(404).json({ success: false, message: 'File attachment not found on storage cluster' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${result.doc.fileName}"`);
    res.send(result.fileBuffer);
  }

  /**
   * GET /api/decoy/reports
   */
  public getReports(req: AuthenticatedRequest, res: Response): void {
    const reports = decoyService.getReports(req);
    res.json({
      success: true,
      data: reports,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * POST /api/decoy/telemetry
   * Allows the decoy portal frontend to report user navigation and clicks directly to SOC.
   */
  public recordTelemetry(req: AuthenticatedRequest, res: Response): void {
    const { eventType, action, targetModule, objectId, metadata } = req.body;
    decoyService.recordFrontendDecoyEvent(req, {
      eventType,
      action: action || 'PAGE_VIEW',
      targetModule: targetModule || 'decoy_portal',
      objectId,
      metadata,
    });
    res.json({ success: true, message: 'Decoy telemetry dispatched to SOC' });
  }
}

export const decoyController = new DecoyController();
