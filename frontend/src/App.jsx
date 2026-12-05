import { useEffect } from "react";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { Compass, ShieldQuestion } from "lucide-react";
import { ToastProvider } from "./components/Toast";
import { AuthProvider } from "./components/AuthProvider";
import PageTransition from "./components/PageTransition";
import GlowButton from "./components/ui/GlowButton";
import Logo from "./components/ui/Logo";
import Landing from "./pages/Landing";
import Dashboard from "./pages/Dashboard";
import Workspace from "./pages/Workspace";
import ClientQA from "./pages/ClientQA";

function ScrollManager() {
  const location = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname]);
  return null;
}

function NotFound() {
  return (
    <PageTransition className="relative flex min-h-dvh flex-col">
      <div className="flex h-[70px] items-center px-5 sm:px-8">
        <Logo />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <span className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
          <ShieldQuestion className="h-7 w-7" />
        </span>
        <p className="label-caps mb-3">404 · Off the map</p>
        <h1 className="max-w-md text-[34px] font-semibold leading-tight tracking-[-0.04em] text-white">
          This scope doesn&apos;t exist.
        </h1>
        <p className="mt-3 max-w-sm text-[13.5px] leading-relaxed text-ink-300">
          The link may have expired, or the brief was never created in this session.
        </p>
        <Link to="/dashboard" className="mt-7 inline-flex">
          <GlowButton icon={Compass} size="md">
            Back to the dashboard
          </GlowButton>
        </Link>
      </div>
    </PageTransition>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  return (
    <PageTransition key={location.pathname}>
      <Routes location={location}>
        <Route
          path="/"
          element={
            <PageTransition>
              <Landing />
            </PageTransition>
          }
        />
        <Route
          path="/dashboard"
          element={
            <PageTransition>
              <Dashboard />
            </PageTransition>
          }
        />
        <Route
          path="/workspace/:id"
          element={
            <PageTransition>
              <Workspace />
            </PageTransition>
          }
        />
        <Route
          path="/q/:token"
          element={
            <PageTransition>
              <ClientQA />
            </PageTransition>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </PageTransition>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <ScrollManager />
          <div className="app-bg" aria-hidden="true" />
          <AnimatedRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
