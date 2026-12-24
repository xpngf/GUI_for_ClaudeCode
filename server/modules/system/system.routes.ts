import express from 'express';

import type { createSystemUpdateService } from './system.service.js';
import type { createEnvironmentService } from './environment.service.js';

/** Creates thin system routes that delegate update execution to the service. */
export function createSystemRouter(
  systemUpdateService: ReturnType<typeof createSystemUpdateService>,
  envService?: ReturnType<typeof createEnvironmentService>,
): express.Router {
  const router = express.Router();

  router.post('/update', async (_request, response, next) => {
    try {
      const result = await systemUpdateService.updateSystem();
      response.status(result.success ? 200 : 500).json(result);
    } catch (error) {
      next(error);
    }
  });

  /** 开发环境检测：Git / Node.js / Python / Conda / Claude CLI 的可用性、路径与版本。 */
  if (envService) {
    router.get('/environment', async (request, response, next) => {
      try {
        const force = String(request.query.refresh ?? '') === '1';
        const result = await envService.detect({ force });
        response.json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    });
  }

  return router;
}
