import { useState } from 'react';
import { clearAiConfig, getAiConfig, saveAiConfig, testAiConnection } from './ai.ts';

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
  const [message, setMessage] = useState('');
  const [isTesting, setIsTesting] = useState(false);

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
      const baseUrl = form.baseUrl.trim();
      const model = form.model.trim();
      const apiKey = form.apiKey.trim();
      if (!apiKey || !baseUrl || !model) {
        setMessage('请先填写 API Key、接口地址和模型名称。');
        return;
      }
      saveAiConfig({ apiKey, baseUrl, model });
      setMessage(await testAiConnection());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '连接失败。');
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal ai-setup-modal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close modal-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <span className="modal-kicker">AI SETTINGS</span>
        <h2>AI 识别配置</h2>
        <p className="order-import-intro">
          接入大模型（默认 DeepSeek）用于智能识别元器件分类、型号、封装和参数。API Key 仅保存在本机。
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
              placeholder="https://api.deepseek.com"
            />
          </div>
          <div className="form-group">
            <label>模型名称 *</label>
            <input
              type="text"
              value={form.model}
              onChange={(event) => setForm({ ...form, model: event.target.value })}
              placeholder="deepseek-chat"
            />
          </div>

          {message ? <p className="order-import-error">{message}</p> : null}

          <div className="modal-actions split-actions">
            <button type="button" className="cancel danger-text" onClick={handleClear}>
              清除配置
            </button>
            <div>
              <button
                type="button"
                className="cancel"
                onClick={() => void handleTest()}
                disabled={isTesting}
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