import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CloudSetupModal,
  ImagePreviewModal,
  MaterialDetailModal,
  MaterialFormModal,
  MaterialImage,
  NamePromptModal,
  StockModal,
} from './modals.tsx';
import { OrderImportModal } from './OrderImportModal.tsx';
import { AiSetupModal } from './AiSetupModal.tsx';
import { ChatPanel } from './ChatPanel.tsx';
import {
  copySnapshotImagesToObs,
  downloadSnapshotFromObs,
  getObsConfig,
  openExternalUrl,
  uploadSnapshotToObs,
} from './obs.ts';
import {
  buildExcelHtml,
  createOperationLog,
  createPersistenceQueue,
  createSnapshot,
  downloadFile,
  formatPrice,
  getBackupPaths,
  getSnapshotTime,
  isLowStock,
  nextUniqueId,
  normalizeMaterial,
  parseImportedBackup,
  readPreviousSnapshotFromLocalStorage,
  readSnapshotFromLocalStorage,
  reorderItems,
  restoreLocalBackupIfNeeded,
  savePreviousSnapshotIfNeeded,
  saveSnapshotToLocalStorage,
  withTimeout,
  writeLocalBackup,
} from './storage.ts';
import { groupCategories, subCategoryLabel } from './categoryTree.ts';
import type { OrderImportCandidate } from './orderImport.ts';
import {
  CLOUD_INITIAL_SYNC_TIMEOUT_MS,
  DEFAULT_CATEGORIES,
  DEFAULT_LOCATIONS,
  DEFAULT_PROJECTS,
  IS_TAURI,
  MAX_OPERATION_LOGS,
  STORAGE_KEYS,
} from './types.ts';
import type {
  AppSnapshot,
  Material,
  MaterialFormData,
  OperationLog,
  QuickFilter,
  StockMode,
} from './types.ts';

function isInteractiveElement(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('button, input, select, textarea, a, label'));
}

type IconName =
  | 'alert'
  | 'arrowDown'
  | 'arrowUp'
  | 'box'
  | 'chat'
  | 'chevronRight'
  | 'clock'
  | 'cloud'
  | 'copy'
  | 'download'
  | 'edit'
  | 'external'
  | 'eye'
  | 'folder'
  | 'grid'
  | 'hardDrive'
  | 'layers'
  | 'menu'
  | 'minus'
  | 'moon'
  | 'more'
  | 'pin'
  | 'plus'
  | 'refresh'
  | 'rows'
  | 'search'
  | 'settings'
  | 'sun'
  | 'trash'
  | 'upload'
  | 'x';

const ICON_CONTENT: Record<IconName, ReactNode> = {
  alert: (
    <>
      <path d="M10.3 3.8 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  arrowDown: <path d="M12 5v14M6 13l6 6 6-6" />,
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  box: (
    <>
      <path d="m21 8-9-5-9 5 9 5 9-5Z" />
      <path d="m3 8 9 5 9-5v8l-9 5-9-5V8Z" />
      <path d="M12 13v8" />
    </>
  ),
  chat: (
    <>
      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-2.9-.4-4.1-1.1L3 20l1.1-5.4A8.5 8.5 0 1 1 21 11.5Z" />
      <path d="M8 10h8M8 13h5" />
    </>
  ),
  chevronRight: <path d="m9 18 6-6-6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  cloud: <path d="M17.5 19H7a5 5 0 0 1-.9-9.9A6 6 0 0 1 17.8 8a5.5 5.5 0 0 1-.3 11Z" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M4 20h16" />
    </>
  ),
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L16.5 3.5Z" />
    </>
  ),
  external: <path d="M7 17 17 7M7 7h10v10" />,
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  folder: <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />,
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  hardDrive: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 16 9 5 9-5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  minus: <path d="M5 12h14" />,
  moon: <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  pin: (
    <>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.9-2M4 4v5h5" />
      <path d="M4 13a8 8 0 0 0 14.9 2M20 20v-5h-5" />
    </>
  ),
  rows: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </>
  ),
  settings: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 20h16" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
};

function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_CONTENT[name]}
    </svg>
  );
}

function toMaterialFormData(material: Material, overrideQuantity?: number): MaterialFormData {
  return {
    name: material.name,
    model: material.model,
    category: material.category,
    package: material.package,
    parameters: material.parameters,
    supplier: material.supplier,
    purchase_price: material.purchase_price,
    purchase_url: material.purchase_url,
    datasheet_url: material.datasheet_url,
    photo_url: material.photo_url,
    project: material.project,
    description: material.description,
    quantity: overrideQuantity ?? material.quantity,
    low_stock_threshold: material.low_stock_threshold,
    location: material.location,
  };
}

interface SortableSidebarItemProps {
  id: string;
  label: string;
  count?: number;
  isActive?: boolean;
  deleteTitle: string;
  onClick?: () => void;
  onRename: () => void;
  onDelete: () => void;
}

function SortableSidebarItem({
  id,
  label,
  count,
  isActive = false,
  deleteTitle,
  onClick,
  onRename,
  onDelete,
}: SortableSidebarItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`nav-item ${isActive ? 'active' : ''} ${isDragging ? 'dragging' : ''}`}
      onClick={onClick}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onRename();
      }}
      title={`${label}（双击重命名）`}
    >
      <button
        type="button"
        className="drag-handle"
        title="拖动排序"
        aria-label={`拖动排序：${label}`}
        onClick={(event) => event.stopPropagation()}
        {...attributes}
        {...listeners}
      >
        ⋮⋮
      </button>
      <span className="nav-item-label">{label}</span>
      {typeof count === 'number' ? <em className="nav-count">{count}</em> : null}
      <button
        type="button"
        className="delete-btn"
        title={deleteTitle}
        aria-label={`${deleteTitle}：${label}`}
        onClick={(event) => {
          event.stopPropagation();
          onDelete();
        }}
      >
        <Icon name="x" size={14} />
      </button>
    </li>
  );
}

function MaterialMenu({
  canMoveUp,
  canMoveDown,
  onCopy,
  onMoveUp,
  onMoveDown,
  onDelete,
}: {
  canMoveUp: boolean;
  canMoveDown: boolean;
  onCopy: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function run(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <div className="action-menu" ref={containerRef}>
      <button
        type="button"
        className="action-btn action-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="more" size={16} />
        <span>更多</span>
      </button>
      {open ? (
        <div className="action-menu-pop" role="menu">
          <button type="button" className="action-menu-item" role="menuitem" onClick={() => run(onCopy)}>
            <Icon name="copy" size={15} />
            复制物料
          </button>
          <button
            type="button"
            className="action-menu-item"
            role="menuitem"
            disabled={!canMoveUp}
            onClick={() => run(onMoveUp)}
          >
            <Icon name="arrowUp" size={15} />
            上移
          </button>
          <button
            type="button"
            className="action-menu-item"
            role="menuitem"
            disabled={!canMoveDown}
            onClick={() => run(onMoveDown)}
          >
            <Icon name="arrowDown" size={15} />
            下移
          </button>
          <span className="action-menu-divider" role="separator" />
          <button
            type="button"
            className="action-menu-item danger-action"
            role="menuitem"
            onClick={() => run(onDelete)}
          >
            <Icon name="trash" size={15} />
            删除物料
          </button>
        </div>
      ) : null}
    </div>
  );
}

interface MaterialModalState {
  editingMaterial: Material | null;
  initialData: MaterialFormData;
}

const TABLE_PAGE_SIZE = 120;
const CARD_PAGE_SIZE = 96;

function App() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [locations, setLocations] = useState<string[]>(DEFAULT_LOCATIONS);
  const [projects, setProjects] = useState<string[]>(DEFAULT_PROJECTS);
  const [operationLogs, setOperationLogs] = useState<OperationLog[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('全部');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [materialModal, setMaterialModal] = useState<MaterialModalState | null>(null);
  const [isOnline, setIsOnline] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [sidebarPrompt, setSidebarPrompt] = useState<'category' | 'location' | null>(null);
  const [backupMessage, setBackupMessage] = useState('本地备份待创建');
  const [backupPath, setBackupPath] = useState('');
  const [backupDir, setBackupDir] = useState(() => localStorage.getItem(STORAGE_KEYS.backupDir) || '');
  const [cloudMessage, setCloudMessage] = useState(() =>
    getObsConfig().isConfigured ? 'OBS JSON 备份已配置' : '未配置 OBS 云端备份',
  );
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'card' | 'table'>(() =>
    localStorage.getItem(STORAGE_KEYS.viewMode) === 'table' ? 'table' : 'card',
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light',
  );
  const [stockModal, setStockModal] = useState<{ material: Material; mode: StockMode } | null>(null);
  const [detailMaterialId, setDetailMaterialId] = useState<number | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isBackupDrawerOpen, setIsBackupDrawerOpen] = useState(false);
  const [isOrderImportOpen, setIsOrderImportOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [tablePage, setTablePage] = useState(1);
  const [cardPage, setCardPage] = useState(1);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sortableSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const snapshotRef = useRef<AppSnapshot>(
    createSnapshot([], DEFAULT_CATEGORIES, DEFAULT_LOCATIONS, [], DEFAULT_PROJECTS, new Date(0).toISOString()),
  );

  const persistenceQueueRef = useRef(
    createPersistenceQueue<{ snapshot: AppSnapshot; syncCloud: boolean }>(async ({ snapshot, syncCloud }) => {
      try {
        const path = await writeLocalBackup(snapshot);
        if (path) {
          setBackupPath(path);
          setBackupMessage(`已自动备份 ${new Date(snapshot.saved_at).toLocaleString()}`);
        } else {
          setBackupMessage('当前是浏览器预览模式，只保留本地缓存');
        }
      } catch (error) {
        console.error('写入本地备份失败:', error);
        setBackupMessage('本地备份写入失败，但缓存仍已保存');
      }

      if (!syncCloud) return;

      if (!getObsConfig().isConfigured) {
        setIsOnline(false);
        return;
      }

      try {
        const uploaded = await uploadSnapshotToObs(snapshot);
        if (uploaded) {
          setCloudMessage(`OBS JSON 备份已更新 ${new Date(snapshot.saved_at).toLocaleString()}`);
          setIsOnline(true);
        }
      } catch (error) {
        console.error('自动上传 OBS JSON 备份失败:', error);
        setIsOnline(false);
        setCloudMessage('OBS JSON 备份失败，请检查 OBS 配置或 CORS');
      }
    }),
  );

  function applySnapshotToState(snapshot: AppSnapshot) {
    snapshotRef.current = snapshot;
    setMaterials(snapshot.materials);
    setCategories(snapshot.categories);
    setLocations(snapshot.locations);
    setProjects(snapshot.projects);
    setOperationLogs(snapshot.operation_logs);
  }

  function persistSnapshot(snapshot: AppSnapshot, syncState = true, syncCloud = true) {
    savePreviousSnapshotIfNeeded(snapshot);
    saveSnapshotToLocalStorage(snapshot);
    snapshotRef.current = snapshot;

    if (syncState) {
      applySnapshotToState(snapshot);
    }

    return persistenceQueueRef.current.enqueue({ snapshot, syncCloud });
  }

  async function syncLatestObsState() {
    if (!getObsConfig().isConfigured) {
      setIsOnline(false);
      return false;
    }

    try {
      const remoteSnapshot = await withTimeout(
        downloadSnapshotFromObs(),
        CLOUD_INITIAL_SYNC_TIMEOUT_MS,
        'OBS JSON 备份下载超时',
      );
      if (!remoteSnapshot) {
        setIsOnline(true);
        setCloudMessage('OBS JSON 备份已配置，尚未创建远端备份');
        return false;
      }

      const localSnapshot = readSnapshotFromLocalStorage();
      if (
        remoteSnapshot.materials.length > 0 &&
        (localSnapshot.materials.length === 0 || getSnapshotTime(remoteSnapshot) > getSnapshotTime(localSnapshot))
      ) {
        await persistSnapshot(remoteSnapshot, true, false);
        setBackupMessage(`已从 OBS JSON 同步 ${new Date(remoteSnapshot.saved_at).toLocaleString()}`);
      }

      setIsOnline(true);
      setCloudMessage(`OBS JSON 备份可用 ${new Date(remoteSnapshot.saved_at).toLocaleString()}`);
      return true;
    } catch (error) {
      console.error('同步 OBS JSON 备份失败:', error);
      setIsOnline(false);
      setCloudMessage('OBS JSON 暂不可用，已使用本地缓存');
      return false;
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const restored = await restoreLocalBackupIfNeeded();
        const localSnapshot = restored?.snapshot ?? readSnapshotFromLocalStorage();
        applySnapshotToState(localSnapshot);

        if (IS_TAURI) {
          if (restored) {
            setBackupPath(restored.xlsPath);
            setBackupMessage('已从本地备份恢复数据');
          } else {
            try {
              const paths = await getBackupPaths();
              setBackupPath(paths.xlsPath);
              setBackupMessage(localSnapshot.materials.length > 0 ? '已加载本地数据' : '本地备份待创建');
            } catch {
              setBackupPath('');
            }
          }
        } else {
          setBackupPath('浏览器预览模式不自动写入本地文件');
        }

        if (getObsConfig().isConfigured) {
          void syncLatestObsState();
        } else {
          setIsOnline(false);
        }
      } catch (error) {
        console.error('加载数据失败:', error);
        setIsOnline(false);
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      const isTyping =
        event.target instanceof Element && Boolean(event.target.closest('input, textarea, select, [contenteditable="true"]'));

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }

      if (event.key === 'Escape') {
        setIsBackupDrawerOpen(false);
        setIsSidebarOpen(false);
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 1101px)');
    function handleViewportChange(event: MediaQueryListEvent) {
      if (event.matches) setIsSidebarOpen(false);
    }

    desktopQuery.addEventListener('change', handleViewportChange);
    return () => desktopQuery.removeEventListener('change', handleViewportChange);
  }, []);

  useEffect(() => {
    if (!isBackupDrawerOpen && !isSidebarOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isBackupDrawerOpen, isSidebarOpen]);

  async function saveMaterial(material: Partial<Material>, actionLabel = '更新') {
    const now = new Date().toISOString();
    const current = snapshotRef.current;
    const nextMaterials = [...current.materials];
    let nextLogs = current.operation_logs;

    const index = typeof material.id === 'number' ? nextMaterials.findIndex((item) => item.id === material.id) : -1;
    if (index >= 0) {
      const previousMaterial = nextMaterials[index];
      const nextMaterial = normalizeMaterial({ ...previousMaterial, ...material, updated_at: now }, index);
      nextMaterials[index] = nextMaterial;

      const details: string[] = [];
      if (previousMaterial.quantity !== nextMaterial.quantity) {
        details.push(`库存 ${previousMaterial.quantity} -> ${nextMaterial.quantity}`);
      }
      if (previousMaterial.category !== nextMaterial.category) {
        details.push(`分类 ${previousMaterial.category} -> ${nextMaterial.category}`);
      }
      if (previousMaterial.location !== nextMaterial.location) {
        details.push(`位置 ${previousMaterial.location || '未设置'} -> ${nextMaterial.location || '未设置'}`);
      }
      if (previousMaterial.project !== nextMaterial.project) {
        details.push(`项目 ${previousMaterial.project || '未设置'} -> ${nextMaterial.project || '未设置'}`);
      }
      if (previousMaterial.package !== nextMaterial.package) {
        details.push(`封装 ${previousMaterial.package || '未填'} -> ${nextMaterial.package || '未填'}`);
      }
      if (previousMaterial.parameters !== nextMaterial.parameters) {
        details.push('参数已更新');
      }
      if (previousMaterial.supplier !== nextMaterial.supplier) {
        details.push(`供应商 ${previousMaterial.supplier || '未填'} -> ${nextMaterial.supplier || '未填'}`);
      }
      if (previousMaterial.purchase_price !== nextMaterial.purchase_price) {
        details.push(`购买价格 ${formatPrice(previousMaterial.purchase_price)} -> ${formatPrice(nextMaterial.purchase_price)}`);
      }
      if (previousMaterial.low_stock_threshold !== nextMaterial.low_stock_threshold) {
        details.push(`预警值 ${previousMaterial.low_stock_threshold} -> ${nextMaterial.low_stock_threshold}`);
      }
      if (previousMaterial.photo_url !== nextMaterial.photo_url) {
        details.push(nextMaterial.photo_url ? '图片已更新' : '图片已移除');
      }
      if (details.length > 0) {
        nextLogs = [createOperationLog(nextMaterial, actionLabel, details.join('，')), ...nextLogs].slice(
          0,
          MAX_OPERATION_LOGS,
        );
      }
    } else {
      const nextMaterial = normalizeMaterial(
        { ...material, id: nextUniqueId(), created_at: now, updated_at: now },
        nextMaterials.length,
      );
      nextMaterials.unshift(nextMaterial);
      nextLogs = [createOperationLog(nextMaterial, '新增', '新增物料'), ...nextLogs].slice(0, MAX_OPERATION_LOGS);
    }

    await persistSnapshot(createSnapshot(nextMaterials, current.categories, current.locations, nextLogs, current.projects));
  }

  async function deleteMaterial(id: number) {
    if (!confirm('确定要删除这条物料吗？')) return;

    const current = snapshotRef.current;
    const deletedMaterial = current.materials.find((item) => item.id === id);
    const nextMaterials = current.materials.filter((item) => item.id !== id);
    const nextLogs = deletedMaterial
      ? [createOperationLog(deletedMaterial, '删除', '删除物料'), ...current.operation_logs].slice(
          0,
          MAX_OPERATION_LOGS,
        )
      : current.operation_logs;

    await persistSnapshot(createSnapshot(nextMaterials, current.categories, current.locations, nextLogs, current.projects));
  }

  async function updateQuantity(id: number, delta: number) {
    const material = snapshotRef.current.materials.find((item) => item.id === id);
    if (!material) return;

    await saveMaterial(
      { ...material, quantity: Math.max(0, material.quantity + delta) },
      delta > 0 ? '入库' : '出库',
    );
  }

  async function handleStockSubmit(material: Material, mode: StockMode, quantity: number) {
    const latest = snapshotRef.current.materials.find((item) => item.id === material.id) ?? material;
    const nextQuantity =
      mode === 'in'
        ? latest.quantity + quantity
        : mode === 'out'
          ? Math.max(0, latest.quantity - quantity)
          : quantity;

    await saveMaterial(
      { ...latest, quantity: nextQuantity },
      mode === 'in' ? '入库' : mode === 'out' ? '出库' : '盘点',
    );
    setStockModal(null);
  }

  async function updateMaterialField<K extends keyof Material>(material: Material, field: K, value: Material[K]) {
    await saveMaterial({ ...material, [field]: value });
  }

  async function saveCategories(nextCategories: string[]) {
    const current = snapshotRef.current;
    await persistSnapshot(
      createSnapshot(current.materials, nextCategories, current.locations, current.operation_logs, current.projects),
    );
  }

  async function saveLocations(nextLocations: string[]) {
    const current = snapshotRef.current;
    await persistSnapshot(
      createSnapshot(current.materials, current.categories, nextLocations, current.operation_logs, current.projects),
    );
  }

  async function saveProjects(nextProjects: string[]) {
    const current = snapshotRef.current;
    await persistSnapshot(
      createSnapshot(current.materials, current.categories, current.locations, current.operation_logs, nextProjects),
    );
  }

  async function handleCategorySortEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const current = snapshotRef.current.categories;
    await saveCategories(reorderItems(current, current.indexOf(String(active.id)), current.indexOf(String(over.id))));
  }

  async function handleLocationSortEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const current = snapshotRef.current.locations;
    await saveLocations(reorderItems(current, current.indexOf(String(active.id)), current.indexOf(String(over.id))));
  }

  async function moveMaterialByStep(materialId: number, direction: 'up' | 'down') {
    const visibleIndex = filteredMaterials.findIndex((item) => item.id === materialId);
    const targetVisibleIndex = direction === 'up' ? visibleIndex - 1 : visibleIndex + 1;
    if (visibleIndex < 0 || targetVisibleIndex < 0 || targetVisibleIndex >= filteredMaterials.length) return;

    const targetId = filteredMaterials[targetVisibleIndex].id;
    const current = snapshotRef.current;
    const fromIndex = current.materials.findIndex((item) => item.id === materialId);
    const toIndex = current.materials.findIndex((item) => item.id === targetId);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;

    await persistSnapshot(
      createSnapshot(
        reorderItems(current.materials, fromIndex, toIndex),
        current.categories,
        current.locations,
        current.operation_logs,
        current.projects,
      ),
    );
  }

  async function handleCategoryDelete(category: string) {
    const current = snapshotRef.current;
    const count = current.materials.filter((item) => item.category === category).length;
    if (count > 0) {
      alert(`分类“${category}”下还有 ${count} 条器件，不能删除。请先调整或删除这些器件。`);
      return;
    }

    if (!confirm(`确定删除分类“${category}”吗？`)) return;
    if (selectedCategory === category) setSelectedCategory('全部');
    await saveCategories(current.categories.filter((item) => item !== category));
  }

  async function handleCategoryRename(category: string) {
    const nextName = prompt('修改分类名称', category)?.trim();
    const current = snapshotRef.current;
    if (!nextName || nextName === category) return;
    if (current.categories.includes(nextName)) {
      alert('这个分类名称已经存在。');
      return;
    }

    const now = new Date().toISOString();
    const nextCategories = current.categories.map((item) => (item === category ? nextName : item));
    const nextMaterials = current.materials.map((item) =>
      item.category === category ? { ...item, category: nextName, updated_at: now } : item,
    );
    const nextLogs = [
      {
        id: nextUniqueId(),
        material_id: 0,
        material_name: '分类管理',
        action: '重命名分类',
        detail: `${category} -> ${nextName}`,
        created_at: now,
      },
      ...current.operation_logs,
    ].slice(0, MAX_OPERATION_LOGS);

    if (selectedCategory === category) setSelectedCategory(nextName);
    await persistSnapshot(createSnapshot(nextMaterials, nextCategories, current.locations, nextLogs, current.projects));
  }

  async function handleCategoryGroupRename(groupKey: string) {
    if (!groupKey) {
      alert('“未分组”没有大类名，请直接重命名子类。');
      return;
    }

    const nextName = prompt('修改大类名称', groupKey)?.trim();
    if (!nextName || nextName === groupKey) return;

    const current = snapshotRef.current;
    const spacedPrefix = `${groupKey} /`;
    const tightPrefix = `${groupKey}/`;
    const isInGroup = (category: string) =>
      category === groupKey || category.startsWith(spacedPrefix) || category.startsWith(tightPrefix);
    const renameCategory = (category: string) => {
      if (category === groupKey) return nextName;
      if (category.startsWith(spacedPrefix)) return `${nextName} /${category.slice(spacedPrefix.length)}`;
      if (category.startsWith(tightPrefix)) return `${nextName}/${category.slice(tightPrefix.length)}`;
      return category;
    };

    const nextCategories = current.categories.map(renameCategory);
    if (new Set(nextCategories).size !== nextCategories.length) {
      alert('新的大类名称会与现有分类冲突，请换一个名称。');
      return;
    }

    const now = new Date().toISOString();
    const nextMaterials = current.materials.map((item) =>
      isInGroup(item.category) ? { ...item, category: renameCategory(item.category), updated_at: now } : item,
    );
    const nextLogs = [
      {
        id: nextUniqueId(),
        material_id: 0,
        material_name: '分类管理',
        action: '重命名大类',
        detail: `${groupKey} -> ${nextName}`,
        created_at: now,
      },
      ...current.operation_logs,
    ].slice(0, MAX_OPERATION_LOGS);

    if (selectedCategory !== '全部' && isInGroup(selectedCategory)) {
      setSelectedCategory(renameCategory(selectedCategory));
    }
    await persistSnapshot(createSnapshot(nextMaterials, nextCategories, current.locations, nextLogs, current.projects));
  }

  async function handleLocationDelete(location: string) {
    const current = snapshotRef.current;
    const count = current.materials.filter((item) => item.location === location).length;
    if (count > 0) {
      alert(`位置“${location}”下还有 ${count} 条器件，不能删除。请先调整或删除这些器件。`);
      return false;
    }

    if (!confirm(`确定删除位置“${location}”吗？`)) return false;
    await saveLocations(current.locations.filter((item) => item !== location));
    return true;
  }

  async function handleLocationRename(location: string) {
    const nextName = prompt('修改位置名称', location)?.trim();
    const current = snapshotRef.current;
    if (!nextName || nextName === location) return;
    if (current.locations.includes(nextName)) {
      alert('这个位置名称已经存在。');
      return;
    }

    const now = new Date().toISOString();
    const nextLocations = current.locations.map((item) => (item === location ? nextName : item));
    const nextMaterials = current.materials.map((item) =>
      item.location === location ? { ...item, location: nextName, updated_at: now } : item,
    );
    const nextLogs = [
      {
        id: nextUniqueId(),
        material_id: 0,
        material_name: '位置管理',
        action: '重命名位置',
        detail: `${location} -> ${nextName}`,
        created_at: now,
      },
      ...current.operation_logs,
    ].slice(0, MAX_OPERATION_LOGS);

    await persistSnapshot(createSnapshot(nextMaterials, current.categories, nextLocations, nextLogs, current.projects));
  }

  function openAddModal() {
    const defaultCategory =
      selectedCategory !== '全部' && categories.includes(selectedCategory) ? selectedCategory : categories[0] || '其他';

    setMaterialModal({
      editingMaterial: null,
      initialData: {
        name: '',
        model: '',
        category: defaultCategory,
        package: '',
        parameters: '',
        supplier: '',
        purchase_price: 0,
        purchase_url: '',
        datasheet_url: '',
        photo_url: '',
        project: '',
        description: '',
        quantity: 0,
        low_stock_threshold: 0,
        location: '',
      },
    });
  }

  function openEditModal(material: Material) {
    setMaterialModal({ editingMaterial: material, initialData: toMaterialFormData(material) });
  }

  function openCopyModal(material: Material) {
    setMaterialModal({ editingMaterial: null, initialData: toMaterialFormData(material, 0) });
  }

  function handleExport() {
    const snapshot = snapshotRef.current;
    downloadFile(
      buildExcelHtml(snapshot),
      `warehouse-backup-${new Date().toISOString().slice(0, 10)}.xls`,
      'application/vnd.ms-excel;charset=utf-8',
    );
  }

  async function handleChooseBackupDir() {
    if (!IS_TAURI) {
      alert('只有桌面版才能选择备份目录。');
      return;
    }

    try {
      const { open } = await import('@tauri-apps/api/dialog');
      const selected = await open({ directory: true, multiple: false, title: '选择备份目录' });
      if (!selected || Array.isArray(selected)) return;

      localStorage.setItem(STORAGE_KEYS.backupDir, selected);
      setBackupDir(selected);
      await persistSnapshot(snapshotRef.current, false, false);
      alert(`备份目录已更新为：${selected}`);
    } catch (error) {
      console.error('选择备份目录失败:', error);
      alert('选择备份目录失败，请稍后再试。');
    }
  }

  async function handleResetBackupDir() {
    localStorage.removeItem(STORAGE_KEYS.backupDir);
    setBackupDir('');
    await persistSnapshot(snapshotRef.current, false, false);
    alert('已恢复为默认备份目录。');
  }

  async function handleImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const snapshot = parseImportedBackup(file.name, text);
      if (!snapshot) {
        alert('未识别到可导入的数据文件，请选择系统导出的 Excel 或 JSON 备份。');
        return;
      }

      // Stamp current time so explicit user imports win over older remote OBS backups on next launch.
      await persistSnapshot({ ...snapshot, saved_at: new Date().toISOString() }, true, true);
      setSelectedCategory('全部');
      alert(`导入成功，共恢复 ${snapshot.materials.length} 条物料。`);
    } catch (error) {
      console.error('导入失败:', error);
      alert('导入失败，请确认文件格式正确。');
    } finally {
      event.target.value = '';
    }
  }

  async function handleOrderImport(items: OrderImportCandidate[]) {
    const current = snapshotRef.current;
    const existingKeys = new Set(current.materials.map((item) => `${item.name}|${item.model}`));
    const now = new Date().toISOString();
    const newMaterials: Material[] = [];
    const nextCategories = new Set(current.categories);
    let skippedExists = 0;

    for (const item of items) {
      const key = `${item.name}|${item.model}`;
      if (existingKeys.has(key)) {
        skippedExists += 1;
        continue;
      }
      nextCategories.add(item.category);
      newMaterials.push({
        id: nextUniqueId(),
        name: item.name,
        model: item.model,
        category: item.category,
        package: item.package ?? '',
        parameters: item.parameters || item.spec,
        supplier: item.supplier || item.shops[0] || '',
        purchase_price: item.unitPrice,
        purchase_url: item.urls[0] ?? '',
        datasheet_url: '',
        photo_url: '',
        project: '',
        description: `订单导入：${item.orderSns.join('、')}`.slice(0, 200),
        quantity: item.quantity,
        low_stock_threshold: 0,
        location: '',
        created_at: item.latestDate ? `${item.latestDate}T00:00:00.000Z` : now,
        updated_at: now,
      });
    }

    const importLogs: OperationLog[] = newMaterials.map((material) => ({
      id: nextUniqueId(),
      material_id: material.id,
      material_name: material.name,
      action: '新增',
      detail: '订单导入',
      created_at: now,
    }));
    const nextLogs = [...importLogs, ...current.operation_logs].slice(0, MAX_OPERATION_LOGS);
    const nextMaterials = [...current.materials, ...newMaterials];
    const nextCategoriesList = Array.from(nextCategories);

    await persistSnapshot(
      createSnapshot(nextMaterials, nextCategoriesList, current.locations, nextLogs, current.projects),
    );
    setIsOrderImportOpen(false);
    alert(`已导入 ${newMaterials.length} 项${skippedExists ? `，跳过已存在 ${skippedExists} 项` : ''}。`);
  }

  async function handleUploadCloudBackup() {
    if (!getObsConfig().isConfigured) {
      setIsCloudModalOpen(true);
      return;
    }

    const snapshot = createSnapshot(
      snapshotRef.current.materials,
      snapshotRef.current.categories,
      snapshotRef.current.locations,
      snapshotRef.current.operation_logs,
      snapshotRef.current.projects,
    );

    try {
      setCloudMessage('正在上传 OBS 图片和 JSON 备份...');
      const snapshotWithObsImages = await copySnapshotImagesToObs(snapshot);
      await uploadSnapshotToObs(snapshotWithObsImages);
      await persistSnapshot(snapshotWithObsImages, snapshotWithObsImages !== snapshot, false);
      setCloudMessage(`OBS 图片和 JSON 备份已上传 ${new Date(snapshotWithObsImages.saved_at).toLocaleString()}`);
      setIsOnline(true);
      alert('OBS 图片和 JSON 备份已上传。');
    } catch (error) {
      console.error('上传 OBS 图片和 JSON 备份失败:', error);
      setIsOnline(false);
      setCloudMessage('OBS 备份上传失败，请检查 OBS 配置或 CORS');
      alert('上传失败。请确认 OBS Endpoint、桶名、AK/SK、对象路径和桶 CORS 配置正确。');
    }
  }

  async function handleRestoreCloudBackup() {
    if (!getObsConfig().isConfigured) {
      setIsCloudModalOpen(true);
      return;
    }

    if (!confirm('从 OBS JSON 备份恢复会覆盖当前本地数据，确定继续吗？')) return;

    try {
      const snapshot = await downloadSnapshotFromObs();
      if (!snapshot) {
        alert('OBS 中还没有找到 JSON 备份。');
        return;
      }

      await persistSnapshot(snapshot, true, false);
      setSelectedCategory('全部');
      setCloudMessage(`已从 OBS JSON 恢复 ${snapshot.materials.length} 条物料`);
      setIsOnline(true);
      alert(`恢复成功，共恢复 ${snapshot.materials.length} 条物料。`);
    } catch (error) {
      console.error('恢复 OBS JSON 备份失败:', error);
      setIsOnline(false);
      setCloudMessage('OBS JSON 恢复失败，请检查 OBS 配置或 CORS');
      alert('恢复失败。请确认 OBS 中存在 warehouse-backup.json，并且桶 CORS 允许 GET。');
    }
  }

  async function handleRestorePreviousLocalSnapshot() {
    const snapshot = readPreviousSnapshotFromLocalStorage();
    if (!snapshot || snapshot.materials.length === 0) {
      alert('没有找到可恢复的上次本机快照。请检查另一台电脑或桌面版本地备份。');
      return;
    }

    if (!confirm(`找到上次本机快照，共 ${snapshot.materials.length} 条物料。确定恢复吗？`)) return;

    // Stamp current time so restoring an older local snapshot persists over older OBS backups.
    await persistSnapshot({ ...snapshot, saved_at: new Date().toISOString() }, true, true);
    setSelectedCategory('全部');
    alert(`已恢复上次本机快照，共 ${snapshot.materials.length} 条物料。`);
  }

  function updateViewMode(nextMode: 'card' | 'table') {
    setViewMode(nextMode);
    localStorage.setItem(STORAGE_KEYS.viewMode, nextMode);
  }

  function toggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem(STORAGE_KEYS.theme, nextTheme);
  }

  function chooseCategory(category: string) {
    setSelectedCategory(category);
    setIsSidebarOpen(false);
  }

  function openBackupDrawer() {
    setIsSidebarOpen(false);
    setIsBackupDrawerOpen(true);
  }

  function resetFilters() {
    setSearchQuery('');
    setQuickFilter('all');
    setSelectedCategory('全部');
  }

  const categoryGroups = useMemo(() => groupCategories(categories), [categories]);

  const stats = useMemo(() => {
    let totalQuantity = 0;
    let outOfStockCount = 0;
    let lowStockCount = 0;
    let unsetLocationCount = 0;
    let missingImageCount = 0;
    let missingDatasheetCount = 0;
    let missingPurchaseCount = 0;
    const usedLocations = new Set<string>();
    const categoryCounts: Record<string, number> = {};
    const locationCounts: Record<string, number> = {};

    for (const item of materials) {
      totalQuantity += item.quantity;
      if (item.quantity === 0) outOfStockCount += 1;
      else if (isLowStock(item)) lowStockCount += 1;
      if (!item.location) unsetLocationCount += 1;
      else {
        usedLocations.add(item.location);
        locationCounts[item.location] = (locationCounts[item.location] ?? 0) + 1;
      }
      if (!item.photo_url) missingImageCount += 1;
      if (!item.datasheet_url) missingDatasheetCount += 1;
      if (!item.purchase_url) missingPurchaseCount += 1;
      categoryCounts[item.category] = (categoryCounts[item.category] ?? 0) + 1;
    }

    return {
      totalQuantity,
      outOfStockCount,
      lowStockCount,
      unsetLocationCount,
      missingImageCount,
      missingDatasheetCount,
      missingPurchaseCount,
      usedLocationCount: usedLocations.size,
      categoryCounts,
      locationCounts,
    };
  }, [materials]);

  const inventoryContext = useMemo(() => {
    const lines = [
      `物料条目总数：${materials.length} 条`,
      `库存总数量：${stats.totalQuantity} 个`,
      `缺货（数量为0）：${stats.outOfStockCount} 条；低库存：${stats.lowStockCount} 条`,
      `未设置位置：${stats.unsetLocationCount} 条`,
    ];
    const top = Object.entries(stats.categoryCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([category, count]) => `${subCategoryLabel(category)} ${count} 条`);
    lines.push(`分类数量（前 12）：${top.join('、')}`);
    const empty = materials
      .filter((item) => item.quantity === 0)
      .slice(0, 20)
      .map((item) => item.name);
    if (empty.length) lines.push(`缺货示例：${empty.join('、')}`);
    return lines.join('\n');
  }, [materials, stats]);

  const filteredMaterials = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return materials.filter((item) => {
      if (selectedCategory !== '全部' && item.category !== selectedCategory) return false;
      if (quickFilter === 'attention' && !(item.quantity === 0 || isLowStock(item))) return false;
      if (quickFilter === 'empty' && item.quantity !== 0) return false;
      if (quickFilter === 'unset-location' && item.location) return false;
      if (quickFilter === 'missing-image' && item.photo_url) return false;
      if (quickFilter === 'missing-datasheet' && item.datasheet_url) return false;
      if (quickFilter === 'missing-purchase' && item.purchase_url) return false;

      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        item.model.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        item.package.toLowerCase().includes(query) ||
        item.parameters.toLowerCase().includes(query) ||
        item.supplier.toLowerCase().includes(query) ||
        item.project.toLowerCase().includes(query) ||
        item.location.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query)
      );
    });
  }, [materials, selectedCategory, quickFilter, searchQuery]);

  useEffect(() => {
    setTablePage(1);
    setCardPage(1);
  }, [selectedCategory, quickFilter, searchQuery]);

  const tableTotalPages = Math.max(1, Math.ceil(filteredMaterials.length / TABLE_PAGE_SIZE));
  const tablePageStart = (Math.min(tablePage, tableTotalPages) - 1) * TABLE_PAGE_SIZE;
  const pagedTableMaterials = useMemo(
    () => filteredMaterials.slice(tablePageStart, tablePageStart + TABLE_PAGE_SIZE),
    [filteredMaterials, tablePageStart],
  );

  const cardTotalPages = Math.max(1, Math.ceil(filteredMaterials.length / CARD_PAGE_SIZE));
  const cardPageStart = (Math.min(cardPage, cardTotalPages) - 1) * CARD_PAGE_SIZE;
  const pagedCardMaterials = useMemo(
    () => filteredMaterials.slice(cardPageStart, cardPageStart + CARD_PAGE_SIZE),
    [filteredMaterials, cardPageStart],
  );

  const detailMaterial = useMemo(
    () => (detailMaterialId ? materials.find((item) => item.id === detailMaterialId) ?? null : null),
    [detailMaterialId, materials],
  );

  const detailLogs = useMemo(
    () => (detailMaterial ? operationLogs.filter((log) => log.material_id === detailMaterial.id).slice(0, 5) : []),
    [detailMaterial, operationLogs],
  );

  const hasActiveFilter = Boolean(searchQuery.trim()) || selectedCategory !== '全部' || quickFilter !== 'all';

  return (
    <div className={`app ${theme === 'dark' ? 'dark-theme' : ''}`}>
      <input
        ref={importInputRef}
        type="file"
        accept=".xls,.html,.htm,.json"
        style={{ display: 'none' }}
        onChange={(event) => void handleImportFile(event)}
      />

      <div
        className={`sidebar-scrim ${isSidebarOpen ? 'open' : ''}`}
        onClick={() => setIsSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside className={`sidebar ${isSidebarOpen ? 'open' : ''}`} aria-label="分类与位置导航">
        <div className="sidebar-brand">
          <span className="brand-mark">
            <Icon name="box" size={20} />
          </span>
          <div className="brand-copy">
            <strong>物料仓库</strong>
            <span>COMPONENT LIBRARY</span>
          </div>
          <button
            type="button"
            className="icon-button sidebar-close"
            onClick={() => setIsSidebarOpen(false)}
            aria-label="关闭导航"
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <section className="nav-section">
            <div className="nav-section-head">
              <span className="nav-section-title">分类</span>
              <button
                type="button"
                className="nav-add"
                title="新增分类"
                aria-label="新增分类"
                onClick={() => setSidebarPrompt('category')}
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
            <DndContext
              sensors={sortableSensors}
              collisionDetection={closestCenter}
              onDragEnd={(event) => void handleCategorySortEnd(event)}
            >
              <ul className="nav-list">
                <li
                  className={`nav-item nav-item-all ${selectedCategory === '全部' ? 'active' : ''}`}
                  onClick={() => chooseCategory('全部')}
                  title="查看全部物料"
                >
                  <span className="nav-item-label">全部物料</span>
                  <em className="nav-count">{materials.length}</em>
                </li>
              </ul>
              {categoryGroups.map((group) => {
                const groupKey = group.key || '__ungrouped';
                const collapsed = collapsedGroups[group.key] === true;
                const groupCount = group.items.reduce(
                  (sum, category) => sum + (stats.categoryCounts[category] ?? 0),
                  0,
                );
                return (
                  <div key={groupKey} className="nav-group">
                    <button
                      type="button"
                      className="nav-group-head"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                      }
                      onDoubleClick={(event) => {
                        event.stopPropagation();
                        void handleCategoryGroupRename(group.key);
                      }}
                      aria-expanded={!collapsed}
                      title={
                        group.key ? `${collapsed ? '展开' : '折叠'}分类（双击重命名）` : '折叠分类'
                      }
                    >
                      <Icon
                        name="chevronRight"
                        size={14}
                        className={`nav-group-caret ${collapsed ? '' : 'open'}`}
                      />
                      <span className="nav-group-label">{group.key || '未分组'}</span>
                      <em className="nav-count">{groupCount}</em>
                    </button>
                    <div className={`nav-group-body ${collapsed ? 'collapsed' : ''}`}>
                      <SortableContext items={group.items} strategy={verticalListSortingStrategy}>
                        <ul className="nav-list nav-group-list">
                          {group.items.map((category) => (
                            <SortableSidebarItem
                              key={category}
                              id={category}
                              label={subCategoryLabel(category)}
                              count={stats.categoryCounts[category] ?? 0}
                              isActive={selectedCategory === category}
                              deleteTitle="删除分类"
                              onClick={() => chooseCategory(category)}
                              onRename={() => void handleCategoryRename(category)}
                              onDelete={() => void handleCategoryDelete(category)}
                            />
                          ))}
                        </ul>
                      </SortableContext>
                    </div>
                  </div>
                );
              })}
            </DndContext>
          </section>

          <section className="nav-section">
            <div className="nav-section-head">
              <span className="nav-section-title">存放位置</span>
              <button
                type="button"
                className="nav-add"
                title="新增位置"
                aria-label="新增位置"
                onClick={() => setSidebarPrompt('location')}
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
            <ul className="nav-list">
              <DndContext
                sensors={sortableSensors}
                collisionDetection={closestCenter}
                onDragEnd={(event) => void handleLocationSortEnd(event)}
              >
                <SortableContext items={locations} strategy={verticalListSortingStrategy}>
                  {locations.map((location) => (
                    <SortableSidebarItem
                      key={location}
                      id={location}
                      label={location}
                      count={stats.locationCounts[location] ?? 0}
                      deleteTitle="删除位置"
                      onRename={() => void handleLocationRename(location)}
                      onDelete={() => void handleLocationDelete(location)}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            </ul>
          </section>
        </div>

        <div className="sidebar-footer">
          <button type="button" className="sync-card" onClick={openBackupDrawer} title={cloudMessage}>
            <span className={`sync-card-icon ${isOnline ? 'online' : ''}`}>
              <Icon name="cloud" size={18} />
            </span>
            <span className="sync-card-copy">
              <strong>{isOnline ? '云端备份已连接' : '本地自动保存'}</strong>
              <small>{cloudMessage}</small>
            </span>
            <Icon name="chevronRight" size={16} className="sync-card-chevron" />
          </button>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <button
            type="button"
            className="icon-button mobile-menu"
            onClick={() => setIsSidebarOpen(true)}
            aria-label="打开导航"
          >
            <Icon name="menu" size={20} />
          </button>

          <div className="search-bar">
            <Icon name="search" size={18} className="search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="搜索名称、型号、封装、参数或位置…"
              aria-label="搜索物料"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  if (searchQuery) setSearchQuery('');
                  event.currentTarget.blur();
                }
              }}
            />
            {searchQuery ? (
              <button
                type="button"
                className="search-clear"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                title="清除搜索"
                aria-label="清除搜索"
              >
                <Icon name="x" size={14} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className={`status-pill ${isOnline ? 'is-online' : ''}`}
              onClick={openBackupDrawer}
              title={cloudMessage}
            >
              <span className={`status-dot ${isOnline ? '' : 'offline'}`} />
              <span>{isOnline ? '云端同步' : '本地模式'}</span>
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={toggleTheme}
              title={theme === 'dark' ? '切换到日间模式' : '切换到夜间模式'}
              aria-label={theme === 'dark' ? '切换到日间模式' : '切换到夜间模式'}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
            </button>
            <button type="button" className="primary-button" onClick={openAddModal}>
              <Icon name="plus" size={18} />
              <span>新增物料</span>
            </button>
          </div>
        </header>

        <div className="page-content">
          <section className="page-heading">
            <div>
              <span className="eyebrow">INVENTORY WORKSPACE</span>
              <h1>{selectedCategory === '全部' ? '库存总览' : selectedCategory}</h1>
              <p>
                共 {materials.length} 条物料，当前显示 {filteredMaterials.length} 条
              </p>
            </div>
            <div className="heading-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => importInputRef.current?.click()}
                title="从 Excel 或 JSON 备份导入"
              >
                <Icon name="upload" size={16} />
                <span>导入</span>
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setIsOrderImportOpen(true)}
                title="导入淘宝 / 拼多多订单，自动筛选器件入库"
              >
                <Icon name="rows" size={16} />
                <span>导入订单</span>
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={handleExport}
                title="导出为 Excel 文件"
              >
                <Icon name="download" size={16} />
                <span>导出 Excel</span>
              </button>
            </div>
          </section>

          <section className="overview-grid" aria-label="库存概览">
            <div className="metric-card primary-metric">
              <div className="metric-top">
                <span className="metric-label">物料条目</span>
                <span className="metric-icon">
                  <Icon name="box" size={18} />
                </span>
              </div>
              <strong>{materials.length}</strong>
              <small>当前筛选显示 {filteredMaterials.length} 条</small>
            </div>
            <div className="metric-card quantity-metric">
              <div className="metric-top">
                <span className="metric-label">库存总数</span>
                <span className="metric-icon">
                  <Icon name="layers" size={18} />
                </span>
              </div>
              <strong>{stats.totalQuantity}</strong>
              <small>所有物料数量合计</small>
            </div>
            <div className="metric-card warning-metric">
              <div className="metric-top">
                <span className="metric-label">需要关注</span>
                <span className="metric-icon">
                  <Icon name="alert" size={18} />
                </span>
              </div>
              <strong>{stats.lowStockCount + stats.outOfStockCount}</strong>
              <small>
                {stats.outOfStockCount} 个缺货，{stats.lowStockCount} 个低库存
              </small>
            </div>
            <div className="metric-card location-metric">
              <div className="metric-top">
                <span className="metric-label">已用位置</span>
                <span className="metric-icon">
                  <Icon name="pin" size={18} />
                </span>
              </div>
              <strong>{stats.usedLocationCount}</strong>
              <small>共维护 {locations.length} 个存放位置</small>
            </div>
          </section>

          <main className="content">
            <div className="toolbar">
              <div className="toolbar-title">
                <h2>库存清单</h2>
                <span>{filteredMaterials.length} 条</span>
              </div>
              <div className="toolbar-actions">
                <div className="segmented-control" role="group" aria-label="切换视图">
                  <button
                    type="button"
                    className={viewMode === 'card' ? 'active' : ''}
                    onClick={() => updateViewMode('card')}
                    aria-pressed={viewMode === 'card'}
                  >
                    <Icon name="grid" size={15} />
                    <span>卡片</span>
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'table' ? 'active' : ''}
                    onClick={() => updateViewMode('table')}
                    aria-pressed={viewMode === 'table'}
                  >
                    <Icon name="rows" size={15} />
                    <span>表格</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="quick-filters" role="group" aria-label="快速筛选">
              <button
                type="button"
                className={quickFilter === 'all' ? 'active' : ''}
                onClick={() => setQuickFilter('all')}
                aria-pressed={quickFilter === 'all'}
              >
                全部
              </button>
              <button
                type="button"
                className={quickFilter === 'attention' ? 'active' : ''}
                onClick={() => setQuickFilter('attention')}
                aria-pressed={quickFilter === 'attention'}
              >
                需关注 {stats.lowStockCount + stats.outOfStockCount}
              </button>
              <button
                type="button"
                className={quickFilter === 'empty' ? 'active' : ''}
                onClick={() => setQuickFilter('empty')}
                aria-pressed={quickFilter === 'empty'}
              >
                缺货 {stats.outOfStockCount}
              </button>
              <button
                type="button"
                className={quickFilter === 'unset-location' ? 'active' : ''}
                onClick={() => setQuickFilter('unset-location')}
                aria-pressed={quickFilter === 'unset-location'}
              >
                未设位置 {stats.unsetLocationCount}
              </button>
              <button
                type="button"
                className={quickFilter === 'missing-image' ? 'active' : ''}
                onClick={() => setQuickFilter('missing-image')}
                aria-pressed={quickFilter === 'missing-image'}
              >
                无图 {stats.missingImageCount}
              </button>
              <button
                type="button"
                className={quickFilter === 'missing-datasheet' ? 'active' : ''}
                onClick={() => setQuickFilter('missing-datasheet')}
                aria-pressed={quickFilter === 'missing-datasheet'}
              >
                无规格书 {stats.missingDatasheetCount}
              </button>
              <button
                type="button"
                className={quickFilter === 'missing-purchase' ? 'active' : ''}
                onClick={() => setQuickFilter('missing-purchase')}
                aria-pressed={quickFilter === 'missing-purchase'}
              >
                无购买链接 {stats.missingPurchaseCount}
              </button>
              {hasActiveFilter ? (
                <button type="button" className="quick-filter-clear" onClick={resetFilters}>
                  <Icon name="refresh" size={14} />
                  清除筛选
                </button>
              ) : null}
            </div>

            {isLoading ? (
              <div className="empty-state">
                <span className="empty-state-icon">
                  <Icon name="box" size={22} />
                </span>
                <h3>正在加载库存…</h3>
              </div>
            ) : filteredMaterials.length === 0 ? (
              <div className="empty-state">
                <span className="empty-state-icon">
                  <Icon name={hasActiveFilter ? 'search' : 'box'} size={22} />
                </span>
                <h3>{hasActiveFilter ? '没有匹配的物料' : '还没有物料'}</h3>
                <p>
                  {hasActiveFilter
                    ? '试试换个关键词，或清除当前筛选条件。'
                    : '先添加一条常用器件，之后就能快速搜索和补货。'}
                </p>
                {hasActiveFilter ? (
                  <button type="button" className="primary-button" onClick={resetFilters}>
                    清除筛选
                  </button>
                ) : (
                  <button type="button" className="primary-button" onClick={openAddModal}>
                    <Icon name="plus" size={17} />
                    新增第一条物料
                  </button>
                )}
              </div>
            ) : viewMode === 'table' ? (
              <div className="material-table-wrap">
                <table className="material-table">
                  <thead>
                    <tr>
                      <th>物料</th>
                      <th>型号 / 封装</th>
                      <th>参数</th>
                      <th>分类</th>
                      <th>位置</th>
                      <th>项目</th>
                      <th>单价</th>
                      <th>库存</th>
                      <th>资料</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedTableMaterials.map((material, localIndex) => {
                        const visibleIndex = tablePageStart + localIndex;
                        return (
                          <tr
                        key={material.id}
                        className={
                          material.quantity === 0 ? 'is-empty' : isLowStock(material) ? 'is-low' : ''
                        }
                        onDoubleClick={(event) => {
                          if (isInteractiveElement(event.target)) return;
                          openEditModal(material);
                        }}
                      >
                        <td>
                          <div className="table-profile">
                            {material.photo_url ? (
                              <button
                                type="button"
                                className="image-thumb-button"
                                onClick={() => setPreviewImageUrl(material.photo_url)}
                                title="查看器件图片"
                              >
                                <MaterialImage
                                  src={material.photo_url}
                                  alt={material.name}
                                  className="material-thumb small"
                                  fallbackText="无"
                                />
                              </button>
                            ) : (
                              <span className="image-placeholder small">无</span>
                            )}
                            <div className="table-profile-copy">
                              <button
                                type="button"
                                className="table-name-button"
                                onClick={() => setDetailMaterialId(material.id)}
                                title="查看物料详情"
                              >
                                {material.name}
                              </button>
                              {material.quantity === 0 || isLowStock(material) ? (
                                <div className="table-badges">
                                  {material.quantity === 0 ? (
                                    <span className="stock-badge danger">缺货</span>
                                  ) : null}
                                  {isLowStock(material) ? (
                                    <span className="stock-badge warning">低库存</span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="table-stack">
                            <code>{material.model || '-'}</code>
                            {material.package ? <span>{material.package}</span> : null}
                          </div>
                        </td>
                        <td className="table-params" title={material.parameters}>
                          {material.parameters || '-'}
                        </td>
                        <td>
                          <select
                            value={material.category}
                            aria-label={`${material.name} 的分类`}
                            onChange={(event) =>
                              void updateMaterialField(material, 'category', event.target.value)
                            }
                          >
                            {categoryGroups.map((group) => (
                              <optgroup key={group.key || '__ungrouped'} label={group.key || '未分组'}>
                                {group.items.map((category) => (
                                  <option key={category} value={category}>
                                    {subCategoryLabel(category)}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            value={material.location}
                            aria-label={`${material.name} 的位置`}
                            onChange={(event) =>
                              void updateMaterialField(material, 'location', event.target.value)
                            }
                          >
                            <option value="">未设置</option>
                            {locations.map((location) => (
                              <option key={location} value={location}>
                                {location}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            value={material.project}
                            aria-label={`${material.name} 的项目`}
                            onChange={(event) =>
                              void updateMaterialField(material, 'project', event.target.value)
                            }
                          >
                            <option value="">未关联</option>
                            {projects.map((project) => (
                              <option key={project} value={project}>
                                {project}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="table-number">
                          {material.purchase_price > 0 ? formatPrice(material.purchase_price) : '-'}
                        </td>
                        <td>
                          <div className="table-stock">
                            <button
                              type="button"
                              className={`quantity-pill ${
                                material.quantity === 0 ? 'is-zero' : isLowStock(material) ? 'is-low' : ''
                              }`}
                              onClick={() => setStockModal({ material, mode: 'set' })}
                              title="盘点库存"
                            >
                              {material.quantity}
                            </button>
                            <span className="threshold-label">预警 {material.low_stock_threshold}</span>
                          </div>
                        </td>
                        <td>
                          <div className="link-actions">
                            {material.purchase_url ? (
                              <button
                                type="button"
                                className="link-action"
                                onClick={() => void openExternalUrl(material.purchase_url)}
                              >
                                <Icon name="external" size={13} />
                                购买
                              </button>
                            ) : null}
                            {material.datasheet_url ? (
                              <button
                                type="button"
                                className="link-action"
                                onClick={() => void openExternalUrl(material.datasheet_url)}
                              >
                                <Icon name="external" size={13} />
                                规格书
                              </button>
                            ) : null}
                            {!material.purchase_url && !material.datasheet_url ? (
                              <span className="table-placeholder">-</span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => setStockModal({ material, mode: 'in' })}
                              title="入库"
                              aria-label={`入库：${material.name}`}
                            >
                              <Icon name="plus" size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => setStockModal({ material, mode: 'out' })}
                              title="出库"
                              aria-label={`出库：${material.name}`}
                            >
                              <Icon name="minus" size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => openEditModal(material)}
                              title="编辑"
                              aria-label={`编辑：${material.name}`}
                            >
                              <Icon name="edit" size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => openCopyModal(material)}
                              title="复制"
                              aria-label={`复制：${material.name}`}
                            >
                              <Icon name="copy" size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => void moveMaterialByStep(material.id, 'up')}
                              disabled={visibleIndex === 0}
                              title="上移"
                              aria-label={`上移：${material.name}`}
                            >
                              <Icon name="arrowUp" size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => void moveMaterialByStep(material.id, 'down')}
                              disabled={visibleIndex === filteredMaterials.length - 1}
                              title="下移"
                              aria-label={`下移：${material.name}`}
                            >
                              <Icon name="arrowDown" size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-button table-icon-button danger-icon"
                              onClick={() => void deleteMaterial(material.id)}
                              title="删除"
                              aria-label={`删除：${material.name}`}
                            >
                              <Icon name="trash" size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                        );
                      })}
                  </tbody>
                </table>
                {tableTotalPages > 1 ? (
                  <div className="table-pagination">
                    <button
                      type="button"
                      className="secondary-button pagination-btn"
                      onClick={() => setTablePage((page) => Math.max(1, page - 1))}
                      disabled={tablePage <= 1}
                    >
                      上一页
                    </button>
                    <span className="pagination-info">
                      第 {Math.min(tablePage, tableTotalPages)} / {tableTotalPages} 页 · 共{' '}
                      {filteredMaterials.length} 条
                    </span>
                    <button
                      type="button"
                      className="secondary-button pagination-btn"
                      onClick={() => setTablePage((page) => Math.min(tableTotalPages, page + 1))}
                      disabled={tablePage >= tableTotalPages}
                    >
                      下一页
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="material-list">
                {pagedCardMaterials.map((material, cardIndex) => {
                    const visibleIndex = cardPageStart + cardIndex;
                    return (
                  <div
                    key={material.id}
                    className={`material-item ${
                      material.quantity === 0 ? 'is-empty' : isLowStock(material) ? 'is-low' : ''
                    }`}
                    onDoubleClick={(event) => {
                      if (isInteractiveElement(event.target)) return;
                      openEditModal(material);
                    }}
                  >
                    <div className="material-photo">
                      {material.photo_url ? (
                        <button
                          type="button"
                          className="image-thumb-button"
                          onClick={() => setPreviewImageUrl(material.photo_url)}
                          title="查看器件图片"
                        >
                          <MaterialImage
                            src={material.photo_url}
                            alt={material.name}
                            className="material-thumb"
                          />
                        </button>
                      ) : (
                        <span className="image-placeholder">无图</span>
                      )}
                    </div>

                    <div className="material-info">
                      <div className="material-title-row">
                        <h4 title={material.name}>{material.name}</h4>
                        {material.quantity === 0 ? (
                          <span className="stock-badge danger">缺货</span>
                        ) : null}
                        {isLowStock(material) ? (
                          <span className="stock-badge warning">低库存</span>
                        ) : null}
                      </div>

                      <div className="meta">
                        <p>
                          <span>型号</span>
                          <code>{material.model || '-'}</code>
                        </p>
                        {material.package ? (
                          <p>
                            <span>封装</span>
                            <code>{material.package}</code>
                          </p>
                        ) : null}
                        {material.parameters ? (
                          <p>
                            <span>参数</span>
                            <code>{material.parameters}</code>
                          </p>
                        ) : null}
                        {material.supplier ? (
                          <p>
                            <span>供应商</span>
                            <strong>{material.supplier}</strong>
                          </p>
                        ) : null}
                        {material.purchase_price > 0 ? (
                          <p>
                            <span>价格</span>
                            <code>{formatPrice(material.purchase_price)}</code>
                          </p>
                        ) : null}
                        <div className="meta-controls-row">
                          <label className="meta-field">
                            <span>分类</span>
                            <select
                              value={material.category}
                              aria-label={`${material.name} 的分类`}
                              onChange={(event) =>
                                void updateMaterialField(material, 'category', event.target.value)
                              }
                            >
                              {categoryGroups.map((group) => (
                                <optgroup key={group.key || '__ungrouped'} label={group.key || '未分组'}>
                                  {group.items.map((category) => (
                                    <option key={category} value={category}>
                                      {subCategoryLabel(category)}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </label>
                          <label className="meta-field">
                            <span>位置</span>
                            <select
                              value={material.location}
                              aria-label={`${material.name} 的位置`}
                              onChange={(event) =>
                                void updateMaterialField(material, 'location', event.target.value)
                              }
                            >
                              <option value="">未设置</option>
                              {locations.map((location) => (
                                <option key={location} value={location}>
                                  {location}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="meta-field">
                            <span>项目</span>
                            <select
                              value={material.project}
                              aria-label={`${material.name} 的项目`}
                              onChange={(event) =>
                                void updateMaterialField(material, 'project', event.target.value)
                              }
                            >
                              <option value="">未关联</option>
                              {projects.map((project) => (
                                <option key={project} value={project}>
                                  {project}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>

                      {material.purchase_url || material.datasheet_url ? (
                        <div className="material-links">
                          {material.purchase_url ? (
                            <button
                              type="button"
                              className="link-action"
                              onClick={() => void openExternalUrl(material.purchase_url)}
                            >
                              <Icon name="external" size={13} />
                              购买链接
                            </button>
                          ) : null}
                          {material.datasheet_url ? (
                            <button
                              type="button"
                              className="link-action"
                              onClick={() => void openExternalUrl(material.datasheet_url)}
                            >
                              <Icon name="external" size={13} />
                              规格书
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="material-stock">
                      <div className="stock-readout">
                        <span
                          className={`stock-count ${
                            material.quantity === 0 ? 'is-zero' : isLowStock(material) ? 'is-low' : ''
                          }`}
                        >
                          {material.quantity}
                        </span>
                        <span className="stock-meta">
                          <span className="stock-label">库存</span>
                          <span className="stock-threshold">预警 {material.low_stock_threshold}</span>
                        </span>
                      </div>
                      <div className="stock-actions">
                        <button
                          type="button"
                          onClick={() => void updateQuantity(material.id, -1)}
                          disabled={material.quantity === 0}
                          title="减少 1"
                          aria-label={`${material.name} 减少 1`}
                        >
                          −1
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateQuantity(material.id, 1)}
                          title="增加 1"
                          aria-label={`${material.name} 增加 1`}
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() => setStockModal({ material, mode: 'set' })}
                          title="盘点库存"
                        >
                          盘点
                        </button>
                      </div>
                    </div>

                    <div className="material-actions">
                      <div className="material-actions-row">
                        <button
                          type="button"
                          className="action-btn action-btn-primary"
                          onClick={() => setDetailMaterialId(material.id)}
                        >
                          <Icon name="eye" size={15} />
                          详情
                        </button>
                        <button
                          type="button"
                          className="action-btn"
                          onClick={() => openEditModal(material)}
                        >
                          <Icon name="edit" size={15} />
                          编辑
                        </button>
                      </div>
                      <MaterialMenu
                        canMoveUp={visibleIndex > 0}
                        canMoveDown={visibleIndex < filteredMaterials.length - 1}
                        onCopy={() => openCopyModal(material)}
                        onMoveUp={() => void moveMaterialByStep(material.id, 'up')}
                        onMoveDown={() => void moveMaterialByStep(material.id, 'down')}
                        onDelete={() => void deleteMaterial(material.id)}
                      />
                    </div>
                  </div>
                    );
                  })}

                {cardTotalPages > 1 ? (
                  <div className="table-pagination">
                    <button
                      type="button"
                      className="secondary-button pagination-btn"
                      onClick={() => setCardPage((page) => Math.max(1, page - 1))}
                      disabled={cardPage <= 1}
                    >
                      上一页
                    </button>
                    <span className="pagination-info">
                      第 {Math.min(cardPage, cardTotalPages)} / {cardTotalPages} 页 · 共{' '}
                      {filteredMaterials.length} 条
                    </span>
                    <button
                      type="button"
                      className="secondary-button pagination-btn"
                      onClick={() => setCardPage((page) => Math.min(cardTotalPages, page + 1))}
                      disabled={cardPage >= cardTotalPages}
                    >
                      下一页
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </main>

          <section className="activity-panel">
            <div className="activity-header">
              <div className="activity-heading">
                <span className="activity-icon">
                  <Icon name="clock" size={17} />
                </span>
                <div>
                  <strong>最近操作</strong>
                  <span>自动记录库存变动</span>
                </div>
              </div>
              <span className="activity-total">保留 {operationLogs.length} 条</span>
            </div>
            {operationLogs.length === 0 ? (
              <p className="activity-empty">还没有操作记录。</p>
            ) : (
              <ul className="activity-list">
                {operationLogs.slice(0, 8).map((log) => (
                  <li key={log.id}>
                    <span>{log.action}</span>
                    <div>
                      <strong>{log.material_name}</strong>
                      <p>{log.detail}</p>
                    </div>
                    <time>{new Date(log.created_at).toLocaleString()}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {detailMaterial ? (
        <MaterialDetailModal
          material={detailMaterial}
          logs={detailLogs}
          onClose={() => setDetailMaterialId(null)}
          onPreviewImage={(url) => setPreviewImageUrl(url)}
          onUpdateQuantity={(id, delta) => void updateQuantity(id, delta)}
          onOpenStockModal={(material, mode) => setStockModal({ material, mode })}
          onEdit={openEditModal}
        />
      ) : null}

      {previewImageUrl ? (
        <ImagePreviewModal url={previewImageUrl} onClose={() => setPreviewImageUrl('')} />
      ) : null}

      {materialModal ? (
        <MaterialFormModal
          editingMaterial={materialModal.editingMaterial}
          initialData={materialModal.initialData}
          categories={categories}
          locations={locations}
          projects={projects}
          materials={materials}
          onClose={() => setMaterialModal(null)}
          onSave={async (data, editingId) => {
            await saveMaterial(editingId !== null ? { ...data, id: editingId } : data);
          }}
          onAddLocation={async (name) => {
            await saveLocations([...snapshotRef.current.locations, name]);
          }}
          onDeleteLocation={handleLocationDelete}
          onAddProject={async (name) => {
            await saveProjects([...snapshotRef.current.projects, name]);
          }}
          onNeedCloudSetup={() => setIsCloudModalOpen(true)}
        />
      ) : null}

      {stockModal ? (
        <StockModal
          material={stockModal.material}
          mode={stockModal.mode}
          onClose={() => setStockModal(null)}
          onSubmit={handleStockSubmit}
        />
      ) : null}

      {isCloudModalOpen ? (
        <CloudSetupModal
          onClose={() => setIsCloudModalOpen(false)}
          onSaved={() => {
            setCloudMessage('OBS JSON 备份已配置');
            setIsCloudModalOpen(false);
            void syncLatestObsState();
          }}
          onCleared={() => {
            setCloudMessage('未配置 OBS 云端备份');
            setIsOnline(false);
            setIsCloudModalOpen(false);
          }}
          onCheckStatus={(online) => setIsOnline(online)}
        />
      ) : null}

      {isAiModalOpen ? (
        <AiSetupModal
          onClose={() => setIsAiModalOpen(false)}
          onSaved={() => setIsAiModalOpen(false)}
          onCleared={() => setIsAiModalOpen(false)}
        />
      ) : null}

      {isChatOpen ? (
        <ChatPanel
          inventoryContext={inventoryContext}
          onClose={() => setIsChatOpen(false)}
          onNeedSetup={() => {
            setIsChatOpen(false);
            setIsAiModalOpen(true);
          }}
        />
      ) : null}

      <button
        type="button"
        className="chat-fab"
        onClick={() => setIsChatOpen(true)}
        title="打开 AI 助手"
        aria-label="打开 AI 助手"
      >
        <Icon name="chat" size={22} />
      </button>

      {isOrderImportOpen ? (
        <OrderImportModal
          materials={materials}
          categories={categories}
          onClose={() => setIsOrderImportOpen(false)}
          onImport={(items) => handleOrderImport(items)}
        />
      ) : null}

      {sidebarPrompt === 'category' ? (
        <NamePromptModal
          title="新增分类"
          label="分类名称 *"
          placeholder="例如：模块 / 电源模块"
          existingValues={categories}
          duplicateMessage="这个分类已经存在。"
          onClose={() => setSidebarPrompt(null)}
          onSubmit={(value) => {
            setSidebarPrompt(null);
            void saveCategories([...snapshotRef.current.categories, value]);
          }}
        />
      ) : null}

      {sidebarPrompt === 'location' ? (
        <NamePromptModal
          title="新增位置"
          label="位置名称 *"
          placeholder="例如：盒子 C-3"
          existingValues={locations}
          duplicateMessage="这个位置已经存在。"
          onClose={() => setSidebarPrompt(null)}
          onSubmit={(value) => {
            setSidebarPrompt(null);
            void saveLocations([...snapshotRef.current.locations, value]);
          }}
        />
      ) : null}

      {isBackupDrawerOpen ? (
        <>
          <div
            className="drawer-scrim"
            onClick={() => setIsBackupDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="backup-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-drawer-title"
          >
            <div className="drawer-head">
              <div>
                <span className="eyebrow">BACKUP & SYNC</span>
                <h2 id="backup-drawer-title">备份与同步</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setIsBackupDrawerOpen(false)}
                aria-label="关闭备份设置"
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <div className="drawer-body">
              <section className="drawer-card">
                <div className="drawer-card-head">
                  <span className="drawer-card-icon">
                    <Icon name="hardDrive" size={18} />
                  </span>
                  <div className="drawer-card-copy">
                    <strong>本地备份</strong>
                    <p>自动写入 Excel 和 JSON 文件</p>
                  </div>
                </div>
                <dl className="status-list">
                  <div>
                    <dt>状态</dt>
                    <dd>{backupMessage}</dd>
                  </div>
                  <div>
                    <dt>目录</dt>
                    <dd>{backupDir || '默认应用数据目录'}</dd>
                  </div>
                  <div>
                    <dt>文件</dt>
                    <dd>
                      <code
                        className="path-code"
                        title={backupPath || '桌面版会自动把 Excel 和 JSON 备份写到本机。'}
                      >
                        {backupPath || '桌面版会自动把 Excel 和 JSON 备份写到本机。'}
                      </code>
                    </dd>
                  </div>
                </dl>
                <div className="drawer-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void handleChooseBackupDir()}
                  >
                    <Icon name="folder" size={15} />
                    修改位置
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void handleRestorePreviousLocalSnapshot()}
                  >
                    <Icon name="refresh" size={15} />
                    恢复上次快照
                  </button>
                  {backupDir ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void handleResetBackupDir()}
                    >
                      <Icon name="settings" size={15} />
                      恢复默认位置
                    </button>
                  ) : null}
                </div>
              </section>

              <section className="drawer-card">
                <div className="drawer-card-head">
                  <span className="drawer-card-icon primary">
                    <Icon name="cloud" size={18} />
                  </span>
                  <div className="drawer-card-copy">
                    <strong>OBS 云端备份</strong>
                    <p>跨设备同步物料与图片</p>
                  </div>
                  <span className={`drawer-status-tag ${isOnline ? 'online' : ''}`}>
                    {isOnline ? '已连接' : '未连接'}
                  </span>
                </div>
                <dl className="status-list">
                  <div>
                    <dt>状态</dt>
                    <dd>{cloudMessage}</dd>
                  </div>
                  <div>
                    <dt>配置</dt>
                    <dd>{getObsConfig().isConfigured ? 'OBS 配置已填写' : '尚未填写 OBS 配置'}</dd>
                  </div>
                </dl>
                <div className="drawer-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      setIsBackupDrawerOpen(false);
                      setIsCloudModalOpen(true);
                    }}
                  >
                    <Icon name="settings" size={15} />
                    云端设置
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      setIsBackupDrawerOpen(false);
                      setIsAiModalOpen(true);
                    }}
                    title="配置 AI 识别（API Key / 地址 / 模型）"
                  >
                    <Icon name="settings" size={15} />
                    AI 设置
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void handleUploadCloudBackup()}
                  >
                    <Icon name="upload" size={15} />
                    上传云端
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void handleRestoreCloudBackup()}
                  >
                    <Icon name="download" size={15} />
                    从云端恢复
                  </button>
                </div>
              </section>

              <div className="drawer-tip">
                所有修改会先写入本机缓存，再按需同步到云端。建议定期点击“导出 Excel”留一份离线备份。
              </div>
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}

export default App;
