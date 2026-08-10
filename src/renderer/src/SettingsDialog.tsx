import {
  Cable,
  CheckCircle2,
  Eye,
  EyeOff,
  Gauge,
  Keyboard,
  KeyRound,
  LoaderCircle,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Save,
  Sun,
  Type,
  X,
  XCircle
} from "lucide-react";
import { useState } from "react";
import type { AppPreferences, ThemePreference } from "@shared/types";
import {
  providerDefinition,
  providerDefinitions,
  type ModelProviderId,
  type ProviderConnectionTestResponse,
  type ProviderConnectionUpdate,
  type ProviderModelListResponse
} from "@shared/providers";
import type { AppState } from "./app-model";
import { ProviderIcon } from "./ProviderIcon";
import { Button, Dialog, Field, IconButton, Switch } from "./ui";

interface Props {
  state: AppState;
  onClose: () => void;
  onChange: (preferences: AppPreferences) => void;
  onSaveProvider: (connection: ProviderConnectionUpdate) => Promise<boolean>;
  onTestProvider: (connection: ProviderConnectionUpdate) => Promise<ProviderConnectionTestResponse>;
  onPullModels: (connection: ProviderConnectionUpdate) => Promise<ProviderModelListResponse>;
}

type SettingsTab = "general" | "appearance" | "shortcuts";

type ConnectionFeedback = { kind: "success" | "error"; message: string };

export function SettingsDialog({ state, onClose, onChange, onSaveProvider, onTestProvider, onPullModels }: Props) {
  const [tab, setTab] = useState<SettingsTab>("general");
  const [provider, setProvider] = useState<ModelProviderId>(state.preferences.modelProvider);
  const [baseUrl, setBaseUrl] = useState(state.preferences.providerConfigs[state.preferences.modelProvider].baseUrl);
  const [apiVersion, setApiVersion] = useState(state.preferences.providerConfigs[state.preferences.modelProvider].apiVersion);
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingApiKey, setSavingApiKey] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [pullingModels, setPullingModels] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [connectionFeedback, setConnectionFeedback] = useState<ConnectionFeedback | null>(null);
  const preferences = state.preferences;
  const providerInfo = providerDefinition(provider);
  const isActiveProvider = provider === state.runtime?.modelProvider;
  const update = (patch: Partial<AppPreferences>) => onChange({ ...preferences, ...patch });
  const connection = (): ProviderConnectionUpdate => ({
    provider,
    baseUrl,
    apiVersion,
    apiKey: apiKey.trim() || undefined
  });
  const saveProvider = async (value: string | null | undefined) => {
    setSaveError(null);
    setConnectionFeedback(null);
    setSavingApiKey(true);
    const saved = await onSaveProvider({ provider, baseUrl, apiVersion, apiKey: value });
    if (saved) {
      setApiKey("");
      setConnectionFeedback({ kind: "success", message: `${providerInfo.shortName} 配置已保存` });
    }
    else setSaveError("连接失败，请检查 Base URL、API Key 和供应商响应格式。");
    setSavingApiKey(false);
  };

  const testConnection = async () => {
    setSaveError(null);
    setConnectionFeedback(null);
    setTestingConnection(true);
    try {
      const result = await onTestProvider(connection());
      setConnectionFeedback({
        kind: result.ok ? "success" : "error",
        message: result.ok
          ? `${result.message} · ${result.latencyMs} ms · ${result.modelCount} 个模型`
          : `连接失败 · ${result.latencyMs} ms · ${result.message}`
      });
    } catch (error) {
      setConnectionFeedback({ kind: "error", message: `连接失败 · ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setTestingConnection(false);
    }
  };

  const pullModels = async () => {
    setSaveError(null);
    setConnectionFeedback(null);
    setPullingModels(true);
    try {
      const result = await onPullModels(connection());
      setConnectionFeedback(result.source === "remote"
        ? { kind: "success", message: `已拉取 ${result.data.length} 个模型` }
        : { kind: "error", message: result.warning ?? "未能拉取远程模型列表" });
    } catch (error) {
      setConnectionFeedback({ kind: "error", message: `拉取失败 · ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setPullingModels(false);
    }
  };

  const chooseProvider = (nextProvider: ModelProviderId) => {
    const config = preferences.providerConfigs[nextProvider];
    setProvider(nextProvider);
    setBaseUrl(config.baseUrl);
    setApiVersion(config.apiVersion);
    setApiKey("");
    setSaveError(null);
    setConnectionFeedback(null);
  };

  const connectionBusy = savingApiKey || testingConnection || pullingModels;

  return (
    <Dialog className="settings-dialog" backdropClassName="settings-backdrop" labelledBy="settings-title" onClose={onClose}>
        <header className="settings-header">
          <div><span>qcode</span><h1 id="settings-title">设置</h1></div>
          <IconButton aria-label="关闭设置" onClick={onClose}><X size={17} /></IconButton>
        </header>
        <div className="settings-layout">
          <nav className="settings-nav" aria-label="设置分类">
            <SettingsNavButton active={tab === "general"} icon={<Cable size={16} />} label="供应商" onClick={() => setTab("general")} />
            <SettingsNavButton active={tab === "appearance"} icon={<Palette size={16} />} label="外观" onClick={() => setTab("appearance")} />
            <SettingsNavButton active={tab === "shortcuts"} icon={<Keyboard size={16} />} label="快捷键" onClick={() => setTab("shortcuts")} />
          </nav>
          <div className="settings-content">
            {tab === "general" && (
              <SettingsSection title="模型供应商" description="配置 API 连接。模型会在聊天输入框中自动拉取和选择。">
                <div className="settings-field provider-field">
                  <span>供应商</span>
                  <div className="provider-grid">
                    {providerDefinitions.map((candidate) => (
                      <button
                        type="button"
                        className={provider === candidate.id ? "selected" : ""}
                        aria-pressed={provider === candidate.id}
                        key={candidate.id}
                        onClick={() => chooseProvider(candidate.id)}
                      >
                        <ProviderIcon provider={candidate.id} />
                        <span>{candidate.shortName}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <Field className="settings-field" label="Base URL" description="使用兼容 OpenAI Responses API 的地址；模型目录从同一地址的 /models 自动拉取。">
                  <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder={providerInfo.defaultBaseUrl} spellCheck={false} />
                </Field>
                {provider === "azure-openai" && (
                  <label className="settings-field">
                    <span>API Version</span>
                    <input value={apiVersion} onChange={(event) => setApiVersion(event.target.value)} placeholder="2025-04-01-preview" spellCheck={false} />
                  </label>
                )}
                <div className="settings-field credential-field">
                  <span>API Key <em className={isActiveProvider && state.runtime?.hasApiKey ? "configured" : ""}>{isActiveProvider && state.runtime?.hasApiKey ? "已配置" : "保存后检测"}</em></span>
                  <div className="secret-input">
                    <KeyRound size={15} />
                    <input
                      type={showApiKey ? "text" : "password"}
                      value={apiKey}
                      onChange={(event) => setApiKey(event.target.value)}
                      placeholder={isActiveProvider && state.runtime?.hasApiKey ? "留空则保留现有 Key" : providerInfo.apiKeyPlaceholder}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button className="icon-button" type="button" aria-label={showApiKey ? "隐藏 API Key" : "显示 API Key"} onClick={() => setShowApiKey((visible) => !visible)}>{showApiKey ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                  </div>
                  <small>Key 使用系统安全存储加密，仅传给本机 app-server。{isActiveProvider && state.runtime?.hasApiKey && <button type="button" disabled={savingApiKey} onClick={() => void saveProvider(null)}>移除已保存的 Key</button>}</small>
                  {saveError && <small className="settings-save-error" role="alert">{saveError}</small>}
                </div>
                <div className="provider-actions settings-field">
                  <div>
                    <Button disabled={!baseUrl.trim() || connectionBusy} onClick={() => void testConnection()}>
                      {testingConnection ? <LoaderCircle className="spin" size={14} /> : <Gauge size={14} />} 测试连接
                    </Button>
                    <Button disabled={!baseUrl.trim() || connectionBusy} onClick={() => void pullModels()}>
                      {pullingModels ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />} 拉取模型列表
                    </Button>
                    <Button variant="primary" disabled={!baseUrl.trim() || connectionBusy} onClick={() => void saveProvider(apiKey.trim() || undefined)}>
                      {savingApiKey ? <LoaderCircle className="spin" size={14} /> : <Save size={14} />} {savingApiKey ? "正在保存…" : "保存"}
                    </Button>
                  </div>
                  {connectionFeedback && (
                    <div className={`connection-feedback ${connectionFeedback.kind}`} role="status" aria-live="polite">
                      {connectionFeedback.kind === "success" ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                      <span>{connectionFeedback.message}</span>
                    </div>
                  )}
                </div>
                <div className="settings-note"><Cable size={15} /><span>{isActiveProvider ? `已连接 ${providerInfo.shortName} · 已载入 ${state.models.length} 个模型` : `保存后切换到 ${providerInfo.shortName}`}</span></div>
              </SettingsSection>
            )}
            {tab === "appearance" && (
              <SettingsSection title="外观" description="更改会立即生效，并在下次启动时保留。">
                <div className="settings-field">
                  <span>主题</span>
                  <div className="theme-options">
                    <ThemeButton value="system" current={preferences.theme} icon={<Monitor size={18} />} label="跟随系统" onClick={(theme) => update({ theme })} />
                    <ThemeButton value="light" current={preferences.theme} icon={<Sun size={18} />} label="浅色" onClick={(theme) => update({ theme })} />
                    <ThemeButton value="dark" current={preferences.theme} icon={<Moon size={18} />} label="深色" onClick={(theme) => update({ theme })} />
                  </div>
                </div>
                <label className="settings-field">
                  <span>界面字体</span>
                  <select value={preferences.fontFamily} onChange={(event) => update({ fontFamily: event.target.value as AppPreferences["fontFamily"] })}>
                    <option value="system">系统默认</option>
                    <option value="sans">现代无衬线</option>
                    <option value="serif">衬线字体</option>
                    <option value="mono">等宽字体</option>
                  </select>
                </label>
                <label className="settings-field range-field">
                  <span>字号 <output>{preferences.fontSize}px</output></span>
                  <div><Type size={14} /><input type="range" min="11" max="16" step="1" value={preferences.fontSize} onChange={(event) => update({ fontSize: Number(event.target.value) })} /><Type size={19} /></div>
                </label>
                <div className="settings-toggle-row"><span><strong>减少动态效果</strong><small>关闭加载和状态切换动画。</small></span><Switch aria-label="减少动态效果" checked={preferences.reduceMotion} onCheckedChange={(reduceMotion) => update({ reduceMotion })} /></div>
              </SettingsSection>
            )}
            {tab === "shortcuts" && (
              <SettingsSection title="快捷键" description="在应用任何位置都可以使用这些快捷键。">
                <ShortcutRow label="打开设置" keys={["⌘", ","]} />
                <ShortcutRow label="新建任务" keys={["⌘", "N"]} />
                <ShortcutRow label="聚焦输入框" keys={["⌘", "K"]} />
                <ShortcutRow label="打开聊天" keys={["⌘", "1"]} />
                <ShortcutRow label="打开 Skills" keys={["⌘", "⇧", "S"]} />
                <ShortcutRow label="打开 MCP" keys={["⌘", "⇧", "M"]} />
                <ShortcutRow label="发送消息" keys={["↵"]} />
                <ShortcutRow label="消息内换行" keys={["⇧", "↵"]} />
              </SettingsSection>
            )}
          </div>
        </div>
        <footer className="settings-footer"><span>外观偏好自动保存；连接配置需点击保存</span><Button variant="primary" onClick={onClose}>完成</Button></footer>
    </Dialog>
  );
}

function SettingsNavButton({ active, icon, label, onClick }: { active: boolean; icon: React.ReactNode; label: string; onClick: () => void }) {
  return <button className={active ? "selected" : ""} onClick={onClick}>{icon}<span>{label}</span></button>;
}

function SettingsSection({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <section className="settings-section"><h2>{title}</h2><p>{description}</p><div className="settings-group">{children}</div></section>;
}

function ThemeButton({ value, current, icon, label, onClick }: { value: ThemePreference; current: ThemePreference; icon: React.ReactNode; label: string; onClick: (theme: ThemePreference) => void }) {
  return <button className={current === value ? "selected" : ""} aria-pressed={current === value} onClick={() => onClick(value)}>{icon}<span>{label}</span></button>;
}

function ShortcutRow({ label, keys }: { label: string; keys: string[] }) {
  return <div className="shortcut-row"><span>{label}</span><div>{keys.map((key, index) => <kbd key={`${key}-${index}`}>{key}</kbd>)}</div></div>;
}
