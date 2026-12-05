import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { ensureSession } from "./lib/session";

ensureSession();

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
