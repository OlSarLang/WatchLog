import { create } from 'zustand';

export interface Toast {
  id: number;
  msg: string;
  action?: { label: string; run: () => void };
}

export const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));

let nextId = 0;

export function toast(msg: string, action?: Toast['action'], ms = 4000) {
  const id = ++nextId;
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, msg, action }] }));
  setTimeout(() => dismissToast(id), ms);
}

export function dismissToast(id: number) {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}
