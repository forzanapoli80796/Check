import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);

if ("serviceWorker" in navigator) {
  if (import.meta.env.DEV) {
    // In the preview the offline cache only serves outdated code – remove it.
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((reg) => reg.unregister()));
    if ("caches" in window) caches.keys().then((keys) => keys.forEach((key) => caches.delete(key)));
  } else {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .catch((err) => console.error("SW registration failed:", err));
    });
  }
}
