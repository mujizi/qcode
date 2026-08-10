import { Check, Copy, ExternalLink, Pencil, Save, X } from "lucide-react";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import type { ArtifactRecord } from "./artifact-links";
import type { TextFileRecord } from "@shared/types";

interface Props {
  artifact: ArtifactRecord;
  onOpenPath: (path: string) => void;
  onRead: (path: string) => Promise<TextFileRecord>;
  onWrite: (path: string, text: string) => Promise<TextFileRecord>;
}

export function MarkdownArtifactDetails({ artifact, onOpenPath, onRead, onWrite }: Props) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setEditing(false);
    setError(null);
    void onRead(artifact.path).then((file) => {
      if (cancelled) return;
      setText(file.text);
      setDraft(file.text);
    }).catch((reason) => {
      if (!cancelled) setError(errorMessage(reason));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [artifact.path, onRead]);

  const copy = async () => {
    await window.desktop.clipboard.writeText(editing ? draft : text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_500);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const file = await onWrite(artifact.path, draft);
      setText(file.text);
      setDraft(file.text);
      setEditing(false);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  };

  return <div className="artifact-detail">
    <div className="artifact-toolbar">
      <button onClick={() => void copy()}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "已复制" : "复制"}</button>
      {editing
        ? <><button onClick={() => { setDraft(text); setEditing(false); }}><X size={14} />取消</button><button className="primary" disabled={saving || draft === text} onClick={() => void save()}><Save size={14} />{saving ? "保存中…" : "保存"}</button></>
        : <button onClick={() => setEditing(true)} disabled={loading || Boolean(error)}><Pencil size={14} />编辑</button>}
      <button title="在 Finder 中显示" aria-label="在 Finder 中显示" onClick={() => onOpenPath(artifact.path)}><ExternalLink size={14} /></button>
    </div>
    <div className="artifact-path" title={artifact.path}>{artifact.path}</div>
    {error && <div className="detail-error" role="alert">{error}</div>}
    {loading ? <p className="detail-empty">正在读取 Markdown…</p> : editing
      ? <textarea className="artifact-editor" aria-label="编辑 Markdown" value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck={false} />
      : <article className="artifact-markdown"><ReactMarkdown>{text}</ReactMarkdown></article>}
  </div>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
