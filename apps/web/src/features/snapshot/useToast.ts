import { useCallback, useEffect, useState } from 'react';

const toastMs = 2500;
/** With a link in it, which takes longer to read and to reach (Toast.css). */
const actionMs = 7000;

export interface ToastState {
  readonly message: string | null;
  readonly id: number;
  /** The snapshot that was just denied without a reason, which the toast offers to add. */
  readonly unexplainedId: string | null;
}

/** One toast at a time; it clears itself after a moment. */
export function useToast(): ToastState & {
  readonly show: (message: string, unexplainedId?: string) => void;
} {
  const [toast, setToast] = useState<ToastState>({ message: null, id: 0, unexplainedId: null });
  useEffect(() => {
    if (toast.message === null) return undefined;
    const clear = (): void => {
      setToast((current) => (current.id === toast.id ? { ...current, message: null } : current));
    };
    const timer = setTimeout(clear, toast.unexplainedId === null ? toastMs : actionMs);
    return () => {
      clearTimeout(timer);
    };
  }, [toast]);
  const show = useCallback((message: string, unexplainedId?: string) => {
    setToast(({ id }) => ({ message, id: id + 1, unexplainedId: unexplainedId ?? null }));
  }, []);
  return { ...toast, show };
}
