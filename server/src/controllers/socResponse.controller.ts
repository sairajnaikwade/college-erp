import { Request, Response, NextFunction } from 'express';
import { socResponseService } from '../services/socResponse.service';

export class SocResponseController {
  /**
   * POST /api/soc/response/block-user
   * Handles incident response account blocking from SOC CoPilot.
   */
  public async blockUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await socResponseService.blockUser(req.body);
      if (result.success) {
        res.status(200).json(result);
      } else {
        const statusCode = result.message.includes('not found')
          ? 404
          : result.message.includes('Replay')
          ? 409
          : result.message.includes('Website ID') || result.message.includes('independently')
          ? 403
          : 400;
        res.status(statusCode).json(result);
      }
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/soc/response/unblock-user
   * Handles incident response account unblocking from SOC CoPilot.
   */
  public async unblockUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await socResponseService.unblockUser(req.body);
      if (result.success) {
        res.status(200).json(result);
      } else {
        const statusCode = result.message.includes('not found')
          ? 404
          : result.message.includes('Replay')
          ? 409
          : result.message.includes('Website ID') || result.message.includes('independently') || result.message.includes('not blocked by SOC')
          ? 403
          : 400;
        res.status(statusCode).json(result);
      }
    } catch (error) {
      next(error);
    }
  }

  private buildSessionCommandDto(req: Request): Record<string, any> {
    const body = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    const headerNonce = req.headers['x-soc-nonce'];
    const headerIdempotencyKey =
      req.headers['idempotency-key'] || req.headers['x-idempotency-key'];

    if (!body.nonce && typeof headerNonce === 'string' && headerNonce.trim()) {
      body.nonce = headerNonce.trim();
    }
    if (
      !body.idempotency_key &&
      !body.idempotencyKey &&
      typeof headerIdempotencyKey === 'string' &&
      headerIdempotencyKey.trim()
    ) {
      body.idempotency_key = headerIdempotencyKey.trim();
    }
    return body;
  }

  private getSessionCommandErrorStatus(message: string): number {
    if (message.includes('Website ID')) return 403;
    if (message.includes('Replay')) return 409;
    if (message.includes('not currently diverted')) return 404;
    if (
      message.includes('Missing required') ||
      message.includes('Invalid expires_at') ||
      message.includes('expired')
    ) {
      return 400;
    }
    return 500;
  }

  /**
   * POST /api/soc/response/divert-session
   * Diverts an exact session to the Honeypot Decoy Portal upon SOC command.
   */
  public async divertSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await socResponseService.divertSession(this.buildSessionCommandDto(req));
      if (result.success) {
        res.status(200).json(result);
      } else {
        res.status(this.getSessionCommandErrorStatus(result.message)).json(result);
      }
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/soc/response/release-session
   * Releases an exact diverted session back to standard ERP upon SOC analyst command.
   */
  public async releaseSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await socResponseService.releaseSession(this.buildSessionCommandDto(req));
      if (result.success) {
        res.status(200).json(result);
      } else {
        res.status(this.getSessionCommandErrorStatus(result.message)).json(result);
      }
    } catch (error) {
      next(error);
    }
  }
}

export const socResponseController = new SocResponseController();
