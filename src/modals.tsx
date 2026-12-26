import { useEffect, useState } from 'react';
import {
  getObsConfig,
  getObsErrorMessage,
  getSignedObsObjectUrl,
  normalizeObsEndpoint,
  openExternalUrl,
  peekResolvedImageUrl,
  resolveImageUrl,
  saveObsConfig,
  clearObsConfig,
  uploadMaterialImageToObs,
} from './obs.ts';
import { classifyMaterial } from './ai.ts';
import { groupCategories, subCategoryLabel } from './categoryTree.ts';
import { formatPrice, isLowStock } from './storage.ts';
import { DEFAULT_OBS_OBJECT_KEY } from './types.ts';
import type { Material, MaterialFormData, OperationLog, StockMode } from './types.ts';

function getStockModalTitle(mode: StockMode) {
  if (mode === 'in') return '入库';
  if (mode === 'out') return '出库';
  return '设置库存';
}

export function MaterialImage({
  src,
  alt,
  className,
  fallbackText = '无图',
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackText?: string;
}) {
  const [displayUrl, setDisplayUrl] = useState<string | null>(() => peekResolvedImageUrl(src));

  useEffect(() => {
    let active = true;
    const immediate = peekResolvedImageUrl(src);
    if (immediate !== null) {
      setDisplayUrl(immediate);
      return () => {
        active = false;
      };
    }

    setDisplayUrl(null);
    void resolveImageUrl(src)
      .then((url) => {
        if (active) setDisplayUrl(url || '');
      })
      .catch(() => {
        if (active) setDisplayUrl('');
      });

    return () => {
      active = false;
    };
  }, [src]);

  if (!displayUrl) {
    return <span className={`image-placeholder ${className?.includes('small') ? 'small' : ''}`}>{fallbackText}</span>;
  }

  return <img src={displayUrl} alt={alt} className={className} />;
}

export function NamePromptModal({
  title,
  label,
  placeholder,
  existingValues,
  duplicateMessage,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  placeholder: string;
  existingValues: string[];
  duplicateMessage: string;
  onClose: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState('');

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-sm" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close modal-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <span className="modal-kicker">NAME</span>
        <h2>{title}</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = value.trim();
            if (!trimmed) return;
            if (existingValues.includes(trimmed)) {
              alert(duplicateMessage);
              return;
            }
            onSubmit(trimmed);
          }}
        >
          <div className="form-group">
            <label>{label}</label>
            <input
              type="text"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={placeholder}
              autoFocus
              required
            />
          </div>

          <div className="modal-actions">
            <button type="button" className="cancel" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="save">
              添加
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function MaterialFormModal({
  editingMaterial,
  initialData,
  categories,
  locations,
  projects,
  materials,
  onClose,
  onSave,
  onAddLocation,
  onDeleteLocation,
  onAddProject,
  onNeedCloudSetup,
}: {
  editingMaterial: Material | null;
  initialData: MaterialFormData;
  categories: string[];
  locations: string[];
  projects: string[];
  materials: Material[];
  onClose: () => void;
  onSave: (data: MaterialFormData, editingId: number | null) => Promise<void>;
  onAddLocation: (name: string) => Promise<void>;
  onDeleteLocation: (location: string) => Promise<boolean>;
  onAddProject: (name: string) => Promise<void>;
  onNeedCloudSetup: () => void;
}) {
  const [formData, setFormData] = useState<MaterialFormData>(initialData);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [blobPreviewUrl, setBlobPreviewUrl] = useState('');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isAiIdentifying, setIsAiIdentifying] = useState(false);
  const [inlinePrompt, setInlinePrompt] = useState<'location' | 'project' | null>(null);

  useEffect(() => {
    return () => {
      if (blobPreviewUrl) {
        URL.revokeObjectURL(blobPreviewUrl);
      }
    };
  }, [blobPreviewUrl]);

  function handleImageChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('请选择图片文件。');
      event.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert('图片不能超过 5MB。');
      event.target.value = '';
      return;
    }

    setImageFile(file);
    setBlobPreviewUrl(URL.createObjectURL(file));
  }

  async function handleAiIdentify() {
    if (!formData.name.trim()) {
      alert('请先填写名称，再使用 AI 识别。');
      return;
    }
    setIsAiIdentifying(true);
    try {
      const result = await classifyMaterial(
        { name: formData.name, model: formData.model, spec: formData.parameters || formData.package },
        categories,
      );
      setFormData((prev) => ({
        ...prev,
        name: result.name || prev.name,
        model: result.model || prev.model,
        category: result.category || prev.category,
        package: result.package || prev.package,
        parameters: result.parameters || prev.parameters,
        supplier: result.supplier || prev.supplier,
      }));
    } catch (error) {
      alert(error instanceof Error ? error.message : 'AI 识别失败，请检查网络或 AI 配置。');
    } finally {
      setIsAiIdentifying(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const targetId = editingMaterial?.id ?? Date.now();

    try {
      setIsUploadingImage(true);
      let photoUrl = formData.photo_url;
      if (imageFile) {
        if (!getObsConfig().isConfigured) {
          onNeedCloudSetup();
          throw new Error('请先配置 OBS 云端备份，再上传器件图片。');
        }
        photoUrl = await uploadMaterialImageToObs(imageFile, targetId);
      }

      await onSave({ ...formData, photo_url: photoUrl }, editingMaterial?.id ?? null);
      onClose();
    } catch (error) {
      console.error('保存物料失败:', error);
      alert(error instanceof Error ? error.message : '保存失败，请稍后再试。');
    } finally {
      setIsUploadingImage(false);
    }
  }

  const previewSrc = blobPreviewUrl || formData.photo_url;

  return (
    <>
      <div className="modal-overlay">
        <div className="modal material-form-modal" onClick={(event) => event.stopPropagation()}>
          <button type="button" className="icon-close modal-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
          <span className="modal-kicker">{editingMaterial ? 'EDIT MATERIAL' : 'NEW MATERIAL'}</span>
          <h2>{editingMaterial ? '编辑物料' : '添加物料'}</h2>
          <form onSubmit={(event) => void handleSubmit(event)}>
            <div className="form-section-title">基础信息</div>
            <div className="form-row">
              <div className="form-group">
                <label>名称 *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(event) => setFormData({ ...formData, name: event.target.value })}
                  placeholder="例如：贴片电阻"
                  required
                />
              </div>
              <div className="form-group">
                <label>型号</label>
                <input
                  type="text"
                  value={formData.model}
                  onChange={(event) => setFormData({ ...formData, model: event.target.value })}
                  placeholder="例如：0805 10K"
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>分类 *</label>
                <select
                  value={formData.category}
                  onChange={(event) => setFormData({ ...formData, category: event.target.value })}
                >
                  {groupCategories(categories).map((group) => (
                    <optgroup key={group.key || '__ungrouped'} label={group.key || '未分组'}>
                      {group.items.map((category) => (
                        <option key={category} value={category}>
                          {subCategoryLabel(category)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>封装</label>
                <input
                  type="text"
                  value={formData.package}
                  onChange={(event) => setFormData({ ...formData, package: event.target.value })}
                  placeholder="例如：0603 / SOT-23 / QFN32"
                />
              </div>
            </div>

            <div className="form-group">
              <label>关键参数</label>
              <input
                type="text"
                value={formData.parameters}
                onChange={(event) => setFormData({ ...formData, parameters: event.target.value })}
                placeholder="例如：10K 1% / 3.3V LDO / I2C 温湿度"
              />
            </div>

            <div className="ai-identify-row">
              <button
                type="button"
                className="ai-identify-button"
                onClick={() => void handleAiIdentify()}
                disabled={isAiIdentifying}
              >
                ✨ {isAiIdentifying ? 'AI 识别中…' : '用 AI 补全分类 / 型号 / 封装 / 参数'}
              </button>
            </div>

            <div className="form-section-title">库存与位置</div>
            <div className="form-row">
              <div className="form-group">
                <label>数量</label>
                <input
                  type="number"
                  min="0"
                  value={formData.quantity}
                  onChange={(event) =>
                    setFormData({
                      ...formData,
                      quantity: Number.parseInt(event.target.value, 10) || 0,
                    })
                  }
                />
              </div>
              <div className="form-group">
                <label>低库存预警值</label>
                <input
                  type="number"
                  min="0"
                  value={formData.low_stock_threshold}
                  onChange={(event) =>
                    setFormData({
                      ...formData,
                      low_stock_threshold: Number.parseInt(event.target.value, 10) || 0,
                    })
                  }
                />
              </div>
            </div>

            <div className="form-group">
              <label>存放位置</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <select
                  value={formData.location}
                  onChange={(event) => setFormData({ ...formData, location: event.target.value })}
                  style={{ flex: 1 }}
                >
                  <option value="">选择位置...</option>
                  {locations.map((location) => (
                    <option key={location} value={location}>
                      {location}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="add-btn"
                  title="新增位置"
                  onClick={() => setInlinePrompt('location')}
                >
                  +
                </button>
              </div>
              {formData.location ? (
                <button
                  type="button"
                  className="delete-link"
                  onClick={() => {
                    if (materials.some((item) => item.location === formData.location)) {
                      alert('该位置下还有物料，暂时不能删除。');
                      return;
                    }
                    void onDeleteLocation(formData.location).then((deleted) => {
                      if (deleted) setFormData((prev) => ({ ...prev, location: '' }));
                    });
                  }}
                >
                  删除这个位置
                </button>
              ) : null}
            </div>

            <div className="form-group">
              <label>关联项目</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <select
                  value={formData.project}
                  onChange={(event) => setFormData({ ...formData, project: event.target.value })}
                  style={{ flex: 1 }}
                >
                  <option value="">未关联项目</option>
                  {projects.map((project) => (
                    <option key={project} value={project}>
                      {project}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="add-btn"
                  title="新增项目"
                  onClick={() => setInlinePrompt('project')}
                >
                  +
                </button>
              </div>
            </div>

            <div className="form-section-title">采购与资料</div>
            <div className="form-row">
              <div className="form-group">
                <label>供应商</label>
                <input
                  type="text"
                  value={formData.supplier}
                  onChange={(event) => setFormData({ ...formData, supplier: event.target.value })}
                  placeholder="例如：立创商城 / DigiKey / Mouser"
                />
              </div>
              <div className="form-group">
                <label>购买价格</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.purchase_price}
                  onChange={(event) =>
                    setFormData({
                      ...formData,
                      purchase_price: Number.parseFloat(event.target.value) || 0,
                    })
                  }
                  placeholder="0.00"
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>购买链接</label>
                <input
                  type="url"
                  value={formData.purchase_url}
                  onChange={(event) => setFormData({ ...formData, purchase_url: event.target.value })}
                  placeholder="https://..."
                />
              </div>
              <div className="form-group">
                <label>规格书链接</label>
                <input
                  type="url"
                  value={formData.datasheet_url}
                  onChange={(event) => setFormData({ ...formData, datasheet_url: event.target.value })}
                  placeholder="https://..."
                />
              </div>
            </div>

            <div className="form-section-title">图片与备注</div>
            <div className="form-group">
              <label>器件图片</label>
              <div className="image-upload-row">
                <label className="image-upload-box">
                  {previewSrc ? (
                    <MaterialImage src={previewSrc} alt="器件图片预览" fallbackText="加载中" />
                  ) : (
                    <span className="image-upload-empty">
                      <strong aria-hidden="true" />
                      <small>添加图片</small>
                    </span>
                  )}
                  <input type="file" accept="image/*" onChange={handleImageChange} />
                </label>
                <div className="image-upload-actions">
                  <strong>{previewSrc ? '器件图片已选择' : '上传一张器件照片'}</strong>
                  <span>保存后上传到 OBS 存储，支持 JPG、PNG、WebP、GIF，最大 5MB。</span>
                  <label className="secondary-inline image-upload-trigger">
                    {previewSrc ? '更换图片' : '选择图片'}
                    <input type="file" accept="image/*" onChange={handleImageChange} />
                  </label>
                  {formData.photo_url ? (
                    <button
                      type="button"
                      className="secondary-inline"
                      onClick={() => void openExternalUrl(formData.photo_url)}
                    >
                      查看云端图片
                    </button>
                  ) : null}
                  {previewSrc ? (
                    <button
                      type="button"
                      className="secondary-inline"
                      onClick={() => {
                        setImageFile(null);
                        setBlobPreviewUrl('');
                        setFormData({ ...formData, photo_url: '' });
                      }}
                    >
                      移除图片
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="form-group">
              <label>备注</label>
              <textarea
                value={formData.description}
                onChange={(event) => setFormData({ ...formData, description: event.target.value })}
                placeholder="补充说明、采购信息等"
              />
            </div>

            <div className="modal-actions">
              <button type="button" className="cancel" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="save" disabled={isUploadingImage}>
                {isUploadingImage ? '上传中...' : '保存'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {inlinePrompt === 'location' ? (
        <NamePromptModal
          title="新增位置"
          label="位置名称 *"
          placeholder="例如：盒子 C-3"
          existingValues={locations}
          duplicateMessage="这个位置已经存在。"
          onClose={() => setInlinePrompt(null)}
          onSubmit={(value) => {
            setInlinePrompt(null);
            setFormData((prev) => ({ ...prev, location: value }));
            void onAddLocation(value);
          }}
        />
      ) : null}

      {inlinePrompt === 'project' ? (
        <NamePromptModal
          title="新增项目"
          label="项目名称 *"
          placeholder="例如：温控板 / 电源模块 / 机器人底盘"
          existingValues={projects}
          duplicateMessage="这个项目已经存在。"
          onClose={() => setInlinePrompt(null)}
          onSubmit={(value) => {
            setInlinePrompt(null);
            setFormData((prev) => ({ ...prev, project: value }));
            void onAddProject(value);
          }}
        />
      ) : null}
    </>
  );
}

export function StockModal({
  material,
  mode,
  onClose,
  onSubmit,
}: {
  material: Material;
  mode: StockMode;
  onClose: () => void;
  onSubmit: (material: Material, mode: StockMode, quantity: number) => Promise<void>;
}) {
  const [quantity, setQuantity] = useState(mode === 'set' ? material.quantity : 1);
  const numericQuantity = Math.max(0, Number(quantity) || 0);
  const nextQuantity =
    mode === 'in'
      ? material.quantity + numericQuantity
      : mode === 'out'
        ? Math.max(0, material.quantity - numericQuantity)
        : numericQuantity;
  const nextIsLow = nextQuantity > 0 && isLowStock({ ...material, quantity: nextQuantity });

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal stock-modal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close modal-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <span className="modal-kicker">STOCK ADJUST</span>
        <h2>{getStockModalTitle(mode)}</h2>
        <p className="stock-material-name">{material.name}</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void onSubmit(material, mode, numericQuantity);
          }}
        >
          <div className="stock-preview" aria-live="polite">
            <div>
              <span>当前库存</span>
              <strong>{material.quantity}</strong>
            </div>
            <span className="stock-preview-arrow" aria-hidden="true">
              →
            </span>
            <div>
              <span>{mode === 'set' ? '目标库存' : '调整后'}</span>
              <strong
                className={nextQuantity === 0 ? 'is-zero' : nextIsLow ? 'is-low' : ''}
              >
                {nextQuantity}
              </strong>
            </div>
          </div>

          <div className="form-group">
            <label>{mode === 'set' ? '目标库存' : '调整数量'}</label>
            <div className="quantity-stepper">
              <button
                type="button"
                onClick={() => setQuantity(Math.max(0, numericQuantity - 1))}
                aria-label="减少数量"
              >
                −
              </button>
              <input
                type="number"
                min="0"
                value={quantity}
                onChange={(event) => setQuantity(Number.parseInt(event.target.value, 10) || 0)}
                autoFocus
              />
              <button
                type="button"
                onClick={() => setQuantity(numericQuantity + 1)}
                aria-label="增加数量"
              >
                +
              </button>
            </div>
          </div>

          {mode !== 'set' ? (
            <div className="stock-presets" aria-label="快捷数量">
              {[1, 5, 10, 50].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={numericQuantity === value ? 'active' : ''}
                  onClick={() => setQuantity(value)}
                >
                  {value}
                </button>
              ))}
            </div>
          ) : null}

          <div className="modal-actions">
            <button type="button" className="cancel" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="save">
              确认
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CloudSetupModal({
  onClose,
  onSaved,
  onCleared,
  onCheckStatus,
}: {
  onClose: () => void;
  onSaved: () => void;
  onCleared: () => void;
  onCheckStatus: (isOnline: boolean) => void;
}) {
  const [form, setForm] = useState(() => {
    const config = getObsConfig();
    return {
      endpoint: config.endpoint,
      bucket: config.bucket,
      objectKey: config.objectKey,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    };
  });
  const [cloudCheckMessage, setCloudCheckMessage] = useState('');
  const [isCheckingCloud, setIsCheckingCloud] = useState(false);

  async function handleCheckConnection() {
    const endpoint = normalizeObsEndpoint(form.endpoint);
    const bucket = form.bucket.trim();
    const objectKey = form.objectKey.trim() || DEFAULT_OBS_OBJECT_KEY;
    const accessKeyId = form.accessKeyId.trim();
    const secretAccessKey = form.secretAccessKey.trim();

    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      setCloudCheckMessage('请先完整填写 OBS Endpoint、桶名、Access Key ID 和 Secret Access Key。');
      return;
    }

    setIsCheckingCloud(true);
    setCloudCheckMessage('正在检查 OBS JSON 备份...');

    try {
      const response = await fetch(
        await getSignedObsObjectUrl(
          { endpoint, bucket, objectKey, accessKeyId, secretAccessKey, isConfigured: true },
          'GET',
        ),
        { method: 'GET' },
      );

      if (response.ok || response.status === 404) {
        onCheckStatus(true);
        setCloudCheckMessage(
          response.ok
            ? '检查通过：OBS 可访问，已找到 JSON 备份。'
            : '检查通过：OBS 可访问，尚未创建 JSON 备份，保存后点击上传即可。',
        );
        return;
      }

      throw new Error(`${response.status} ${response.statusText}`);
    } catch (error) {
      console.error('检查 OBS 连接失败:', error);
      onCheckStatus(false);
      setCloudCheckMessage(getObsErrorMessage(error));
    } finally {
      setIsCheckingCloud(false);
    }
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const endpoint = normalizeObsEndpoint(form.endpoint);
    const bucket = form.bucket.trim();
    const objectKey = form.objectKey.trim() || DEFAULT_OBS_OBJECT_KEY;
    const accessKeyId = form.accessKeyId.trim();
    const secretAccessKey = form.secretAccessKey.trim();

    if (!endpoint || !bucket || !objectKey || !accessKeyId || !secretAccessKey) {
      alert('请完整填写 OBS Endpoint、桶名、对象路径、Access Key ID 和 Secret Access Key。');
      return;
    }

    saveObsConfig({ endpoint, bucket, objectKey, accessKeyId, secretAccessKey });
    onSaved();
  }

  function handleClear() {
    if (!confirm('确定清除云端配置吗？本机缓存不会删除。')) return;
    clearObsConfig();
    onCleared();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal cloud-setup-modal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close modal-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <span className="modal-kicker">OBS BACKUP</span>
        <h2>云端备份设置</h2>
        <form onSubmit={handleSave}>
          <div className="setup-steps">
            <section className="setup-step">
              <span>1</span>
              <div>
                <strong>填写华为云 OBS JSON 备份</strong>
                <p>创建一个 OBS 桶，给桶配置 CORS 后，填写 Endpoint、桶名、AK/SK 和 JSON 文件路径。</p>
                <div className="form-grid two-columns">
                  <div className="form-group">
                    <label>OBS Endpoint</label>
                    <input
                      value={form.endpoint}
                      onChange={(event) => setForm({ ...form, endpoint: event.target.value })}
                      placeholder="obs.cn-north-4.myhuaweicloud.com"
                    />
                  </div>
                  <div className="form-group">
                    <label>桶名 Bucket</label>
                    <input
                      value={form.bucket}
                      onChange={(event) => setForm({ ...form, bucket: event.target.value })}
                      placeholder="my-warehouse-backup"
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>JSON 对象路径</label>
                  <input
                    value={form.objectKey}
                    onChange={(event) => setForm({ ...form, objectKey: event.target.value })}
                    placeholder={DEFAULT_OBS_OBJECT_KEY}
                  />
                </div>
                <div className="form-grid two-columns">
                  <div className="form-group">
                    <label>Access Key ID</label>
                    <input
                      value={form.accessKeyId}
                      onChange={(event) => setForm({ ...form, accessKeyId: event.target.value })}
                      placeholder="华为云 AK"
                    />
                  </div>
                  <div className="form-group">
                    <label>Secret Access Key</label>
                    <input
                      type="password"
                      value={form.secretAccessKey}
                      onChange={(event) => setForm({ ...form, secretAccessKey: event.target.value })}
                      placeholder="华为云 SK"
                    />
                  </div>
                </div>
                <p className="setup-hint">
                  桶 CORS 至少允许 GET、PUT、HEAD、Content-Type。凭据保存在本机 localStorage，建议使用仅限该桶/该前缀权限的子账号 AK/SK。
                </p>
              </div>
            </section>

            <section className="setup-step">
              <span>2</span>
              <div>
                <strong>检查连接</strong>
                <p>检查 OBS Endpoint、桶名、AK/SK、JSON 路径和 CORS 是否可用。</p>
                {cloudCheckMessage ? <div className="cloud-check-result">{cloudCheckMessage}</div> : null}
              </div>
            </section>

            <section className="setup-step">
              <span>3</span>
              <div>
                <strong>上传当前备份</strong>
                <p>保存配置后，点击“上传云端”，当前仓库和图片会写入 OBS。</p>
              </div>
            </section>
          </div>

          <div className="modal-actions split-actions">
            <button type="button" className="cancel danger-text" onClick={handleClear}>
              清除配置
            </button>
            <div>
              <button
                type="button"
                className="cancel"
                onClick={() => void handleCheckConnection()}
                disabled={isCheckingCloud}
              >
                {isCheckingCloud ? '检查中...' : '检查连接'}
              </button>
              <button type="button" className="cancel" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="save">
                保存配置
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function MaterialDetailModal({
  material,
  logs,
  onClose,
  onPreviewImage,
  onUpdateQuantity,
  onOpenStockModal,
  onEdit,
}: {
  material: Material;
  logs: OperationLog[];
  onClose: () => void;
  onPreviewImage: (url: string) => void;
  onUpdateQuantity: (id: number, delta: number) => void;
  onOpenStockModal: (material: Material, mode: StockMode) => void;
  onEdit: (material: Material) => void;
}) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal detail-modal" onClick={(event) => event.stopPropagation()}>
        <div className="detail-header">
          <div>
            <span className="modal-kicker">MATERIAL DETAIL</span>
            <h2>{material.name}</h2>
            <div className="detail-badges">
              {material.quantity === 0 ? <span className="stock-badge danger">缺货</span> : null}
              {isLowStock(material) ? <span className="stock-badge warning">低库存</span> : null}
              <span>{material.category}</span>
              <span>{material.location || '未设位置'}</span>
              <span>{material.project || '未关联项目'}</span>
            </div>
          </div>
          <button type="button" className="icon-close" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="detail-layout">
          <button
            type="button"
            className="detail-photo"
            onClick={() => material.photo_url && onPreviewImage(material.photo_url)}
            disabled={!material.photo_url}
          >
            {material.photo_url ? <MaterialImage src={material.photo_url} alt={material.name} /> : <span>无图</span>}
          </button>

          <div className="detail-main">
            <div className="detail-stock-panel">
              <div>
                <span>当前库存</span>
                <strong>{material.quantity}</strong>
              </div>
              <div className="detail-stock-actions">
                <button onClick={() => onUpdateQuantity(material.id, -1)}>-1</button>
                <button onClick={() => onUpdateQuantity(material.id, 1)}>+1</button>
                <button onClick={() => onOpenStockModal(material, 'in')}>入库</button>
                <button onClick={() => onOpenStockModal(material, 'out')}>出库</button>
                <button onClick={() => onOpenStockModal(material, 'set')}>盘点</button>
              </div>
            </div>

            <div className="detail-grid">
              <div><span>型号</span><strong>{material.model || '-'}</strong></div>
              <div><span>封装</span><strong>{material.package || '-'}</strong></div>
              <div><span>参数</span><strong>{material.parameters || '-'}</strong></div>
              <div><span>供应商</span><strong>{material.supplier || '-'}</strong></div>
              {material.purchase_price > 0 ? (
                <div><span>购买价格</span><strong>{formatPrice(material.purchase_price)}</strong></div>
              ) : null}
              <div><span>关联项目</span><strong>{material.project || '-'}</strong></div>
              <div><span>低库存预警</span><strong>{material.low_stock_threshold}</strong></div>
              <div><span>更新时间</span><strong>{new Date(material.updated_at).toLocaleString()}</strong></div>
            </div>

            {material.description ? (
              <div className="detail-note">
                <span>备注</span>
                <p>{material.description}</p>
              </div>
            ) : null}

            <div className="detail-actions">
              {material.purchase_url ? (
                <button onClick={() => void openExternalUrl(material.purchase_url)}>购买链接</button>
              ) : null}
              {material.datasheet_url ? (
                <button onClick={() => void openExternalUrl(material.datasheet_url)}>规格书</button>
              ) : null}
              <button
                onClick={() => {
                  onClose();
                  onEdit(material);
                }}
              >
                编辑物料
              </button>
            </div>
          </div>
        </div>

        <section className="detail-log-panel">
          <strong>近期记录</strong>
          {logs.length > 0 ? (
            <ul>
              {logs.map((log) => (
                <li key={log.id}>
                  <span>{log.action}</span>
                  <p>{log.detail}</p>
                  <time>{new Date(log.created_at).toLocaleString()}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p>暂无该物料的操作记录。</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function ImagePreviewModal({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="modal-overlay image-preview-overlay" onClick={onClose}>
      <div className="image-preview-modal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close" onClick={onClose}>
          ×
        </button>
        <MaterialImage src={url} alt="器件图片预览" />
      </div>
    </div>
  );
}
