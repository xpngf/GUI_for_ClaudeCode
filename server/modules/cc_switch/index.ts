/**
 * CC Switch 模块对外的统一出口。
 * 其他模块只能从这里取用，不直接引用内部文件。
 */
export { get_cc_switch_balance } from './cc_switch_balance.service.js';
export {
  CC_SWITCH_SELECTION_PREFIX,
  decode_cc_switch_model_selection,
  encode_cc_switch_model_selection,
  get_cc_switch_summary,
  get_current_provider_env,
  read_cc_switch_model_catalog,
  resolve_cc_switch_env_for_model,
  resolve_cc_switch_env_for_selection,
} from './cc_switch_providers.service.js';
export type {
  CcSwitchModelCatalogResult,
  CcSwitchModelEntry,
  CcSwitchSelectionResolution,
} from './cc_switch_providers.service.js';
export { get_cc_switch_usage } from './cc_switch_usage.service.js';
export { default as cc_switch_routes } from './cc_switch.routes.js';

export { get_cc_switch_db_path, read_cc_switch_database, with_cc_switch_database } from './cc_switch_db.js';
export type { CcSwitchDbResult, CcSwitchDbStatus } from './cc_switch_db.js';
