"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const VISITOR_KEY = "dfus-reuven.monitor.visitor";
const SESSION_KEY = "dfus-reuven.monitor.session";
const LAST_SIGNAL_KEY = "dfus-reuven.monitor.last-signal";
const VISITOR_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function randomId() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

function storedId(storage: Storage, key: string, ttl = 0) {
  try {
    if (!ttl) {
      const existing = storage.getItem(key);
      if (existing) return existing;
      const id = randomId();
      storage.setItem(key, id);
      return id;
    }
    const now = Date.now();
    const existing = JSON.parse(storage.getItem(key) || "null") as { id?: string; expiresAt?: number } | null;
    if (existing?.id && Number(existing.expiresAt) > now) return existing.id;
    const id = randomId();
    storage.setItem(key, JSON.stringify({ id, expiresAt: now + ttl }));
    return id;
  } catch {
    return randomId();
  }
}

function recentlySent(path: string) {
  try {
    const existing = JSON.parse(sessionStorage.getItem(LAST_SIGNAL_KEY) || "null") as { path?: string; at?: number } | null;
    const duplicate = existing?.path === path && Date.now() - Number(existing?.at || 0) < 3000;
    if (!duplicate) sessionStorage.setItem(LAST_SIGNAL_KEY, JSON.stringify({ path, at: Date.now() }));
    return duplicate;
  } catch {
    return false;
  }
}

export default function VisitorSignal() {
  const pathname = usePathname();
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_ALLOW_INDEXING !== "true" || !pathname || pathname.startsWith("/admin") || recentlySent(pathname)) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 4000);
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
    void fetch(`${basePath}/api/visit-signal`, {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_id: randomId(),
        visitor_id: storedId(localStorage, VISITOR_KEY, VISITOR_TTL_MS),
        session_id: storedId(sessionStorage, SESSION_KEY),
        path: pathname,
        webdriver: navigator.webdriver === true,
      }),
      signal: controller.signal,
    }).catch(() => undefined).finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [pathname]);
  return null;
}
