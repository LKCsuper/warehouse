import { useEffect, useState } from 'react';
import { clearAiConfig, fetchAvailableModels, getAiConfig, saveAiConfig } from './ai.ts';
import type { AiModelInfo } from './ai.ts';

export function AiSetupModal({
  onClose,
  onSaved,
  onCleared,
}: {
  onClose: () => void;
  onSaved: () => void;
  onCleared: () => void;
}) {
  const [form, setForm] = useState(() => {
    const config = getAiConfig();
    return { apiKey: config.apiKey, baseUrl: config.baseUrl, model: config.model };
  });
  const [models, setModels] = useState<AiModelInfo[]>([]);
  const [message, setMessage] = useState('');
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  async function loadModels(silent = false) {
    if (!form.apiKey.trim() || !form.baseUrl.trim()) {
      if (!silent) setMessage('请先填写 API Key 和接口地址。');
      return;
    }
    setIsLoadingModels(true);
    if (!silent) setMessage('正在获取模型列表…');
    try {
      const list = await fetchAvailableModels({ apiKey: form.apiKey, baseUrl: form.baseUrl });
      setModels(list);
      setMessage(
        list.length > 0
          ? `已获取 ${list.length} 个模型，请从下拉框选择。`
          : '接口没有返回模型，请手动填写模型名。',
      );
      if (list.length > 0 && !list.some((item) => item.id === form.model)) {
        setForm((prev) => ({ ...prev, model: list[0].id }));
      }
    } catch (error) {
      setModels([]);
      setMessage(error instanceof Error ? error.message : '获取模型失败。');
    } finally {
      setIsLoadingModels(false);
    }
  }

  useEffect(() => {
    if (form.apiKey.trim() && form.baseUrl.trim()) {
      void loadModels(true);
    }
    // 仅在打开弹窗时自动尝试一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const apiKey = form.apiKey.trim();
    const baseUrl = form.baseUrl.trim();
    const model = form.model.trim();
    if (!apiKey || !baseUrl || !model) {
      alert('请完整填写 API Key、接口地址和模型名称。');
      return;
    }
    saveAiConfig({ apiKey, baseUrl, model });
    onSaved();
  }

  function handleClear() {
    if (!confirm('确定清除 AI 配置吗？')) return;
    clearAiConfig();
    onCleared();
  }

  async function handleTest() {
    setIsTesting(true);
    setMessage('');
    try {
      saveAiConfig({ apiKey: form.apiKey.trim(), baseUrl: form.baseUrl.trim(), model: form.model.trim() });
      await loadModels(true);
      const reply = await fetchModelsSummary();
      setMessage(reply);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '连接失败。');
    } finally {
      setIsTesting(false);
    }
  }

  async function fetchModelsSummary() {
    const list = await fetchAvailableModels({ apiKey: form.apiKey, baseUrl: form.baseUrl });
    return list.length > 0 ? `连接成功，可用模型 ${list.length} 个。` : '连接成功，但接口未返回模型列表。';
  }

  const hasModels = models.length > 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal ai-setup-modal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close modal-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <span className="modal-kicker">AI SETTINGS</span>
        <h2>AI 识别配置</h2>
        <p className="order-import-intro">
          接入任意 OpenAI 兼容接口（DeepSeek、自建中转等）。填好 Key 和地址后点「获取模型」，直接从接口拉取可用模型选择。
        </p>
        <form onSubmit={handleSave}>
          <div className="form-group">
            <label>API Key *</label>
            <input
              type="password"
              value={form.apiKey}
              onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
              placeholder="sk-..."
              autoComplete="off"
            />
          </div>
          <div className="form-group">
            <label>接口地址 *</label>
            <input
              type="text"
              value={form.baseUrl}
              onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
              placeholder="https://api.deepseek.com 或 http://127.0.0.1:8400/v1"
            />
          </div>

          <div className="form-group">
            <label>模型 *</label>
            <div className="ai-model-row">
              {hasModels ? (
                <select
                  value={form.model}
                  onChange={(event) => setForm({ ...form, model: event.target.value })}
                  aria-label="选择模型"
                >
                  {hasModels && !models.some((item) => item.id === form.model) && form.model ? (
                    <option value={form.model}>{form.model}（当前值）</option>
                  ) : null}
                  {models.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={form.model}
                  onChange={(event) => setForm({ ...form, model: event.target.value })}
                  placeholder="deepseek-chat"
                />
              )}
              <button
                type="button"
                className="secondary-button"
                onClick={() => void loadModels()}
                disabled={isLoadingModels}
              >
                {isLoadingModels ? '获取中…' : '获取模型'}
              </button>
            </div>
            <small className="ai-hint">
              {hasModels
                ? `已从接口读取 ${models.length} 个模型，直接下拉选择。`
                : '先填 Key 和地址，点「获取模型」自动列出；也可以手动输入。'}
            </small>
          </div>

          {message ? <p className="ai-message">{message}</p> : null}

          <div className="modal-actions split-actions">
            <button type="button" className="cancel danger-text" onClick={handleClear}>
              清除配置
            </button>
            <div>
              <button
                type="button"
                className="cancel"
                onClick={() => void handleTest()}
                disabled={isTesting || isLoadingModels}
              >
                {isTesting ? '测试中…' : '测试连接'}
              </button>
              <button type="button" className="cancel" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="save">
                保存
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}