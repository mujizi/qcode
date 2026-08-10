import { useRef, type PointerEvent } from "react";

interface Props {
  side: "left" | "right";
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

export function PanelResizer({ side, value, min, max, onChange }: Props) {
  const drag = useRef<{ x: number; value: number } | null>(null);
  const clamp = (next: number) => Math.min(Math.max(next, min), Math.max(min, max));

  const finish = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    document.documentElement.classList.remove("panel-resizing");
  };

  return (
    <div
      className={`panel-resizer ${side}`}
      data-testid={`${side}-panel-resizer`}
      role="separator"
      aria-label={side === "left" ? "调整左侧栏宽度" : "调整右侧栏宽度"}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault();
        drag.current = { x: event.clientX, value };
        event.currentTarget.setPointerCapture(event.pointerId);
        document.documentElement.classList.add("panel-resizing");
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const delta = event.clientX - drag.current.x;
        onChange(clamp(drag.current.value + (side === "left" ? delta : -delta)));
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        onChange(clamp(value + direction * (side === "left" ? 16 : -16)));
      }}
    />
  );
}
