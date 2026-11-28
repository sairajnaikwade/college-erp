import { Response, NextFunction } from 'express';
import { overviewService } from '../services/overview.service';
import { ApiResponse } from '../utils/api-response';
import { AuthenticatedRequest } from '../types/common';
import { isDesignatedDemoStudent, isDesignatedDemoStaff } from '../middleware/auth';

export class OverviewController {
  public async getOverview(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      // In vulnerable demo mode, return isolated dummy overview counts to designated demo accounts
      if (isDesignatedDemoStudent(req.user) || isDesignatedDemoStaff(req.user)) {
        ApiResponse.success(
          res,
          {
            total_students: 2,
            total_staff: 1,
            total_departments: 1,
            total_subjects: 1,
            total_classes: 1,
            active_sessions: 1,
            is_demo: true,
          },
          'System overview retrieved successfully (DEMO SANDBOX)'
        );
        return;
      }

      const data = await overviewService.getOverview();
      ApiResponse.success(res, data, 'System overview retrieved successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const overviewController = new OverviewController();
