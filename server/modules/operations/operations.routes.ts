import express, { type Request, type Response } from 'express';

import { asyncHandler, createApiSuccessResponse } from '@/shared/index.js';

import { operationsService } from './operations.service.js';

const router = express.Router();

const readString = (value: unknown): string | undefined => (
  typeof value === 'string' && value.trim() ? value.trim() : undefined
);

/** 列出操作记录（可按会话或项目过滤）。 */
router.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const limit = Number.parseInt(String(req.query.limit ?? '100'), 10);
    res.json(createApiSuccessResponse({
      operations: operationsService.listOperations({
        sessionId: readString(req.query.sessionId),
        projectPath: readString(req.query.projectPath),
        limit: Number.isFinite(limit) ? Math.max(1, Math.min(500, limit)) : 100,
      }),
    }));
  }),
);

/** 单个操作详情，含逐文件差异。 */
router.get(
  '/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const operation = operationsService.getOperation(String(req.params.id));
    if (!operation) {
      return res.status(404).json({ error: 'Operation not found' });
    }
    return res.json(createApiSuccessResponse({ operation }));
  }),
);

/** 撤销预览：逆向差异与冲突检测结果。 */
router.get(
  '/:id/undo-preview',
  asyncHandler(async (req: Request, res: Response) => {
    const preview = operationsService.previewUndo(String(req.params.id));
    if (!preview) {
      return res.status(404).json({ error: 'Operation not found' });
    }
    return res.json(createApiSuccessResponse({ preview }));
  }),
);

/** 执行撤销：逐文件再次校验版本，失败时回滚本次已写入内容。 */
router.post(
  '/:id/undo',
  asyncHandler(async (req: Request, res: Response) => {
    const result = operationsService.applyUndo(String(req.params.id));
    if (!result) {
      return res.status(404).json({ error: 'Operation not found' });
    }
    return res.status(result.ok ? 200 : 409).json(createApiSuccessResponse({ result }));
  }),
);

export default router;
