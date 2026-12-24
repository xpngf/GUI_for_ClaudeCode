export {
  buildUnifiedDiff,
  createOperationsService,
  operationsService,
  threeWayMerge,
} from './operations.service.js';
export type {
  OperationFile,
  OperationRecord,
  UndoFilePlan,
  UndoPreview,
  UndoResult,
} from './operations.service.js';
export { default as operationsRoutes } from './operations.routes.js';
