import { Menu, type MenuItem } from "./ui";

export type ContextMenuItem = MenuItem;

interface Props {
  label: string;
  items: ContextMenuItem[];
  position: { x: number; y: number };
  returnFocus?: HTMLElement | null;
  onClose: () => void;
}

export function ContextMenu({ label, items, position, returnFocus, onClose }: Props) {
  return <Menu label={label} items={items} position={position} returnFocus={returnFocus} onClose={onClose} />;
}
