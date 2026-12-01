/**
 * CC Switch 只读接口。
 *
 * GET /api/cc-switch/summary  当前供应商与供应商列表（不含密钥）
 * GET /api/cc-switch/usage    近 1/7/30 天的 token 与成本
 * GET /api/cc-switch/balance  当前供应商的账户余额（仅支持公开了余额接口的供应商）
 */
import express, { type Request, type Response } from 'express';

import { asyncHandler, createApiSuccessResponse } from '@/shared/index.js';

import { get_cc_switch_balance } from './cc_switch_balance.service.js';
import { get_cc_switch_summary } from './cc_switch_providers.service.js';
import { get_cc_switch_usage } from './cc_switch_usage.service.js';

const router = express.Router();

router.get(
  '/summary',
  asyncHandler(async (_req: Request, res: Response) => {
    res.json(createApiSuccessResponse(get_cc_switch_summary()));
  }),
);

router.get(
  '/usage',
  asyncHandler(async (req: Request, res: Response) => {
    const requested_days = Number.parseInt(String(req.query.days ?? '7'), 10);
    res.json(createApiSuccessResponse(get_cc_switch_usage(Number.isFinite(requested_days) ? requested_days : 7)));
  }),
);

router.get(
  '/balance',
  asyncHandler(async (_req: Request, res: Response) => {
    res.json(createApiSuccessResponse(await get_cc_switch_balance()));
  }),
);

export default router;
