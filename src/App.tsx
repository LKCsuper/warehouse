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
  isActive?: boolean;
  deleteTitle: string;
  onClick?: () => void;
  onRename: () => void;
  onDelete: () => void;
}

function SortableSidebarItem({
  id,
  label,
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
      className={`${isActive ? 'active' : ''} ${isDragging ? 'dragging' : ''}`}
      onClick={onClick}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onRename();
      }}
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
      <span>{label}</span>
      <button
        type="button"
        className="delete-btn"
        title={deleteTitle}
        onClick={(event) => {
          event.stopPropagation();
          onDelete();
        }}
      >
        ×
      </button>
    </li>
  );
}

interface MaterialModalState {
  editingMaterial: Material | null;
  initialData: MaterialFormData;
}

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
  const [isCategorySectionOpen, setIsCategorySectionOpen] = useState(true);
  const [isLocationSectionOpen, setIsLocationSectionOpen] = useState(true);
  const [backupMessage, setBackupMessage] = useState('本地备份待创建');
  const [backupPath, setBackupPath] = useState('');
  const [backupDir, setBackupDir] = useState(() => localStorage.getItem(STORAGE_KEYS.backupDir) || '');
  const [cloudMessage, setCloudMessage] = useState(() =>
    getObsConfig().isConfigured ? 'OBS JSON 备份已配置' : '未配置 OBS 云端备份',
  );
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'card' | 'table'>(() =>
    localStorage.getItem(STORAGE_KEYS.viewMode) === 'table' ? 'table' : 'card',
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light',
  );
  const [stockModal, setStockModal] = useState<{ material: Material; mode: StockMode } | null>(null);
  const [detailMaterialId, setDetailMaterialId] = useState<number | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState('');

  const importInputRef = useRef<HTMLInputElement | null>(null);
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

    for (const item of materials) {
      totalQuantity += item.quantity;
      if (item.quantity === 0) outOfStockCount += 1;
      else if (isLowStock(item)) lowStockCount += 1;
      if (!item.location) unsetLocationCount += 1;
      else usedLocations.add(item.location);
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
    };
  }, [materials]);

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

  const detailMaterial = useMemo(
    () => (detailMaterialId ? materials.find((item) => item.id === detailMaterialId) ?? null : null),
    [detailMaterialId, materials],
  );

  const detailLogs = useMemo(
    () => (detailMaterial ? operationLogs.filter((log) => log.material_id === detailMaterial.id).slice(0, 5) : []),
    [detailMaterial, operationLogs],
  );

  return (
    <div className={`app ${theme === 'dark' ? 'dark-theme' : ''}`}>
      <input
        ref={importInputRef}
        type="file"
        accept=".xls,.html,.htm,.json"
        style={{ display: 'none' }}
        onChange={(event) => void handleImportFile(event)}
      />

      <header className="header">
        <div className="header-title">
          <span className="eyebrow">Inventory Workspace</span>
          <h1>物料仓库</h1>
          <p>查找、补货、备份和维护库存，都在一个清晰的工作台里完成。</p>
        </div>
        <div className="header-actions">
          <div className="search-bar">
            <input
              type="text"
              placeholder="搜索名称、型号、分类或位置"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>
          <div className="sync-status">
            <span className={`sync-dot ${isOnline ? '' : 'offline'}`}></span>
            {isOnline ? '云端同步' : '本地模式'}
          </div>
          <button type="button" className="theme-toggle" onClick={toggleTheme}>
            {theme === 'dark' ? '日间' : '夜间'}
          </button>
        </div>
      </header>

      <section className="overview-grid" aria-label="库存概览">
        <div className="metric-card primary-metric">
          <span>物料条目</span>
          <strong>{materials.length}</strong>
          <small>当前筛选显示 {filteredMaterials.length} 条</small>
        </div>
        <div className="metric-card">
          <span>库存总数</span>
          <strong>{stats.totalQuantity}</strong>
          <small>所有物料数量合计</small>
        </div>
        <div className="metric-card warning-metric">
          <span>需要关注</span>
          <strong>{stats.lowStockCount + stats.outOfStockCount}</strong>
          <small>{stats.outOfStockCount} 个缺货，{stats.lowStockCount} 个低库存</small>
        </div>
        <div className="metric-card">
          <span>已用位置</span>
          <strong>{stats.usedLocationCount}</strong>
          <small>共维护 {locations.length} 个位置</small>
        </div>
      </section>

      <div className="backup-banner">
        <div className="backup-info">
          <strong>自动备份已开启</strong>
          <span>{backupMessage}</span>
          <span>{cloudMessage}</span>
          <span>{backupDir ? `当前目录：${backupDir}` : '当前目录：默认应用数据目录'}</span>
        </div>
        <code>{backupPath || '桌面版会自动把 Excel 和 JSON 备份写到本机。'}</code>
        <div className="backup-actions">
          <button className="secondary-inline" onClick={() => void handleChooseBackupDir()}>
            修改备份位置
          </button>
          <button className="secondary-inline" onClick={() => setIsCloudModalOpen(true)}>
            云端设置
          </button>
          <button className="secondary-inline" onClick={() => void handleUploadCloudBackup()}>
            上传云端
          </button>
          <button className="secondary-inline" onClick={() => void handleRestoreCloudBackup()}>
            从云端恢复
          </button>
          <button className="secondary-inline" onClick={() => void handleRestorePreviousLocalSnapshot()}>
            恢复上次本机快照
          </button>
          {backupDir ? (
            <button className="secondary-inline" onClick={() => void handleResetBackupDir()}>
              恢复默认位置
            </button>
          ) : null}
        </div>
      </div>

      <div className="main-content">
        <aside className="sidebar">
          <button
            type="button"
            className="sidebar-toggle"
            onClick={() => setIsCategorySectionOpen((value) => !value)}
          >
            <span>分类</span>
            <span>{isCategorySectionOpen ? '−' : '+'}</span>
          </button>
          {isCategorySectionOpen ? (
            <>
              <ul className="category-list">
                <li
                  className={selectedCategory === '全部' ? 'active' : ''}
                  onClick={() => setSelectedCategory('全部')}
                >
                  <span>全部 ({materials.length})</span>
                </li>
                <DndContext
                  sensors={sortableSensors}
                  collisionDetection={closestCenter}
                  onDragEnd={(event) => void handleCategorySortEnd(event)}
                >
                  <SortableContext items={categories} strategy={verticalListSortingStrategy}>
                    {categories.map((category) => (
                      <SortableSidebarItem
                        key={category}
                        id={category}
                        label={`${category} (${stats.categoryCounts[category] ?? 0})`}
                        isActive={selectedCategory === category}
                        deleteTitle="删除分类"
                        onClick={() => setSelectedCategory(category)}
                        onRename={() => void handleCategoryRename(category)}
                        onDelete={() => void handleCategoryDelete(category)}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
              </ul>
              <button className="add-category-btn" onClick={() => setSidebarPrompt('category')}>
                + 新增分类
              </button>
            </>
          ) : null}

          <div className="sidebar-section">
            <button
              type="button"
              className="sidebar-toggle"
              onClick={() => setIsLocationSectionOpen((value) => !value)}
            >
              <span>位置</span>
              <span>{isLocationSectionOpen ? '−' : '+'}</span>
            </button>
            {isLocationSectionOpen ? (
              <>
                <ul className="category-list">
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
                          deleteTitle="删除位置"
                          onRename={() => void handleLocationRename(location)}
                          onDelete={() => void handleLocationDelete(location)}
                        />
                      ))}
                    </SortableContext>
                  </DndContext>
                </ul>
                <button className="add-category-btn" onClick={() => setSidebarPrompt('location')}>
                  + 新增位置
                </button>
              </>
            ) : null}
          </div>
        </aside>

        <main className="content">
          <div className="toolbar">
            <div>
              <strong>{selectedCategory === '全部' ? '全部物料' : selectedCategory}</strong>
              <span>共 {filteredMaterials.length} 条物料</span>
            </div>
            <div className="toolbar-actions">
              <div className="segmented-control" aria-label="切换视图">
                <button
                  type="button"
                  className={viewMode === 'card' ? 'active' : ''}
                  onClick={() => updateViewMode('card')}
                >
                  卡片
                </button>
                <button
                  type="button"
                  className={viewMode === 'table' ? 'active' : ''}
                  onClick={() => updateViewMode('table')}
                >
                  表格
                </button>
              </div>
              <button className="secondary" onClick={() => importInputRef.current?.click()}>
                导入备份
              </button>
              <button className="secondary" onClick={handleExport}>
                导出 Excel
              </button>
              <button onClick={openAddModal}>+ 新增物料</button>
            </div>
          </div>

          <div className="quick-filters" aria-label="高级筛选">
            <button className={quickFilter === 'all' ? 'active' : ''} onClick={() => setQuickFilter('all')}>
              全部
            </button>
            <button className={quickFilter === 'attention' ? 'active' : ''} onClick={() => setQuickFilter('attention')}>
              需关注 {stats.lowStockCount + stats.outOfStockCount}
            </button>
            <button className={quickFilter === 'empty' ? 'active' : ''} onClick={() => setQuickFilter('empty')}>
              缺货 {stats.outOfStockCount}
            </button>
            <button
              className={quickFilter === 'unset-location' ? 'active' : ''}
              onClick={() => setQuickFilter('unset-location')}
            >
              未设位置 {stats.unsetLocationCount}
            </button>
            <button
              className={quickFilter === 'missing-image' ? 'active' : ''}
              onClick={() => setQuickFilter('missing-image')}
            >
              无图 {stats.missingImageCount}
            </button>
            <button
              className={quickFilter === 'missing-datasheet' ? 'active' : ''}
              onClick={() => setQuickFilter('missing-datasheet')}
            >
              无规格书 {stats.missingDatasheetCount}
            </button>
            <button
              className={quickFilter === 'missing-purchase' ? 'active' : ''}
              onClick={() => setQuickFilter('missing-purchase')}
            >
              无购买链接 {stats.missingPurchaseCount}
            </button>
          </div>

          {isLoading ? (
            <div className="empty-state">加载中...</div>
          ) : filteredMaterials.length === 0 ? (
            <div className="empty-state">
              <h3>{searchQuery || selectedCategory !== '全部' ? '没有匹配的物料' : '还没有物料'}</h3>
              <p>
                {searchQuery || selectedCategory !== '全部'
                  ? '试试换个关键词或切回全部分类。'
                  : '先添加一条常用器件，之后就能快速搜索和补货。'}
              </p>
              <button onClick={openAddModal}>新增物料</button>
            </div>
          ) : viewMode === 'table' ? (
            <div className="material-table-wrap">
              <table className="material-table">
                <thead>
                  <tr>
                    <th>图片</th>
                    <th>名称</th>
                    <th>型号</th>
                    <th>封装</th>
                    <th>参数</th>
                    <th>分类</th>
                    <th>位置</th>
                    <th>项目</th>
                    <th>购买价格</th>
                    <th>库存</th>
                    <th>预警</th>
                    <th>资料</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMaterials.map((material, visibleIndex) => (
                    <tr
                      key={material.id}
                      className={material.quantity === 0 ? 'is-empty' : isLowStock(material) ? 'is-low' : ''}
                      onDoubleClick={(event) => {
                        if (isInteractiveElement(event.target)) return;
                        openEditModal(material);
                      }}
                    >
                      <td>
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
                      </td>
                      <td>
                        <strong>{material.name}</strong>
                        {material.quantity === 0 ? <span className="stock-badge danger">缺货</span> : null}
                        {isLowStock(material) ? <span className="stock-badge warning">低库存</span> : null}
                      </td>
                      <td>{material.model || '-'}</td>
                      <td>{material.package || '-'}</td>
                      <td>{material.parameters || '-'}</td>
                      <td>
                        <select
                          value={material.category}
                          onChange={(event) => void updateMaterialField(material, 'category', event.target.value)}
                        >
                          {categories.map((category) => (
                            <option key={category} value={category}>
                              {category}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          value={material.location}
                          onChange={(event) => void updateMaterialField(material, 'location', event.target.value)}
                        >
                          <option value="">未设置</option>
                          {locations.map((location) => (
                            <option key={location} value={location}>
                              {location}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>{material.project || '-'}</td>
                      <td>{material.purchase_price > 0 ? formatPrice(material.purchase_price) : ''}</td>
                      <td>
                        <button className="quantity-pill" onClick={() => setStockModal({ material, mode: 'set' })}>
                          {material.quantity}
                        </button>
                      </td>
                      <td>{material.low_stock_threshold}</td>
                      <td>
                        <div className="link-actions">
                          {material.purchase_url ? (
                            <button onClick={() => void openExternalUrl(material.purchase_url)}>购买</button>
                          ) : null}
                          {material.datasheet_url ? (
                            <button onClick={() => void openExternalUrl(material.datasheet_url)}>规格书</button>
                          ) : null}
                          {!material.purchase_url && !material.datasheet_url ? '-' : null}
                        </div>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button onClick={() => setStockModal({ material, mode: 'in' })}>入库</button>
                          <button onClick={() => setStockModal({ material, mode: 'out' })}>出库</button>
                          <button
                            onClick={() => void moveMaterialByStep(material.id, 'up')}
                            disabled={visibleIndex === 0}
                          >
                            上移
                          </button>
                          <button
                            onClick={() => void moveMaterialByStep(material.id, 'down')}
                            disabled={visibleIndex === filteredMaterials.length - 1}
                          >
                            下移
                          </button>
                          <button onClick={() => openEditModal(material)}>编辑</button>
                          <button onClick={() => openCopyModal(material)}>复制</button>
                          <button onClick={() => void deleteMaterial(material.id)}>删除</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="material-list">
              {filteredMaterials.map((material, visibleIndex) => (
                <div
                  key={material.id}
                  className={`material-item ${material.quantity === 0 ? 'is-empty' : isLowStock(material) ? 'is-low' : ''}`}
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
                        <MaterialImage src={material.photo_url} alt={material.name} className="material-thumb" />
                      </button>
                    ) : (
                      <span className="image-placeholder">无图</span>
                    )}
                  </div>
                  <div className="material-info">
                    <div className="material-title-row">
                      <h4>{material.name}</h4>
                      {material.quantity === 0 ? <span className="stock-badge danger">缺货</span> : null}
                      {isLowStock(material) ? <span className="stock-badge warning">低库存</span> : null}
                    </div>
                    <div className="meta">
                      <p>型号：{material.model || '-'}</p>
                      {material.package ? <p>封装：{material.package}</p> : null}
                      {material.parameters ? <p>参数：{material.parameters}</p> : null}
                      {material.supplier ? <p>供应商：{material.supplier}</p> : null}
                      {material.purchase_price > 0 ? <p>购买价格：{formatPrice(material.purchase_price)}</p> : null}
                      <p>预警：{material.low_stock_threshold}</p>
                      <div className="meta-controls-row">
                        <label className="meta-field">
                          <span>分类</span>
                          <select
                            value={material.category}
                            onChange={(event) => void updateMaterialField(material, 'category', event.target.value)}
                          >
                            {categories.map((category) => (
                              <option key={category} value={category}>
                                {category}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="meta-field">
                          <span>位置</span>
                          <select
                            value={material.location}
                            onChange={(event) => void updateMaterialField(material, 'location', event.target.value)}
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
                            onChange={(event) => void updateMaterialField(material, 'project', event.target.value)}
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
                          <button onClick={() => void openExternalUrl(material.purchase_url)}>购买链接</button>
                        ) : null}
                        {material.datasheet_url ? (
                          <button onClick={() => void openExternalUrl(material.datasheet_url)}>规格书</button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="material-stock">
                    <div className="stock-count">{material.quantity}</div>
                    <div className="stock-label">库存</div>
                    <div className="stock-actions">
                      <button onClick={() => void updateQuantity(material.id, -1)}>-1</button>
                      <button onClick={() => void updateQuantity(material.id, 1)}>+1</button>
                      <button onClick={() => setStockModal({ material, mode: 'set' })}>盘点</button>
                    </div>
                  </div>
                  <div className="material-actions">
                    <button onClick={() => setDetailMaterialId(material.id)}>详情</button>
                    <button onClick={() => openEditModal(material)}>编辑</button>
                    <button onClick={() => openCopyModal(material)}>复制</button>
                    <button
                      onClick={() => void moveMaterialByStep(material.id, 'up')}
                      disabled={visibleIndex === 0}
                    >
                      上移
                    </button>
                    <button
                      onClick={() => void moveMaterialByStep(material.id, 'down')}
                      disabled={visibleIndex === filteredMaterials.length - 1}
                    >
                      下移
                    </button>
                    <button className="danger-action" onClick={() => void deleteMaterial(material.id)}>
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <section className="activity-panel">
            <div className="activity-header">
              <strong>最近操作</strong>
              <span>保留最近 {operationLogs.length} 条</span>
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
        </main>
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

      {sidebarPrompt === 'category' ? (
        <NamePromptModal
          title="新增分类"
          label="分类名称 *"
          placeholder="例如：电源模块"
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
    </div>
  );
}

export default App;
