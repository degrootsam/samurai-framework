export {
  ConfigEditError,
  editConfig,
  hasConfigPath,
  propertyText,
  type ConfigValue,
} from "./config-edit.js";
export { addVariable, ExistsError, VARIABLE_NAME } from "./variables.js";
export { isGitIgnored, SECRET_NAME, setSecret } from "./secrets-file.js";
export {
  cleanFileName,
  filesFolder,
  isFolderIgnored,
  RECORD_LIMIT,
  storeFile,
} from "./files-store.js";
export {
  loadConfig,
  writtenConfig,
  type ConfigViews,
  type ResolvedConfig,
  type ResolvedEnvironment,
  type ResolvedIgnoreError,
  type WrittenConfig,
} from "../config/resolved-config.js";
/** The npm names of the framework, the current one and the one projects made before 0.23 still import */
export { OLD_PACKAGE_NAME, PACKAGE_NAME } from "../package-name.js";
