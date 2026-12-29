"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Search, UserRound, X } from "lucide-react";
import { Avatar } from "@heroui/react";
import { LevelBadge } from "@/components/level-badge";
import { defaultAvatarFor } from "@/lib/default-avatar";

type SearchUser = {
  id: string;
  handle: string | null;
  name: string;
  avatar_id: string | null;
  xp: number;
};

export function ProfileSearch({ onSelect, visible = true }: { onSelect: (userId: string) => void; visible?: boolean }) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [users, setUsers] = useState<SearchUser[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const trimmed = query.trim().replace(/^@/, "");
    if (trimmed.length < 1) {
      setUsers([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      void fetch(`/api/users/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal, cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((result) => {
          const next = (result?.users ?? []) as SearchUser[];
          setUsers(next);
          setActiveIndex(0);
          setOpen(true);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setExpanded(false);
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExpanded(false);
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded]);

  const showPanel = expanded && (loading || users.length > 0 || query.trim().length > 0);

  const choose = (userId: string) => {
    onSelect(userId);
    setQuery("");
    setUsers([]);
    setOpen(false);
    setExpanded(false);
    inputRef.current?.blur();
  };

  return (
    <div className="dashboard-profile-search" ref={rootRef} data-expanded={expanded || undefined} data-visible={visible || expanded ? "true" : "false"}>
      <motion.div
        className="dashboard-profile-search-shell"
        layout
        transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        <label className="sr-only" htmlFor="dashboard-profile-search-input">Buscar perfiles</label>
        <button type="button" className="dashboard-profile-search-open" aria-label="Buscar perfiles" aria-expanded={expanded} onClick={() => { setExpanded(true); requestAnimationFrame(() => inputRef.current?.focus()); }}><Search size={18} strokeWidth={1.9} aria-hidden="true" /></button>
        <Search className="dashboard-profile-search-icon" size={16} strokeWidth={1.9} aria-hidden="true" />
        <input
          ref={inputRef}
          id="dashboard-profile-search-input"
          className="dashboard-profile-search-input"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder={expanded ? "Buscar perfiles…" : "Buscar"}
          value={query}
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={users[activeIndex] ? `${listId}-${users[activeIndex].id}` : undefined}
          onFocus={() => setExpanded(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setExpanded(true);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActiveIndex((index) => Math.min(index + 1, Math.max(users.length - 1, 0)));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => Math.max(index - 1, 0));
            } else if (event.key === "Enter" && users[activeIndex]) {
              event.preventDefault();
              choose(users[activeIndex].id);
            }
          }}
        />
        <AnimatePresence>
          {expanded && query ? (
            <motion.button
              type="button"
              className="dashboard-profile-search-clear"
              aria-label="Limpiar búsqueda"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: reducedMotion ? 0 : 0.16 }}
              onClick={() => {
                setQuery("");
                setUsers([]);
                inputRef.current?.focus();
              }}
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
            </motion.button>
          ) : null}
        </AnimatePresence>
      </motion.div>

      <AnimatePresence>
        {showPanel ? (
          <motion.div
            className="dashboard-profile-search-panel"
            id={listId}
            role="listbox"
            aria-label="Resultados de perfiles"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {loading && users.length === 0 ? (
              <p className="dashboard-profile-search-empty">Buscando…</p>
            ) : users.length === 0 ? (
              <p className="dashboard-profile-search-empty">No encontramos perfiles</p>
            ) : (
              users.map((user, index) => {
                const avatar = user.avatar_id
                  ? `/api/auth/avatar?user=${encodeURIComponent(user.avatar_id)}`
                  : defaultAvatarFor(user.name);
                return (
                  <motion.button
                    type="button"
                    key={user.id}
                    id={`${listId}-${user.id}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className="dashboard-profile-search-row"
                    data-active={index === activeIndex || undefined}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.18, delay: reducedMotion ? 0 : index * 0.03 }}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(user.id)}
                  >
                    <Avatar size="sm" className="dashboard-profile-search-avatar" aria-hidden="true">
                      <Avatar.Image src={avatar} alt="" />
                      <Avatar.Fallback><UserRound size={16} /></Avatar.Fallback>
                    </Avatar>
                    <span className="dashboard-profile-search-identity">
                      <strong>
                        {user.name}
                        <LevelBadge xp={user.xp ?? 0} />
                      </strong>
                      {user.handle ? <small>@{user.handle}</small> : null}
                    </span>
                  </motion.button>
                );
              })
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
