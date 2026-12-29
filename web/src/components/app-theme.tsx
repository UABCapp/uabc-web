"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { Capacitor } from "@capacitor/core";

const themeKey = "uabc-app-theme";

function syncNativeStatusBar(theme: "light" | "dark") {
  if (!Capacitor.isNativePlatform()) return;
  void import("@capacitor/status-bar")
    .then(({ StatusBar, Style }) => StatusBar.setStyle({ style: theme === "dark" ? Style.Dark : Style.Light }))
    .catch(() => { /* The web app also runs outside the iOS shell. */ });
}

export function getAppTheme(): "light" | "dark" {
  try { return window.localStorage.getItem(themeKey) === "dark" ? "dark" : "light"; }
  catch { return "light"; }
}

export function setAppTheme(theme: "light" | "dark") {
  try { window.localStorage.setItem(themeKey, theme); } catch { /* Private browsing can block storage. */ }
  document.documentElement.dataset.appTheme = theme;
  document.documentElement.dataset.theme = theme;
  syncNativeStatusBar(theme);
}

export function AppTheme() {
  const pathname = usePathname();
  useLayoutEffect(() => {
    const sync = () => {
      const adminHost = window.location.hostname === "admin.uabc.app" || window.location.hostname === "admin.localhost";
      if (adminHost || pathname.startsWith("/dashboard") || pathname.startsWith("/admin") || pathname.startsWith("/profile/") || pathname.startsWith("/profesor/") || /^\/status\/\d+$/.test(pathname)) setAppTheme(getAppTheme());
      else {
        delete document.documentElement.dataset.appTheme;
        delete document.documentElement.dataset.theme;
        syncNativeStatusBar("light");
      }
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [pathname]);
  return null;
}
