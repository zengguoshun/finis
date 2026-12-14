import { useEffect } from 'react';
import { useAppDispatch, useAppState } from '../state/store';

export default function Toast() {
  const { toast } = useAppState();
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => dispatch({ type: 'HIDE_TOAST' }), 3000);
    return () => clearTimeout(t);
  }, [toast, dispatch]);

  if (!toast) return null;
  return (
    <div className={`toast ${toast.kind}`} role="status">
      <span className="toast-ic">{toast.kind === 'ok' ? '✓' : '!'}</span>
      {toast.text}
    </div>
  );
}
