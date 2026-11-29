import { Response, NextFunction } from 'express';
import { feeService } from '../services/fee.service';
import { AuthenticatedRequest } from '../types';

export class FeeController {
  async getAllFees(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const fees = await feeService.getAllFees();
      res.json({
        success: true,
        data: fees,
      });
    } catch (error) {
      next(error);
    }
  }

  async getMyFees(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;
      const fees = await feeService.getMyFees(userId);
      res.json({
        success: true,
        data: fees,
      });
    } catch (error) {
      next(error);
    }
  }

  async getFeeById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const fee = await feeService.getFeeById(id);
      res.json({
        success: true,
        data: fee,
      });
    } catch (error) {
      next(error);
    }
  }

  async adminUpdateFee(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { paymentStatus, paidAmount, transactionRef, paidDate, notes } = req.body;
      const updated = await feeService.adminUpdateFee(req, id, {
        paymentStatus,
        paidAmount,
        transactionRef,
        paidDate,
        notes,
      });
      res.json({
        success: true,
        message: 'Fee payment status successfully updated.',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  async tamperPaymentStatus(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { status, paidAmount } = req.body;
      const updated = await feeService.tamperPaymentStatus(req, id, status || 'PAID', paidAmount);
      res.json({
        success: true,
        message: 'Payment status updated (tampering telemetry sent to SOC CoPilot).',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
}

export const feeController = new FeeController();
