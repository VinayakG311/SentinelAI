/**
 * hooks/useToast.jsx
 * ------------------
 * Lightweight toast notification system.
 * Provides a context + hook so any component can show toasts
 * without prop-drilling.
 */

import { createContext, useContext, useState, useCallback } from 'react';
import { CheckCircle, XCircle } from 'lucide-react';

const ToastCtx = createContext(null);

let _id = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const show = useCallback((message, type = 'success') => {
    const id = ++_id;
    setToasts((t) => [...t, { id, message, type }]);
    // Auto-dismiss after 3 seconds
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3000);
  }, []);

  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`}>
            {t.type === 'success'
              ? <CheckCircle size={15} color="var(--green)" />
              : <XCircle size={15} color="var(--red)" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Call `const toast = useToast()` then `toast('Saved!', 'success')`. */
export const useToast = () => useContext(ToastCtx);
