import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  danger?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void | Promise<void>;
}

interface MenuProps {
  label: string;
  items: MenuItem[];
  position: { x: number; y: number };
  returnFocus?: HTMLElement | null;
  onClose: () => void;
}

export function Menu({ label, items, position, returnFocus, onClose }: MenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coordinates, setCoordinates] = useState(position);

  useLayoutEffect(() => {
    const rect = menuRef.current?.getBoundingClientRect();
    if (!rect) return;
    setCoordinates({
      x: Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8))
    });
  }, [position]);

  useEffect(() => {
    const menu = menuRef.current;
    menu?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')?.focus();
    const closeFromOutside = (event: PointerEvent) => {
      if (!menu?.contains(event.target as Node)) {
        onClose();
        requestAnimationFrame(() => returnFocus?.focus());
      }
    };
    window.addEventListener("pointerdown", closeFromOutside);
    return () => window.removeEventListener("pointerdown", closeFromOutside);
  }, [onClose, returnFocus]);

  const close = () => {
    onClose();
    requestAnimationFrame(() => returnFocus?.focus());
  };

  const buttons = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? []);
  const moveFocus = (direction: 1 | -1) => {
    const options = buttons();
    if (!options.length) return;
    const current = options.indexOf(document.activeElement as HTMLButtonElement);
    options[(current + direction + options.length) % options.length]?.focus();
  };

  return createPortal(
    <div
      ref={menuRef}
      className="context-menu"
      data-testid="context-menu"
      role="menu"
      aria-label={label}
      style={{ left: coordinates.x, top: coordinates.y }}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") { event.preventDefault(); moveFocus(1); }
        if (event.key === "ArrowUp") { event.preventDefault(); moveFocus(-1); }
        if (event.key === "Home") { event.preventDefault(); buttons()[0]?.focus(); }
        if (event.key === "End") { event.preventDefault(); buttons().at(-1)?.focus(); }
        if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); close(); }
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          className={`${item.danger ? "danger" : ""}${item.separatorBefore ? " separated" : ""}`}
          role="menuitem"
          type="button"
          disabled={item.disabled}
          title={item.title}
          onClick={() => {
            if (item.disabled) return;
            close();
            void item.onSelect();
          }}
        >
          {item.icon}<span>{item.label}</span>
        </button>
      ))}
    </div>,
    document.body
  );
}
