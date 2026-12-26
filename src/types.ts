export interface Material {
  id: number;
  name: string;
  model: string;
  category: string;
  package: string;
  parameters: string;
  supplier: string;
  purchase_price: number;
  purchase_url: string;
  datasheet_url: string;
  photo_url: string;
  project: string;
  description: string;
  quantity: number;
  low_stock_threshold: number;
  location: string;
  created_at: string;
  updated_at: string;
}

export type MaterialFormData = Omit<Material, 'id' | 'created_at' | 'updated_at'>;

export interface OperationLog {
  id: number;
  material_id: number;
  material_name: string;
  action: string;
  detail: string;
  created_at: string;
}

export interface AppSnapshot {
  version: number;
  saved_at: string;
  materials: Material[];
  categories: string[];
  locations: string[];
  projects: string[];
  operation_logs: OperationLog[];
}

export interface ObsConfig {
  endpoint: string;
  bucket: string;
  objectKey: string;
  accessKeyId: string;
  secretAccessKey: string;
  isConfigured: boolean;
}

export type QuickFilter =
  | 'all'
  | 'attention'
  | 'empty'
  | 'unset-location'
  | 'missing-image'
  | 'missing-datasheet'
  | 'missing-purchase';

export type StockMode = 'in' | 'out' | 'set';

export const IS_TAURI =
  typeof window !== 'undefined' &&
  typeof (window as Window & { __TAURI_IPC__?: unknown }).__TAURI_IPC__ !== 'undefined';

export const STORAGE_KEYS = {
  materials: 'materials',
  categories: 'categories',
  locations: 'locations',
  projects: 'projects',
  operationLogs: 'operation_logs',
  backupDir: 'backup_dir',
  obsEndpoint: 'obs_endpoint',
  obsBucket: 'obs_bucket',
  obsObjectKey: 'obs_object_key',
  obsAccessKeyId: 'obs_access_key_id',
  obsSecretAccessKey: 'obs_secret_access_key',
  viewMode: 'view_mode',
  theme: 'theme',
  snapshotSavedAt: 'snapshot_saved_at',
  previousSnapshot: 'previous_snapshot',
  aiApiKey: 'ai_api_key',
  aiBaseUrl: 'ai_base_url',
  aiModel: 'ai_model',
} as const;

export const LEGACY_STORAGE_KEYS = [
  'legacy_cloud_mode',
  'supabase_url',
  'supabase_key',
] as const;

export const BACKUP_FOLDER = 'backups';
export const BACKUP_JSON_FILE = 'warehouse-backup.json';
export const BACKUP_XLS_FILE = 'warehouse-backup.xls';
export const DEFAULT_OBS_OBJECT_KEY = 'warehouse/warehouse-backup.json';
export const OBS_IMAGE_FOLDER = 'warehouse/images';
export const OBS_IMAGE_URL_PREFIX = 'obs://';
export const CLOUD_INITIAL_SYNC_TIMEOUT_MS = 3500;
export const MAX_OPERATION_LOGS = 80;
export const DEFAULT_AI_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_AI_MODEL = 'deepseek-chat';

export const DEFAULT_CATEGORIES = ['电阻', '电容', '电感', '二极管', '三极管', '芯片', '传感器', '连接器', '晶振', '其他'];
export const DEFAULT_LOCATIONS = ['抽屉 A-1', '抽屉 A-2', '抽屉 B-1', '抽屉 B-2', '盒子 C-1', '盒子 C-2', '架子 D', '其他'];
export const DEFAULT_PROJECTS: string[] = [];
