import { useRef, useState } from "react";
import { Button, Dialog } from "./ui";

interface Props {
  title: string;
  initialValue: string;
  onClose: () => void;
  onSubmit: (name: string) => void | Promise<void>;
}

export function RenameDialog({ title, initialValue, onClose, onSubmit }: Props) {
  const [name, setName] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog className="rename-dialog" backdropClassName="rename-backdrop" labelledBy="rename-title" onClose={onClose} initialFocusRef={inputRef}>
      <form
        className="rename-form"
        onSubmit={(event) => {
          event.preventDefault();
          const value = name.trim();
          if (!value) return;
          onClose();
          void onSubmit(value);
        }}
      >
        <h2 id="rename-title">{title}</h2>
        <input ref={inputRef} value={name} onChange={(event) => setName(event.target.value)} aria-label="新名称" />
        <div className="rename-actions">
          <Button onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={!name.trim()}>保存</Button>
        </div>
      </form>
    </Dialog>
  );
}
