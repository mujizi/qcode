import { Check, ChevronDown, LoaderCircle, RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { providerDefinition, type ModelProviderId } from "@shared/providers";
import type { ModelRecord } from "./app-model";
import { ProviderIcon } from "./ProviderIcon";

interface Props {
  disabled: boolean;
  model: string;
  models: ModelRecord[];
  provider: ModelProviderId;
  reasoningEffort: string;
  onModelChange: (model: string) => void;
  onReasoningEffortChange: (effort: string) => void;
  onRefresh: () => Promise<void>;
}

const fallbackEfforts = ["none", "minimal", "low", "medium", "high", "xhigh"];

export function ModelPicker({
  disabled,
  model,
  models,
  provider,
  reasoningEffort,
  onModelChange,
  onReasoningEffortChange,
  onRefresh
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = models.find((candidate) => candidate.model === model || candidate.id === model);
  const supportedEfforts = selected?.supportedReasoningEfforts.map((option) => option.reasoningEffort) ?? [];
  const efforts = supportedEfforts.length > 0 ? supportedEfforts : fallbackEfforts;
  const visibleModels = useMemo(() => {
    const prefix = query.trim().toLocaleLowerCase();
    if (!prefix) return models.slice(0, 100);
    return models.filter((candidate) =>
      candidate.model.toLocaleLowerCase().startsWith(prefix)
      || candidate.displayName.toLocaleLowerCase().startsWith(prefix)
    ).slice(0, 100);
  }, [models, query]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!shellRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    requestAnimationFrame(() => searchRef.current?.focus());
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => setActiveIndex(0), [query]);

  const closeAndFocus = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const selectModel = (nextModel: string) => {
    onModelChange(nextModel);
    setQuery("");
    closeAndFocus();
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="model-picker" ref={shellRef}>
      <button
        ref={triggerRef}
        className="model-picker-trigger"
        type="button"
        aria-label="选择模型"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        title={model}
        onClick={() => setOpen((visible) => !visible)}
      >
        <ProviderIcon provider={provider} className="model-picker-provider-icon" />
        <span className="model-picker-name">{shortModelName(selected?.displayName || model)}</span>
        <small>{effortLabel(reasoningEffort)}</small>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="model-picker-popover">
          <div className="model-picker-heading">
            <ProviderIcon provider={provider} />
            <span><strong>{providerDefinition(provider).shortName}</strong><small>{models.length} 个模型</small></span>
            <button type="button" aria-label="刷新模型列表" title="刷新模型列表" disabled={refreshing} onClick={() => void refresh()}>
              {refreshing ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}
            </button>
          </div>
          <label className="model-search">
            <Search size={14} />
            <input
              ref={searchRef}
              role="combobox"
              aria-label="搜索模型"
              aria-autocomplete="list"
              aria-controls="model-options"
              aria-expanded="true"
              value={query}
              placeholder="输入模型 ID 前缀…"
              spellCheck={false}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") { event.preventDefault(); closeAndFocus(); }
                if (event.key === "ArrowDown") { event.preventDefault(); setActiveIndex((index) => Math.min(index + 1, visibleModels.length - 1)); }
                if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((index) => Math.max(index - 1, 0)); }
                if (event.key === "Enter" && visibleModels[activeIndex]) {
                  event.preventDefault();
                  selectModel(visibleModels[activeIndex].model);
                }
              }}
            />
          </label>
          <div className="model-options" id="model-options" role="listbox" aria-label="模型列表">
            {visibleModels.map((candidate, index) => (
              <button
                type="button"
                role="option"
                aria-selected={candidate.model === model}
                className={index === activeIndex ? "active" : ""}
                key={candidate.id}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectModel(candidate.model)}
              >
                <span><strong>{candidate.displayName}</strong><small>{candidate.model}</small></span>
                {candidate.model === model && <Check size={14} />}
              </button>
            ))}
            {visibleModels.length === 0 && <div className="model-empty">没有以前缀“{query.trim()}”开头的模型</div>}
          </div>
          <label className="reasoning-row">
            <span>推理强度</span>
            <select value={reasoningEffort} onChange={(event) => onReasoningEffortChange(event.target.value)}>
              {[...new Set([...efforts, reasoningEffort])].map((effort) => (
                <option value={effort} key={effort}>{effortLabel(effort)}</option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

function shortModelName(model: string): string {
  return model.split("/").pop() || model;
}

function effortLabel(effort: string): string {
  return ({ none: "无", minimal: "最小", low: "低", medium: "中", high: "高", xhigh: "超高" } as Record<string, string>)[effort] ?? effort;
}
