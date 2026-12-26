import { useMemo, useRef, useState } from 'react';
import { classifyMaterialsBatch } from './ai.ts';
import type { Material } from './types.ts';
import {
  buildOrderCandidates,
  classifyOrderItem,
  isExcludedStatus,
  parseOrderFile,
} from './orderImport.ts';
import type { OrderImportCandidate, OrderSource } from './orderImport.ts';

const SOURCE_LABEL: Record<OrderSource, string> = {
  taobao: '淘宝订单',
  pinduoduo: '拼多多订单',
};

const KIND_LABEL: Record<OrderImportCandidate['kind'], string> = {
  component: '电子元器件',
  mechanical: '机械/结构',
  tool: '工装/耗材',
};

interface OrderImportStats {
  totalRows: number;
  excludedRefunds: number;
  excludedNonMaterial: number;
  candidates: OrderImportCandidate[];
}

export function OrderImportModal({
  materials,
  categories,
  onClose,
  onImport,
}: {
  materials: Material[];
  categories: string[];
  onClose: () => void;
  onImport: (items: OrderImportCandidate[]) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [source, setSource] = useState<OrderSource | null>(null);
  const [fileName, setFileName] = useState('');
  const [stats, setStats] = useState<OrderImportStats | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [error, setError] = useState('');

  const existingKeys = useMemo(
    () => new Set(materials.flatMap((item) => [item.name, item.model].filter(Boolean))),
    [materials],
  );

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectAll() {
    if (!stats) return;
    const all = new Set(stats.candidates.map((item) => item.key));
    setSelected(selected.size === all.size ? new Set() : all);
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError('');
    setIsParsing(true);
    setStats(null);
    setSelected(new Set());
    try {
      const parsed = await parseOrderFile(file);
      const candidates = buildOrderCandidates(parsed.rows, existingKeys);

      let excludedRefunds = 0;
      let excludedNonMaterial = 0;
      for (const row of parsed.rows) {
        if (!row.name) continue;
        if (isExcludedStatus(row.status)) {
          excludedRefunds += 1;
        } else if (!classifyOrderItem(`${row.name} ${row.spec} ${row.model}`)) {
          excludedNonMaterial += 1;
        }
      }

      setSource(parsed.source);
      setFileName(file.name);
      setStats({ totalRows: parsed.rows.length, excludedRefunds, excludedNonMaterial, candidates });
      setSelected(new Set(candidates.filter((item) => item.matchStatus === 'new').map((item) => item.key)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析失败，请确认文件格式。');
    } finally {
      setIsParsing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function handleImport() {
    if (!stats) return;
    const items = stats.candidates.filter((item) => selected.has(item.key));
    if (items.length === 0) {
      alert('请至少勾选一项再导入。');
      return;
    }
    setIsSaving(true);
    try {
      await onImport(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败。');
      setIsSaving(false);
    }
  }

  async function handleAiClassify() {
    if (!stats || isAiRunning) return;
    setIsAiRunning(true);
    setError('');
    try {
      const results = await classifyMaterialsBatch(
        stats.candidates.map((item) => ({ name: item.name, model: item.model, spec: item.spec })),
        categories,
      );
      const nextCandidates = stats.candidates.map((item, index) => {
        const result = results[index];
        if (!result) return item;
        const name = result.name || item.name;
        const model = result.model || item.model;
        const exists = existingKeys.has(name) || (model ? existingKeys.has(model) : false);
        return {
          ...item,
          name,
          model,
          category: result.category || item.category,
          package: result.package || item.package,
          parameters: result.parameters || item.parameters,
          supplier: result.supplier || item.supplier,
          matchStatus: exists ? 'exists' : item.matchStatus,
        };
      });
      setStats({ ...stats, candidates: nextCandidates });
      setSelected(
        new Set(nextCandidates.filter((item) => item.matchStatus === 'new').map((item) => item.key)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 识别失败。');
    } finally {
      setIsAiRunning(false);
    }
  }

  const selectedCount = selected.size;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal order-import-modal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close modal-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <span className="modal-kicker">IMPORT ORDERS</span>
        <h2>导入淘宝 / 拼多多订单</h2>
        <p className="order-import-intro">
          选择订单导出文件，系统会自动筛选出电子元器件、模块、机械与工装耗材，并排除退款、取消和关单。
        </p>

        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv,.json"
          style={{ display: 'none' }}
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />

        {!stats ? (
          <div className="order-import-drop">
            <button
              type="button"
              className="primary-button"
              onClick={() => inputRef.current?.click()}
              disabled={isParsing}
            >
              {isParsing ? '正在解析…' : '选择订单文件'}
            </button>
            <span className="order-import-hint">支持 .xlsx / .xls / .csv / .json，自动识别淘宝或拼多多</span>
          </div>
        ) : (
          <>
            <div className="order-import-stats">
              <span>
                已识别 <strong>{SOURCE_LABEL[source ?? 'taobao']}</strong> · {fileName}
              </span>
              <span>订单 {stats.totalRows} 单</span>
              <span>候选器件 {stats.candidates.length} 项</span>
              <span className="muted">已排除退款/取消 {stats.excludedRefunds}、非物料 {stats.excludedNonMaterial}</span>
            </div>

            <div className="order-import-toolbar">
              <label className="order-import-check">
                <input
                  type="checkbox"
                  checked={selectedCount === stats.candidates.length}
                  onChange={selectAll}
                />
                全选
              </label>
              <div className="order-import-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void handleAiClassify()}
                  disabled={isAiRunning}
                  title="用 AI 重新识别这些器件的分类、型号、封装和参数"
                >
                  ✨ {isAiRunning ? 'AI 识别中…' : 'AI 识别分类'}
                </button>
                <span className="muted">已勾选 {selectedCount} 项</span>
              </div>
            </div>

            <div className="order-import-table-wrap">
              <table className="order-import-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }} />
                    <th>名称</th>
                    <th>规格</th>
                    <th style={{ width: 64 }}>数量</th>
                    <th>建议分类</th>
                    <th>类型</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.candidates.map((item) => (
                    <tr key={item.key} className={selected.has(item.key) ? 'checked' : ''}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.has(item.key)}
                          onChange={() => toggle(item.key)}
                        />
                      </td>
                      <td className="order-import-name" title={item.model}>
                        {item.name}
                        {item.latestDate ? <small>{item.latestDate}</small> : null}
                      </td>
                      <td className="mono">{item.spec || '-'}</td>
                      <td className="num">{item.quantity}</td>
                      <td>{item.category}</td>
                      <td>{KIND_LABEL[item.kind]}</td>
                      <td>
                        {item.matchStatus === 'exists' ? (
                          <span className="order-import-exists">已存在</span>
                        ) : (
                          <span className="order-import-new">新增</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="modal-actions">
              <button type="button" className="cancel" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="save"
                onClick={() => void handleImport()}
                disabled={isSaving || selectedCount === 0}
              >
                {isSaving ? '正在导入…' : `导入选中（${selectedCount}）`}
              </button>
            </div>
          </>
        )}

        {error ? <p className="order-import-error">{error}</p> : null}
      </div>
    </div>
  );
}