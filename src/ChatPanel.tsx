import { useEffect, useRef, useState } from 'react';
import { chatWithAi, fetchAvailableModels, getAiConfig, saveAiConfig } from './ai.ts';
import type { AiModelInfo, ChatMessage } from './ai.ts';

const STORAGE_KEY = 'ai_chat_history';

const WELCOME: ChatMessage = {
  role: 'assistant',
  content:
    '你好，我是物料仓库 AI 助手。可以问我库存、缺料、选型等问题，例如“0603 电容还有多少”“现在缺哪些料”。',
};

function loadHistory(): ChatMessage[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = JSON.parse(saved || '[]');
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as ChatMessage[];
    }
  } catch {
    // ignore
  }
  return [WELCOME];
}

function renderMarkdown(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

export function ChatPanel({
  inventoryContext,
  onClose,
  onNeedSetup,
}: {
  inventoryContext: string;
  onClose: () => void;
  onNeedSetup: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(loadHistory);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');
  const [models, setModels] = useState<AiModelInfo[]>([]);
  const [model, setModel] = useState(() => getAiConfig().model);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const configured = getAiConfig().isConfigured;

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    setIsLoadingModels(true);
    fetchAvailableModels()
      .then((list) => {
        if (!cancelled) setModels(list);
      })
      .catch(() => {
        // 拉取失败时保留手填的模型名
      })
      .finally(() => {
        if (!cancelled) setIsLoadingModels(false);
      });
    return () => {
      cancelled = true;
    };
  }, [configured]);

  function handleModelChange(nextModel: string) {
    setModel(nextModel);
    const config = getAiConfig();
    saveAiConfig({ apiKey: config.apiKey, baseUrl: config.baseUrl, model: nextModel });
  }

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // ignore quota errors
    }
  }, [messages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, error, isSending]);

  async function send(next: ChatMessage[]) {
    setIsSending(true);
    setError('');
    try {
      const reply = await chatWithAi(next, inventoryContext);
      setMessages([...next, { role: 'assistant', content: reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败，请重试。');
    } finally {
      setIsSending(false);
    }
  }

  function handleSend() {
    const text = input.trim();
    if (!text || isSending) return;
    const next = [...messages, { role: 'user', content: text } as ChatMessage];
    setMessages(next);
    setInput('');
    void send(next);
  }

  function handleClear() {
    if (!confirm('确定清空当前对话吗？')) return;
    setMessages([WELCOME]);
    setError('');
  }

  function handleRegenerate() {
    if (isSending) return;
    const prefix = [...messages];
    if (prefix[prefix.length - 1]?.role === 'assistant') prefix.pop();
    if (!prefix.some((message) => message.role === 'user')) return;
    setMessages(prefix);
    void send(prefix);
  }

  return (
    <>
      <div className="chat-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="chat-panel" aria-label="AI 助手">
        <header className="chat-header">
          <div>
            <strong>AI 助手</strong>
            <span>物料仓库智能问答</span>
          </div>
          <div className="chat-header-actions">
            <button
              type="button"
              className="chat-icon-btn"
              onClick={handleRegenerate}
              disabled={isSending}
              title="重新回答最后一个问题"
            >
              ↻
            </button>
            <button
              type="button"
              className="chat-icon-btn"
              onClick={handleClear}
              title="清空对话"
            >
              ⌫
            </button>
            <button type="button" className="icon-close" onClick={onClose} aria-label="关闭聊天">
              ×
            </button>
          </div>
        </header>

        {configured ? (
          <div className="chat-model-bar">
            <span className="chat-model-label">模型</span>
            {models.length > 0 ? (
              <select
                value={model}
                onChange={(event) => handleModelChange(event.target.value)}
                aria-label="切换模型"
              >
                {!models.some((item) => item.id === model) && model ? (
                  <option value={model}>{model}</option>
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
                value={model}
                onChange={(event) => handleModelChange(event.target.value)}
                placeholder={isLoadingModels ? '正在获取模型…' : '模型名'}
                aria-label="模型名"
              />
            )}
          </div>
        ) : null}

        <div className="chat-messages" ref={scrollRef}>
          {messages.map((message, index) => (
            <div key={index} className={`chat-bubble ${message.role}`}>
              <span dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }} />
            </div>
          ))}
          {isSending ? (
            <div className="chat-bubble assistant">
              <span className="typing-dots">
                <i />
                <i />
                <i />
              </span>
            </div>
          ) : null}
          {error ? <div className="chat-bubble error">{error}</div> : null}
        </div>

        {configured ? (
          <form
            className="chat-input-row"
            onSubmit={(event) => {
              event.preventDefault();
              handleSend();
            }}
          >
            <input
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="问我库存、缺料、选型…"
              aria-label="向 AI 提问"
            />
            <button type="submit" className="chat-send" disabled={isSending || !input.trim()}>
              发送
            </button>
          </form>
        ) : (
          <div className="chat-setup-row">
            <p>尚未配置 AI，先填写 API Key 就能开始对话。</p>
            <button type="button" className="secondary-button" onClick={onNeedSetup}>
              去配置 AI
            </button>
          </div>
        )}
      </aside>
    </>
  );
}