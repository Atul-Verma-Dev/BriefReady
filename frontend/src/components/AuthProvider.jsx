import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "../lib/api";
import { clearSession, renewSession } from "../lib/session";
import AuthModal from "./AuthModal";
import NameModal from "./NameModal";
import { useToast } from "./Toast";

const AuthContext = createContext(null);
const EMAIL_KEY = "br_account_email";
const NAME_KEY = "br_account_name";
const ASKED_KEY = "br_name_asked";

function readStorage(key) {
  try {
    return window.localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* ignore blocked storage */
  }
}

function readAsked() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ASKED_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Once we have asked for a name for an account, never ask again in this browser. */
function markAsked(email) {
  if (!email) return;
  const key = String(email).toLowerCase();
  const asked = readAsked();
  if (asked.includes(key)) return;
  try {
    window.localStorage.setItem(ASKED_KEY, JSON.stringify([...asked, key]));
  } catch {
    /* ignore blocked storage */
  }
}

function wasAsked(email) {
  if (!email) return false;
  return readAsked().includes(String(email).toLowerCase());
}

export function AuthProvider({ children }) {
  const { toast } = useToast();
  const [email, setEmailState] = useState(() => readStorage(EMAIL_KEY));
  const [name, setNameState] = useState(() => readStorage(NAME_KEY));
  const [open, setOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const promptedRef = useRef(false);
  const switchingRef = useRef(false);
  const emailRef = useRef(email);

  useEffect(() => {
    emailRef.current = email;
  }, [email]);

  const applyIdentity = useCallback((nextEmail, nextName) => {
    const key = nextEmail ? String(nextEmail).toLowerCase() : null;
    const previous = emailRef.current ? String(emailRef.current).toLowerCase() : null;
    const sameAccount = Boolean(key && previous && key === previous);

    if (nextEmail) {
      emailRef.current = nextEmail;
      setEmailState(nextEmail);
      writeStorage(EMAIL_KEY, nextEmail);
    }
    if (nextName) {
      setNameState(nextName);
      writeStorage(NAME_KEY, nextName);
      markAsked(nextEmail);
    } else if (!sameAccount) {
      // Only a different account clears the cached name; a transient miss from
      // the API must not wipe a name we already saved for this person.
      setNameState(null);
      writeStorage(NAME_KEY, null);
    }
  }, []);

  const needsName = useCallback((identity, delay = 0) => {
    if (!identity?.email || identity?.name) return false;
    if (promptedRef.current || wasAsked(identity.email)) return false;
    promptedRef.current = true;
    if (delay > 0) setTimeout(() => setNameOpen(true), delay);
    else setNameOpen(true);
    return true;
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((response) => {
        if (cancelled || !response) return;
        if (response.email) applyIdentity(response.email, response.name || null);
        needsName(response);
      })
      .catch(() => {
        /* silent session is still valid */
      });
    return () => {
      cancelled = true;
    };
  }, [applyIdentity, needsName]);

  const openAuth = useCallback(() => setOpen(true), []);
  const closeAuth = useCallback(() => {
    // Closing without verifying must leave the current session untouched.
    switchingRef.current = false;
    setOpen(false);
  }, []);
  const closeName = useCallback(() => {
    markAsked(emailRef.current);
    setNameOpen(false);
  }, []);

  const handleLinked = useCallback(
    async (linkedEmail) => {
      setEmailState(linkedEmail);
      writeStorage(EMAIL_KEY, linkedEmail);

      if (switchingRef.current) {
        // Switch Account: the old identity was already detached and the session
        // renewed, so this claim belongs to the new account only.
        switchingRef.current = false;
        toast({
          title: "Account switched",
          description: `Signed in as ${linkedEmail}. Loading that workspace…`,
          type: "success",
        });
        setTimeout(() => window.location.assign("/dashboard"), 1200);
        return;
      }

      toast({
        title: "Workspace saved & synced",
        description: `${linkedEmail} now owns this workspace. Existing briefs were merged, not overwritten.`,
        type: "success",
      });

      try {
        const identity = await api.me();
        if (identity?.name) {
          setNameState(identity.name);
          writeStorage(NAME_KEY, identity.name);
          markAsked(identity.email || linkedEmail);
        } else if (identity?.email) {
          needsName(identity, 1700);
        }
      } catch {
        needsName({ email: linkedEmail }, 1700);
      }
    },
    [needsName, toast]
  );

  const saveName = useCallback(
    async (raw) => {
      const clean = String(raw || "").trim();
      if (clean.length < 2) {
        throw new Error("Use at least two characters so we know what to call you.");
      }
      const response = await api.saveName(clean);
      const saved = response?.name || clean;
      setNameState(saved);
      writeStorage(NAME_KEY, saved);
      markAsked(response?.email || emailRef.current);
      setNameOpen(false);
      toast({
        title: "Name saved",
        description: `Your workspace is now labeled ${saved}'s Workspace.`,
        type: "success",
      });
      return saved;
    },
    [toast]
  );

  /**
   * Switch Account only opens the OTP modal. Nothing about the current session is
   * touched until a code is actually verified, so cancelling is a true no-op.
   */
  const switchAccount = useCallback(() => {
    switchingRef.current = true;
    setOpen(true);
  }, []);

  /**
   * Called right before a code is verified. When the person is switching, the code
   * is pre-flighted first (claim: false), and only a good code detaches the old
   * identity and mints a fresh anonymous session so the new account can only ever
   * claim its own workspace. A wrong code throws a 400 here before anything is
   * touched. Verifying the same email keeps the current session intact.
   */
  const prepareSwitch = useCallback(async (nextEmail, code) => {
    if (!switchingRef.current) return;
    const target = nextEmail ? String(nextEmail).toLowerCase() : null;
    const current = emailRef.current ? String(emailRef.current).toLowerCase() : null;
    if (target && current && target === current) return;

    // Prove the code FIRST, on a path that only reads: a wrong or expired code
    // comes back as a 400 and the signed-in workspace is left exactly as it was.
    // Only a verified code is allowed to detach the old identity.
    await api.checkOtp(target || "", code || "");

    try {
      await api.signOut();
    } catch {
      /* an unreachable API must not block the switch */
    }
    renewSession();
    emailRef.current = null;
    setEmailState(null);
    setNameState(null);
    writeStorage(EMAIL_KEY, null);
    writeStorage(NAME_KEY, null);
    promptedRef.current = false;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.signOut();
    } catch {
      /* a dead API must never trap someone in a signed-in state */
    }
    emailRef.current = null;
    setEmailState(null);
    setNameState(null);
    writeStorage(EMAIL_KEY, null);
    writeStorage(NAME_KEY, null);
    try {
      window.localStorage.removeItem(ASKED_KEY);
    } catch {
      /* ignore blocked storage */
    }
    clearSession();
    // A hard reload drops every in-memory project and starts a fresh silent session.
    window.location.assign("/");
  }, []);

  const value = useMemo(
    () => ({
      email,
      name,
      linked: Boolean(email),
      needsName: Boolean(email) && !name,
      openAuth,
      closeAuth,
      saveName,
      closeName,
      signOut,
      switchAccount,
      prepareSwitch,
    }),
    [
      email,
      name,
      openAuth,
      closeAuth,
      saveName,
      closeName,
      signOut,
      switchAccount,
      prepareSwitch,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthModal
        open={open}
        onClose={closeAuth}
        onLinked={handleLinked}
        beforeVerify={prepareSwitch}
      />
      <NameModal open={nameOpen} onClose={closeName} onSave={saveName} />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
