export interface SkillCommandMatch {
  query: string;
  start: number;
  end: number;
}

export function findSkillCommand(text: string, cursor: number): SkillCommandMatch | null {
  const beforeCursor = text.slice(0, cursor);
  const match = beforeCursor.match(/(?:^|\s)\/([^\s/]*)$/);
  if (!match) return null;
  const slashOffset = match[0].lastIndexOf("/");
  const start = beforeCursor.length - match[0].length + slashOffset;
  return { query: match[1], start, end: cursor };
}

export function removeSkillCommand(text: string, command: SkillCommandMatch): { text: string; cursor: number } {
  const next = `${text.slice(0, command.start)}${text.slice(command.end)}`;
  return { text: next, cursor: command.start };
}
