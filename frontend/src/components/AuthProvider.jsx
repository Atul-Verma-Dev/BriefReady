import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import AuthModal from "./AuthModal";
import { useToast } from "./Toast";

const AuthContext = createContext(null);
const EMAIL_KEY = "br_account_email";

export function AuthProvider({ children }) {
  const { toast } = useToast();
  const [email, setEmailState] = useState(() => {
    try {
      return window.localStorage.getItem(EMAIL_KEY) || null;
    } catch {
      return null;
    }
  });
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((response) => {
        if (cancelled) return;
        if (response?.email) {
          setEmailState(response.email);
          try {
            window.localStorage.setItem(EMAIL_KEY, response.email);
          } catch {
            /* ignore blocked storage */
          }
        }
      })
      .catch(() => {
        /* silent session is still valid */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openAuth = useCallback(() => setOpen(true), []);
  const closeAuth = useCallback(() => setOpen(false), []);

  const handleLinked = useCallback(
    (linkedEmail) => {
      setEmailState(linkedEmail);
      try {
        window.localStorage.setItem(EMAIL_KEY, linkedEmail);
      } catch {
        /* ignore */
      }
      toast({
        title: "Workspace claimed",
        description: `${linkedEmail} now owns this session's briefs.`,
        type: "success",
      });
    },
    [toast]
  );

  const value = useMemo(
    () => ({
      email,
      linked: Boolean(email),
      openAuth,
      closeAuth,
    }),
    [email, openAuth, closeAuth]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthModal open={open} onClose={closeAuth} onLinked={handleLinked} />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
