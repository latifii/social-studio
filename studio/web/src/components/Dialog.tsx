import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function Dialog({ title, children, onClose, variant = '' }: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  variant?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    node.querySelector<HTMLElement>('[data-focus]')?.focus();
    return () => node.close();
  }, []);
  return (
    <dialog ref={ref} className={'studio-dialog ' + variant} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div>
        <header><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="بستن"><X /></button></header>
        {children}
      </div>
    </dialog>
  );
}
