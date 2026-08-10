export interface ArtifactRecord {
  path: string;
  purpose: string;
}

const ARTIFACT_PREFIX = "#artifact-";
const MARKDOWN_PATH = /((?:\.{0,2}\/|\/)?(?:[\p{L}\p{N}_.@+~-]+\/)*[\p{L}\p{N}_.@+~-]+\.md)(?![\p{L}\p{N}_])/gu;
const CODE_MARKDOWN_PATH = /`((?:\.{0,2}\/|\/)?(?:[\p{L}\p{N}_.@+~-]+\/)*[\p{L}\p{N}_.@+~-]+\.md)`/gu;

export function parseArtifactMessage(text: string, cwd?: string): { text: string; artifacts: ArtifactRecord[] } {
  const artifacts: ArtifactRecord[] = [];
  const cleaned = text.replace(/:codex-file-citation\{([^}]*)\}/g, (_match, body: string) => {
    const path = body.match(/path="([^"]+)"/)?.[1];
    const purpose = body.match(/purpose="([^"]+)"/)?.[1] ?? "output";
    if (path && !artifacts.some((item) => item.path === path)) artifacts.push({ path, purpose });
    return "";
  });
  const codeLinks: string[] = [];
  const linkedCodePaths = cleaned.replace(CODE_MARKDOWN_PATH, (match, rawPath: string) => {
    const link = artifactMarkdownLink(match.slice(1, -1), rawPath, cwd);
    if (!link) return match;
    const index = codeLinks.push(link) - 1;
    return `\uE000${index}\uE001`;
  });
  const linked = linkedCodePaths.replace(MARKDOWN_PATH, (match, rawPath: string, offset: number, source: string) => {
    if (alreadyLinked(source, offset, match.length) || insideInlineCode(source, offset)) return match;
    return artifactMarkdownLink(match, rawPath, cwd) ?? match;
  });
  const restored = linked.replace(/\uE000(\d+)\uE001/g, (match, index: string) => codeLinks[Number(index)] ?? match);
  return { text: restored.trim(), artifacts };
}

export function artifactHref(path: string): string {
  return `${ARTIFACT_PREFIX}${encodeURIComponent(path)}`;
}

export function artifactPathFromHref(href?: string): string | null {
  if (!href?.startsWith(ARTIFACT_PREFIX)) return null;
  try {
    return decodeURIComponent(href.slice(ARTIFACT_PREFIX.length));
  } catch {
    return null;
  }
}

function absoluteArtifactPath(path: string, cwd?: string): string | null {
  if (path.startsWith("/")) return path;
  if (!cwd?.startsWith("/")) return null;
  return `${cwd.replace(/\/+$/, "")}/${path.replace(/^\.\//, "")}`;
}

function artifactMarkdownLink(label: string, rawPath: string, cwd?: string): string | null {
  const path = absoluteArtifactPath(rawPath, cwd);
  if (!path) return null;
  const escaped = label.replaceAll("[", "\\[").replaceAll("]", "\\]");
  return `[${escaped}](${artifactHref(path)})`;
}

function alreadyLinked(source: string, offset: number, length: number): boolean {
  return source[offset - 1] === "[" && source.slice(offset + length, offset + length + 2) === "](";
}

function insideInlineCode(source: string, offset: number): boolean {
  return (source.slice(0, offset).match(/`/g)?.length ?? 0) % 2 === 1;
}
