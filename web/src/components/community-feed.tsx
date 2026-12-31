"use client";

import { useEffect, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Avatar, Button, Dropdown } from "@heroui/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { play } from "cuelume";
import { ArrowLeft, BarChart3, ChartColumn, Ellipsis, Flag, Heart, MessageCircle, Pin, PinOff, RefreshCw, Send, Trash2, UserPlus, UserRound, X } from "lucide-react";
import type { FeedPoll, FeedPostRow } from "@/lib/db";
import { defaultAvatarFor } from "@/lib/default-avatar";
import { SavedScheduleCalendar } from "@/components/saved-schedule-calendar";
import { MediaFilesPicker, MediaFilesPreviews, MediaGallery, pasteAttachedImages } from "@/components/media-attachments";
import { FeedProfilePreview } from "@/components/feed-profile-preview";
import { campusCoverage } from "@/lib/campus-coverage";
import { firstHttpUrl } from "@/lib/feed-links";
import { FeedMarkdown } from "@/components/feed-markdown";
import { accentCssVars } from "@/lib/profile-accents";
import { publicPostPath } from "@/lib/dashboard-routes";
import type { Bundle } from "@/lib/scheduler";
import { activitiesAround } from "@/lib/school-calendar";
import { LevelBadge } from "@/components/level-badge";
import { canModerateMessages, isTechnicalStaff, technicalStaffPinLabel } from "@/lib/staff";
import { FEED_COMMENT_BODY_MAX, FEED_POST_BODY_MAX } from "@/lib/feed-limits";
import { insertAtRange, restoreCaret, selectionRangeFrom, type CaretRange } from "@/lib/caret-text";

function rememberCaret(range: { current: CaretRange | null }, event: { currentTarget: { selectionStart: number | null; selectionEnd: number | null } }) {
  range.current = selectionRangeFrom(event.currentTarget);
}

function insertEmojiAtCaret(
  setValue: (updater: (value: string) => string) => void,
  fieldRef: { current: HTMLInputElement | HTMLTextAreaElement | null },
  range: { current: CaretRange | null },
  max: number,
) {
  return (emoji: string) => {
    setValue((value) => {
      const field = fieldRef.current;
      const live = field && document.activeElement === field ? selectionRangeFrom(field) : range.current;
      const next = insertAtRange(value, emoji, live, max);
      range.current = { start: next.caret, end: next.caret };
      requestAnimationFrame(() => restoreCaret(fieldRef.current, next.caret));
      return next.value;
    });
  };
}

export type FeedPost = FeedPostRow;
type FeedComment = { id: string; user_id: string; parent_id: string | null; body: string; media_json: string; created_at: string; author: string; handle: string | null; avatar_id: string | null; author_xp: number; favorite_color?: string | null; mine: number; likes: number; liked: number };
export type FeedFocus = { postId: string; commentId: string | null; token: number };
type Destination = "profesores" | "marketplace" | "comida";
export type RecentChange = { hash: string; title: string; committedAt: string; reporter?: { userId: string; handle: string } | null };

function PeriodsCard() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Tijuana", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)?.value).join("-");
  const { next, current, previous } = activitiesAround(today);

  return <section className="feed-periods" aria-label="Periodos escolares">
    <h2>Periodos</h2>
    <div className="feed-periods-timeline">
      <svg className="feed-periods-path" viewBox="0 0 238 240" preserveAspectRatio="none" fill="none" aria-hidden="true"><path d="M18 40 C18 80 52 80 52 120 S18 160 18 200" /></svg>
      <ol>
        <li data-state="next"><span>Próximo</span><strong>{next?.title ?? "Por confirmar"}</strong><small>{next?.dates ?? ""}</small></li>
        <li data-state="current"><span>Ahora</span><strong>{current?.title ?? "Sin actividad marcada"}</strong><small>{current?.dates ?? "Hoy"}</small></li>
        <li data-state="past"><span>Anterior</span><strong>{previous?.title ?? "Sin registro"}</strong><small>{previous?.dates ?? ""}</small></li>
      </ol>
    </div>
  </section>;
}

function CampusCoverageCard() {
  return <section className="feed-coverage" aria-label="Cobertura por campus">
    <div className="feed-coverage-head">
      <h2>Cobertura</h2>
      <img className="feed-coverage-logo" src="/uabc-app-logo-white.png" alt="UABC.app" width="2020" height="778" />
    </div>
    <div className="feed-coverage-panel">
      <ul>
        {campusCoverage.map(({ name, percent }) => <li key={name}>
          <div className="feed-coverage-meta"><span>{name}</span><strong>{percent}%</strong></div>
          <div className="feed-coverage-track" aria-hidden="true"><span className="feed-coverage-fill" style={{ width: `${percent}%` }} /></div>
        </li>)}
      </ul>
    </div>
  </section>;
}

type FeedSuggestion = {
  id: string;
  name: string;
  username: string | null;
  avatar_id: string | null;
  xp: number;
};

function FeedSuggestionsCard({ onOpenProfile }: { onOpenProfile: (userId: string, anchor: HTMLElement) => void }) {
  const [suggestions, setSuggestions] = useState<FeedSuggestion[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  async function loadSuggestions(exclude: string[] = []) {
    const params = new URLSearchParams({ limit: "5" });
    exclude.forEach((id) => params.append("exclude", id));
    const response = await fetch(`/api/friends/suggestions?${params}`, { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json() as { suggestions?: FeedSuggestion[] };
    setSuggestions((data.suggestions ?? []).slice(0, 5));
  }

  useEffect(() => {
    void loadSuggestions().finally(() => setLoading(false));
  }, []);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setMessage("");
    try {
      await loadSuggestions(suggestions.map((person) => person.id));
    } finally {
      setRefreshing(false);
    }
  }

  async function sendRequest(targetId: string) {
    const response = await fetch("/api/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: targetId }),
    }).catch(() => null);
    if (!response?.ok) {
      const result = await response?.json().catch(() => null) as { error?: string } | null;
      setMessage(result?.error ?? "No pudimos enviar la solicitud.");
      return;
    }
    setSuggestions((current) => current.filter((item) => item.id !== targetId));
    setMessage("Solicitud enviada.");
  }

  return <section className="feed-suggestions" aria-label="Sugerencias de amigos">
    <div className="feed-suggestions-head">
      <h2>Sugerencias</h2>
      <button type="button" className="feed-suggestions-refresh" aria-label="Actualizar sugerencias" title="Actualizar" disabled={refreshing} onClick={() => void refresh()}>
        <RefreshCw size={16} data-spin={refreshing || undefined} />
      </button>
    </div>
    {loading ? <p className="feed-suggestions-empty">Cargando sugerencias…</p> : suggestions.length ? <ul className="profile-wall-suggestion-list">
      {suggestions.map((person) => <li key={person.id} className="profile-wall-suggestion">
        <button type="button" className="profile-wall-suggestion-pfp-button" aria-label={`Ver perfil de ${person.name}`} onClick={(event) => onOpenProfile(person.id, event.currentTarget)}>
          <img
            className="profile-wall-suggestion-pfp"
            src={person.avatar_id ? `/api/auth/avatar?user=${encodeURIComponent(person.avatar_id)}` : defaultAvatarFor(person.name)}
            alt=""
            width={48}
            height={48}
            loading="lazy"
            decoding="async"
          />
        </button>
        <div className="profile-wall-suggestion-body">
          <button type="button" className="profile-wall-suggestion-head" onClick={(event) => onOpenProfile(person.id, event.currentTarget)}>
            <strong title={person.name}>{person.name}</strong>
            <LevelBadge xp={person.xp ?? 0} />
          </button>
          <Button size="sm" variant="outline" className="profile-wall-suggestion-add" onPress={() => void sendRequest(person.id)}><UserPlus size={14} />Agregar</Button>
        </div>
      </li>)}
    </ul> : <p className="feed-suggestions-empty">No hay sugerencias por ahora.</p>}
    {message && <p className="feed-suggestions-message" role="status">{message}</p>}
  </section>;
}

function changeAge(value: string, now: number) {
  const seconds = Math.max(1, Math.floor((now - new Date(value).getTime()) / 1000));
  if (!Number.isFinite(seconds)) return "hace un momento";
  if (seconds < 60) return `hace ${seconds}s`;
  if (seconds < 3600) return `hace ${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `hace ${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `hace ${Math.floor(seconds / 86400)}d`;
  return `hace ${Math.floor(seconds / 604800)}sem`;
}

function RecentUpdates({ changes, onOpenProfile }: { changes: RecentChange[]; onOpenProfile: (userId: string, anchor: HTMLElement) => void }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!changes.length) return null;
  return <aside className="feed-updates" aria-label="Actualizaciones recientes">
    <h2>Actualizaciones</h2>
    <ol>{changes.slice(0, 4).map((change) => <li key={change.hash}>
      <time dateTime={change.committedAt}>{now === null ? "hace un momento" : changeAge(change.committedAt, now)}</time>
      <p>{change.title.charAt(0).toLocaleUpperCase("es-MX") + change.title.slice(1)}</p>
      {change.reporter && <div className="feed-update-reporter">Reported by: <button type="button" onClick={(event) => onOpenProfile(change.reporter!.userId, event.currentTarget)}>@{change.reporter.handle}</button></div>}
    </li>)}</ol>
  </aside>;
}

function FeedInfoCarousel({ recentChanges, onOpenProfile }: { recentChanges: RecentChange[]; onOpenProfile: (userId: string, anchor: HTMLElement) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [slide, setSlide] = useState(0);
  const [extra, setExtra] = useState<"coverage" | "updates">("coverage");
  const reducedMotion = useReducedMotion();
  const titles = ["Periodos", "Sugerencias", "Cobertura y actualizaciones"];

  return <aside className="feed-sidebar" aria-label="Información del feed">
    <div className="feed-info-track" ref={track} onScroll={(event) => {
      const width = event.currentTarget.clientWidth;
      if (width) setSlide(Math.max(0, Math.min(titles.length - 1, Math.round(event.currentTarget.scrollLeft / width))));
    }}>
      <PeriodsCard />
      <FeedSuggestionsCard onOpenProfile={onOpenProfile} />
      <div className="feed-info-extra" data-active={extra}>
        {recentChanges.length > 0 && <div className="feed-info-extra-tabs" aria-label="Más información">
          <button type="button" aria-pressed={extra === "coverage"} onClick={() => setExtra("coverage")}>Cobertura</button>
          <button type="button" aria-pressed={extra === "updates"} onClick={() => setExtra("updates")}>Actualizaciones</button>
        </div>}
        <CampusCoverageCard />
        <RecentUpdates changes={recentChanges} onOpenProfile={onOpenProfile} />
      </div>
    </div>
    <div className="feed-info-dots" aria-label="Páginas de información">
      {titles.map((title, index) => <button key={title} type="button" aria-label={`Ver ${title}`} aria-current={slide === index ? "true" : undefined} onClick={() => track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: reducedMotion ? "auto" : "smooth" })} />)}
    </div>
  </aside>;
}

function FeedAvatar({ name, avatarId, own = false, hasAvatar = false }: { name: string; avatarId?: string | null; own?: boolean; hasAvatar?: boolean }) {
  const image = avatarId ? "/api/auth/avatar?user=" + encodeURIComponent(avatarId) : own && hasAvatar ? "/api/auth/avatar" : null;
  return <Avatar size="sm" className="feed-avatar"><Avatar.Image src={image ?? defaultAvatarFor(name)} alt="" /><Avatar.Fallback><UserRound size={18} aria-hidden="true" /></Avatar.Fallback></Avatar>;
}

const autoMediaCaption = /^(Compartió una foto|Compartió un archivo)$/;

function visiblePostBody(body: string, mediaJson?: string | null) {
  const text = body.trim();
  if (!text) return "";
  if (!autoMediaCaption.test(text)) return text;
  try {
    const media = JSON.parse(mediaJson || "[]") as unknown[];
    if (Array.isArray(media) && media.length > 0) return "";
  } catch { /* keep original text */ }
  return text;
}

function PostText({ body, onOpenProfile }: { body: string; onOpenProfile: (userId: string, anchor: HTMLElement) => void }) {
  return <FeedMarkdown body={body} onOpenProfile={onOpenProfile} />;
}

type LinkPreviewData = {
  url: string;
  host: string;
  title: string;
  description: string | null;
  image: string | null;
  siteName: string | null;
};

function LinkPreviewCard({ url }: { url: string }) {
  const [preview, setPreview] = useState<LinkPreviewData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setPreview(null);
    setFailed(false);
    void fetch(`/api/link-preview?url=${encodeURIComponent(url)}`, { cache: "force-cache" })
      .then(async (response) => {
        if (!response.ok) throw new Error("preview unavailable");
        return response.json() as Promise<LinkPreviewData>;
      })
      .then((data) => { if (current) setPreview(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [url]);

  if (!preview || failed) return null;
  return <a className="feed-link-preview" href={preview.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir enlace a ${preview.host}`}>
    {preview.image && <span className="feed-link-preview-media"><img src={preview.image} alt="" referrerPolicy="no-referrer" loading="lazy" /></span>}
    <span className="feed-link-preview-copy">
      <small>{preview.siteName || preview.host}</small>
      <strong>{preview.title}</strong>
      {preview.description && <span>{preview.description}</span>}
    </span>
  </a>;
}

function timeAgo(value: string) {
  const date = new Date(value.replace(" ", "T") + "Z");
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "ahora";
  if (minutes < 60) return minutes + " min";
  if (minutes < 1440) return Math.floor(minutes / 60) + " h";
  if (minutes < 10080) return Math.floor(minutes / 1440) + " d";
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" }).format(date);
}

function FeedPollBlock({ poll, postId, onVoted }: {
  poll: FeedPoll;
  postId: string;
  onVoted: (poll: FeedPoll) => void;
}) {
  const [busy, setBusy] = useState(false);
  const voted = Boolean(poll.votedOptionId);

  async function vote(optionId: string) {
    if (voted || busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/feed/${encodeURIComponent(postId)}/poll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionId }),
      });
      const result = await response.json().catch(() => null) as { poll?: FeedPoll; error?: string } | null;
      if (!response.ok || !result?.poll) throw new Error(result?.error ?? "No pudimos registrar tu voto.");
      onVoted(result.poll);
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch {
      play("error", { theme: "bubble", emphasis: "subtle" });
    } finally {
      setBusy(false);
    }
  }

  return <div className="feed-poll" data-prevent-post-open="" data-voted={voted || undefined}>
    {poll.options.map((option) => {
      const percent = voted && poll.totalVotes > 0 ? Math.round((100 * option.votes) / poll.totalVotes) : 0;
      const selected = poll.votedOptionId === option.id;
      return <button
        key={option.id}
        type="button"
        className="feed-poll-option"
        data-selected={selected || undefined}
        disabled={voted || busy}
        aria-pressed={selected}
        onClick={() => void vote(option.id)}
      >
        {voted && <span className="feed-poll-fill" style={{ width: `${percent}%` }} aria-hidden="true" />}
        <span className="feed-poll-label">{option.label}</span>
        {voted && <span className="feed-poll-meta">{percent}%</span>}
      </button>;
    })}
    {voted && <p className="feed-poll-total">{poll.totalVotes} {poll.totalVotes === 1 ? "voto" : "votos"}</p>}
  </div>;
}

export function FeedPostCard({ post, username, hasAvatar, viewerId, viewerRole, focus, onUpdate, onRemove, onOpenProfile, startOpen = false, routeDetailOpen = false, onDetailChange }: {
  post: FeedPost; username: string; hasAvatar: boolean;
  viewerId?: string;
  viewerRole?: string;
  focus?: FeedFocus;
  onUpdate: (id: string, changes: Partial<FeedPost>) => void;
  onRemove?: (id: string) => void;
  onOpenProfile: (userId: string, anchor: HTMLElement) => void;
  startOpen?: boolean;
  routeDetailOpen?: boolean;
  onDetailChange?: (postId: string, open: boolean) => void;
}) {
  const reducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);
  const commentSelection = useRef<CaretRange | null>(null);
  const [commentOpen, setCommentOpen] = useState(startOpen);
  const [comments, setComments] = useState<FeedComment[]>([]);
  const [commentText, setCommentText] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; author: string } | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [sendingComment, setSendingComment] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [liking, setLiking] = useState(false);
  const [managing, setManaging] = useState(false);
  const [reportMessage, setReportMessage] = useState("");
  const [reportStatus, setReportStatus] = useState<"success" | "error">("success");
  const [detailOpen, setDetailOpen] = useState(routeDetailOpen);
  const previousDetailUrl = useRef<string | null>(null);
  const ignoreCardClickUntil = useRef(0);
  const previewUrl = firstHttpUrl(post.body);
  const isOwn = Boolean(viewerId && post.user_id === viewerId);
  const staff = isTechnicalStaff(viewerRole);
  const canModerate = canModerateMessages(viewerRole);
  const canDeletePost = isOwn || staff || canModerate;
  const staffPinned = Boolean(post.staff_pinned);
  const accentStyle = accentCssVars("post", post.favorite_color);

  function closeDetail() {
    ignoreCardClickUntil.current = Date.now() + 450;
    setDetailOpen(false);
    if (onDetailChange) onDetailChange(post.id, false);
    else if (previousDetailUrl.current) {
      window.history.replaceState(null, "", previousDetailUrl.current);
      previousDetailUrl.current = null;
    }
  }

  function openDetail() {
    setDetailOpen(true);
    if (onDetailChange) onDetailChange(post.id, true);
    else {
      previousDetailUrl.current = window.location.pathname + window.location.search;
      window.history.pushState({ dashboardRoute: { kind: "post", id: post.id } }, "", publicPostPath(post.public_number));
    }
    void loadComments();
  }

  useEffect(() => { setDetailOpen(routeDetailOpen); }, [routeDetailOpen]);
  useEffect(() => {
    if (onDetailChange) return;
    const onBack = () => {
      if (window.location.pathname !== publicPostPath(post.public_number)) {
        previousDetailUrl.current = null;
        setDetailOpen(false);
      }
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [onDetailChange, post.id, post.public_number]);

  function onCardActivate(event: ReactMouseEvent) {
    if (Date.now() < ignoreCardClickUntil.current) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, label, video, [role='menu'], [role='menuitem'], [data-prevent-post-open], .feed-more, .feed-comments, .media-gallery-files")) return;
    openDetail();
  }

  async function reportPost() {
    setReportMessage("");
    try {
      const response = await fetch("/api/feed/" + encodeURIComponent(post.id) + "/report", { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "No pudimos registrar el reporte.");
      setReportStatus("success");
      setReportMessage("Reporte recibido.");
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch (cause) {
      setReportStatus("error");
      setReportMessage(cause instanceof Error ? cause.message : "No pudimos registrar el reporte.");
      play("error", { theme: "bubble", emphasis: "subtle" });
    }
  }

  async function togglePin() {
    if (!isOwn || managing) return;
    setManaging(true);
    setReportMessage("");
    try {
      const response = await fetch("/api/feed/" + encodeURIComponent(post.id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: !post.pinned }),
      });
      const result = await response.json().catch(() => null) as { post?: FeedPost; error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "No pudimos actualizar el pin.");
      onUpdate(post.id, { pinned: result?.post?.pinned ?? (post.pinned ? 0 : 1) });
      setReportStatus("success");
      setReportMessage(result?.post?.pinned ? "Publicación fijada en tu perfil." : "Publicación desfijada.");
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch (cause) {
      setReportStatus("error");
      setReportMessage(cause instanceof Error ? cause.message : "No pudimos actualizar el pin.");
      play("error", { theme: "bubble", emphasis: "subtle" });
    } finally {
      setManaging(false);
    }
  }

  async function toggleStaffPin() {
    if (!staff || managing) return;
    setManaging(true);
    setReportMessage("");
    try {
      const response = await fetch("/api/feed/" + encodeURIComponent(post.id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffPinned: !staffPinned }),
      });
      const result = await response.json().catch(() => null) as { post?: FeedPost; error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "No pudimos actualizar el pin del feed.");
      onUpdate(post.id, {
        staff_pinned: result?.post?.staff_pinned ?? (staffPinned ? 0 : 1),
        staff_pinned_until: result?.post?.staff_pinned_until ?? null,
      });
      setReportStatus("success");
      setReportMessage(result?.post?.staff_pinned ? "Publicación fijada en el feed." : "Pin del feed removido.");
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch (cause) {
      setReportStatus("error");
      setReportMessage(cause instanceof Error ? cause.message : "No pudimos actualizar el pin del feed.");
      play("error", { theme: "bubble", emphasis: "subtle" });
    } finally {
      setManaging(false);
    }
  }

  async function deletePost() {
    if (!canDeletePost || managing) return;
    if (!window.confirm("¿Eliminar esta publicación? Esta acción no se puede deshacer.")) return;
    setManaging(true);
    setReportMessage("");
    try {
      const response = await fetch("/api/feed/" + encodeURIComponent(post.id), { method: "DELETE" });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "No pudimos eliminar la publicación.");
      onRemove?.(post.id);
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch (cause) {
      setReportStatus("error");
      setReportMessage(cause instanceof Error ? cause.message : "No pudimos eliminar la publicación.");
      play("error", { theme: "bubble", emphasis: "subtle" });
      setManaging(false);
    }
  }

  async function deleteComment(commentId: string) {
    const target = comments.find((comment) => comment.id === commentId);
    if (!target || managing) return;
    const canDelete = Boolean(target.mine) || canModerate || staff;
    if (!canDelete) return;
    if (!window.confirm("¿Eliminar este comentario? Esta acción no se puede deshacer.")) return;

    const removed = new Set<string>();
    const collect = (id: string) => {
      removed.add(id);
      for (const comment of comments) {
        if (comment.parent_id === id) collect(comment.id);
      }
    };
    collect(commentId);

    setManaging(true);
    setCommentError("");
    try {
      const response = await fetch("/api/feed/comments/" + encodeURIComponent(commentId), { method: "DELETE" });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "No pudimos eliminar el comentario.");
      setComments((current) => current.filter((comment) => !removed.has(comment.id)));
      onUpdate(post.id, { comments: Math.max(0, post.comments - removed.size) });
      if (replyTo && removed.has(replyTo.id)) setReplyTo(null);
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch (cause) {
      setCommentError(cause instanceof Error ? cause.message : "No pudimos eliminar el comentario.");
      play("error", { theme: "bubble", emphasis: "subtle" });
    } finally {
      setManaging(false);
    }
  }

  useEffect(() => {
    const node = cardRef.current;
    if (!node || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0]?.isIntersecting) return;
      observer.disconnect();
      void fetch("/api/feed/" + encodeURIComponent(post.id) + "/engagement", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "view" }),
      }).then((response) => response.ok ? response.json() : null)
        .then((result) => { if (result && typeof result.views === "number") onUpdate(post.id, { views: result.views }); })
        .catch(() => {});
    }, { threshold: 0.5 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [post.id]);

  async function toggleLike() {
    if (liking) return;
    setLiking(true);
    try {
      const response = await fetch("/api/feed/" + encodeURIComponent(post.id) + "/engagement", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "like" }),
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      onUpdate(post.id, { liked: result.liked ? 1 : 0, likes: result.likes });
    } catch { play("error", { theme: "bubble", emphasis: "subtle" }); }
    finally { setLiking(false); }
  }

  async function toggleCommentLike(commentId: string) {
    try {
      const response = await fetch(`/api/feed/comments/${encodeURIComponent(commentId)}/like`, { method: "POST" });
      if (!response.ok) throw new Error();
      const result = await response.json() as { likes: number; liked: boolean };
      setComments(current => current.map(comment => comment.id === commentId ? { ...comment, likes: result.likes, liked: Number(result.liked) } : comment));
    } catch { play("error", { theme: "bubble", emphasis: "subtle" }); }
  }

  async function loadComments() {
    if (comments.length) return;
    setLoadingComments(true);
    setCommentError("");
    try {
      const response = await fetch("/api/feed/" + encodeURIComponent(post.id) + "/comments");
      if (!response.ok) throw new Error("No pudimos cargar los comentarios.");
      const result = await response.json();
      setComments(result.comments);
    } catch (cause) { setCommentError(cause instanceof Error ? cause.message : "No pudimos cargar los comentarios."); }
    finally { setLoadingComments(false); }
  }

  async function toggleComments(forceOpen = false) {
    if (commentOpen && !forceOpen) { setCommentOpen(false); return; }
    setCommentOpen(true);
    await loadComments();
  }

  useEffect(() => {
    if (startOpen) void toggleComments(true);
  }, [startOpen, post.id]);

  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeDetail(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [detailOpen]);

  useEffect(() => {
    if (!focus || focus.postId !== post.id) return;
    let cancelled = false;
    let scrollTimer: number | undefined;
    let highlightTimer: number | undefined;
    let scrollFallback: number | undefined;
    let scrollEnd: (() => void) | undefined;
    const reveal = async () => {
      if (focus.commentId) {
        setCommentOpen(true);
        setLoadingComments(true);
        setCommentError("");
        try {
          const response = await fetch("/api/feed/" + encodeURIComponent(post.id) + "/comments", { cache: "no-store" });
          if (!response.ok) throw new Error("No pudimos cargar los comentarios.");
          const result = await response.json();
          if (cancelled) return;
          setComments(result.comments);
        } catch (cause) {
          if (!cancelled) setCommentError(cause instanceof Error ? cause.message : "No pudimos cargar los comentarios.");
        } finally { if (!cancelled) setLoadingComments(false); }
      }
      scrollTimer = window.setTimeout(() => {
        if (cancelled) return;
        const comment = focus.commentId ? document.getElementById(`comment-${focus.commentId}`) : null;
        (comment ?? cardRef.current)?.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth", block: "center" });
        if (comment && focus.commentId) {
          setHighlightedCommentId(null);
          let shown = false;
          const showHighlight = () => {
            if (cancelled || shown) return;
            shown = true;
            if (scrollFallback) window.clearTimeout(scrollFallback);
            if (scrollEnd) document.removeEventListener("scrollend", scrollEnd);
            setHighlightedCommentId(focus.commentId);
            highlightTimer = window.setTimeout(() => setHighlightedCommentId(null), 600);
          };
          if (reducedMotion) showHighlight();
          else {
            scrollEnd = showHighlight;
            document.addEventListener("scrollend", scrollEnd);
            scrollFallback = window.setTimeout(showHighlight, 900);
          }
        }
      }, focus.commentId ? 380 : 80);
    };
    void reveal();
    return () => { cancelled = true; if (scrollTimer) window.clearTimeout(scrollTimer); if (scrollFallback) window.clearTimeout(scrollFallback); if (highlightTimer) window.clearTimeout(highlightTimer); if (scrollEnd) document.removeEventListener("scrollend", scrollEnd); };
  }, [focus?.token, post.id]);

  async function sendComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = commentText.trim();
    if ((!body && !commentFiles.length) || sendingComment) return;
    setSendingComment(true);
    setCommentError("");
    try {
      const form = new FormData();
      form.set("body", body);
      if (replyTo) form.set("parent_id", replyTo.id);
      commentFiles.forEach(file => form.append("media", file));
      const response = await fetch("/api/feed/" + encodeURIComponent(post.id) + "/comments", { method: "POST", body: form });
      const result = await response.json().catch(() => null) as { comment?: FeedComment; error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "No pudimos publicar el comentario.");
      if (!result?.comment) throw new Error("No pudimos publicar el comentario.");
      setComments((current) => [...current, result.comment!]);
      setCommentText("");
      setCommentFiles([]);
      setReplyTo(null);
      onUpdate(post.id, { comments: post.comments + 1 });
      window.dispatchEvent(new Event("uabc:xp-updated"));
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch (cause) {
      setCommentError(cause instanceof Error ? cause.message : "No pudimos publicar el comentario.");
      play("error", { theme: "bubble", emphasis: "subtle" });
    } finally { setSendingComment(false); }
  }

  const commentIds = new Set(comments.map(comment => comment.id));
  const commentsById = new Map(comments.map(comment => [comment.id, comment]));
  const replies = new Map<string, FeedComment[]>();
  for (const comment of comments) {
    const parent = comment.parent_id && commentIds.has(comment.parent_id) ? comment.parent_id : "";
    const siblings = replies.get(parent) ?? [];
    siblings.push(comment);
    replies.set(parent, siblings);
  }

  // Cap visual indent; deeper replies stay as siblings on the last rail and name their parent.
  const maxCommentIndent = 3;

  const commentRow = (comment: FeedComment, depth: number) => {
    const text = visiblePostBody(comment.body, comment.media_json);
    const parent = comment.parent_id ? commentsById.get(comment.parent_id) : undefined;
    return <div className="feed-comment" data-reply={depth > 0 || undefined} data-highlighted={highlightedCommentId === comment.id || undefined} id={`comment-${comment.id}`} style={accentCssVars("post", comment.favorite_color)}>
      <button type="button" className="feed-avatar-trigger" aria-label={`Ver perfil de ${comment.author}`} onClick={(event) => onOpenProfile(comment.user_id, event.currentTarget)}><FeedAvatar name={comment.author} avatarId={comment.avatar_id} own={Boolean(comment.mine)} hasAvatar={hasAvatar} /></button>
      <div className="feed-comment-content">
        <div className="feed-comment-meta"><button type="button" className="feed-person-trigger" onClick={(event) => onOpenProfile(comment.user_id, event.currentTarget)}><strong>{comment.author}</strong><LevelBadge xp={comment.author_xp ?? 0} />{comment.handle && <span>@{comment.handle}</span>}</button><span>· {timeAgo(comment.created_at)}</span></div>
        {depth > maxCommentIndent && parent ? <p className="feed-comment-reply-to">Respondiendo a <button type="button" className="feed-person-trigger" onClick={(event) => onOpenProfile(parent.user_id, event.currentTarget)}><strong>{parent.author}</strong></button></p> : null}
        {text ? <p><PostText body={text} onOpenProfile={onOpenProfile} /></p> : null}
        <MediaGallery json={comment.media_json} />
        <div className="feed-comment-actions">
          <button type="button" className="feed-comment-like" data-liked={Boolean(comment.liked)} aria-label={"Me gusta: " + comment.likes} aria-pressed={Boolean(comment.liked)} onClick={() => void toggleCommentLike(comment.id)}><Heart size={16} fill={comment.liked ? "currentColor" : "none"} /><span>{comment.likes}</span></button>
          {Boolean(post.allow_post_comments) && <button type="button" className="feed-comment-reply" onClick={() => { setReplyTo({ id: comment.id, author: comment.author }); commentInputRef.current?.focus(); }}>Responder</button>}
          {(Boolean(comment.mine) || canModerate || staff) && <button type="button" className="feed-comment-delete" aria-label="Eliminar comentario" disabled={managing} onClick={() => void deleteComment(comment.id)}><Trash2 size={14} aria-hidden="true" />Eliminar</button>}
        </div>
      </div>
    </div>;
  };

  const flattenThreads = (comment: FeedComment, depth: number): ReactNode[] => {
    const nodes: ReactNode[] = [
      <div className="feed-comment-thread" data-depth={maxCommentIndent} key={comment.id}>{commentRow(comment, depth)}</div>,
    ];
    for (const child of replies.get(comment.id) ?? []) nodes.push(...flattenThreads(child, depth + 1));
    return nodes;
  };

  const renderComment = (comment: FeedComment, depth: number): ReactNode => {
    const children = replies.get(comment.id) ?? [];
    return <div className="feed-comment-thread" data-depth={depth} key={comment.id}>
      {commentRow(comment, depth)}
      {children.length > 0 && <div className="feed-comment-replies">
        {depth + 1 >= maxCommentIndent
          ? children.flatMap(child => flattenThreads(child, depth + 1))
          : children.map(child => renderComment(child, depth + 1))}
      </div>}
    </div>;
  };

  const bodyText = visiblePostBody(post.body, post.media_json);
  const commentsBlock = <>
    {loadingComments ? <p className="feed-comment-state">Cargando comentarios…</p> : comments.length ? <div className="feed-comment-list">{(replies.get("") ?? []).map(comment => renderComment(comment, 0))}</div> : <p className="feed-comment-state">Sé la primera persona en comentar.</p>}
    {Boolean(post.allow_post_comments) ? <form className="feed-comment-form" onSubmit={(event) => void sendComment(event)}>{replyTo && <div className="feed-replying-to"><span>Respondiendo a <strong>{replyTo.author}</strong></span><button type="button" aria-label="Cancelar respuesta" onClick={() => setReplyTo(null)}><X size={15} /></button></div>}<div className="feed-comment-compose"><label className="sr-only" htmlFor={"comment-" + post.id + (detailOpen ? "-detail" : "")}>Escribe un comentario</label><input ref={commentInputRef} id={"comment-" + post.id + (detailOpen ? "-detail" : "")} value={commentText} maxLength={FEED_COMMENT_BODY_MAX} placeholder={replyTo ? "Escribe una respuesta" : "Escribe un comentario"} onChange={(event) => { setCommentText(event.target.value); rememberCaret(commentSelection, event); }} onSelect={(event) => rememberCaret(commentSelection, event)} onClick={(event) => rememberCaret(commentSelection, event)} onKeyUp={(event) => rememberCaret(commentSelection, event)} onBlur={(event) => rememberCaret(commentSelection, event)} onPaste={(event) => { const pasteError = pasteAttachedImages(event, commentFiles, setCommentFiles); if (pasteError) setCommentError(pasteError); }} data-cuelume-type="" /><Button type="submit" variant="primary" size="sm" isIconOnly isDisabled={(!commentText.trim() && !commentFiles.length) || sendingComment} aria-label={replyTo ? "Enviar respuesta" : "Enviar comentario"} data-cuelume-tap=""><Send size={16} /></Button></div><MediaFilesPicker files={commentFiles} onChange={setCommentFiles} compact onEmojiSelect={insertEmojiAtCaret(setCommentText, commentInputRef, commentSelection, FEED_COMMENT_BODY_MAX)} /></form> : <p className="feed-comment-state">Comentarios desactivados.</p>}
    {commentError && <p className="feed-error" role="alert">{commentError}</p>}
  </>;

  return <article className={post.schedule_data ? "feed-card feed-schedule-card" : "feed-card"} ref={cardRef} id={`post-${post.id}`} onClick={onCardActivate} data-staff-pinned={staffPinned || undefined} style={accentStyle}>
    {staffPinned && <span className="feed-pinned-badge is-staff feed-staff-pin" title={technicalStaffPinLabel}><Pin size={13} aria-hidden="true" />{technicalStaffPinLabel}</span>}
    <button type="button" className="feed-avatar-trigger" aria-label={`Ver perfil de ${post.author}`} onClick={(event) => onOpenProfile(post.user_id, event.currentTarget)}><FeedAvatar name={post.author} avatarId={post.avatar_id} /></button>
    <div className="feed-card-main">
      <header className="feed-card-head"><div className="feed-card-author"><button type="button" className="feed-person-trigger" onClick={(event) => onOpenProfile(post.user_id, event.currentTarget)}><strong>{post.author}</strong><LevelBadge xp={post.author_xp ?? 0} />{post.handle && <span className="feed-card-handle">@{post.handle}</span>}</button>{Boolean(post.pinned) && !staffPinned && <span className="feed-pinned-badge" title="Fijada en el perfil"><Pin size={13} aria-hidden="true" />Fijada</span>}<span aria-label={"Publicado hace " + timeAgo(post.created_at)}>· {timeAgo(post.created_at)}</span></div><Dropdown><Dropdown.Trigger className="feed-more" aria-label="Opciones de la publicación" data-cuelume-open="" isDisabled={managing}><Ellipsis size={20} aria-hidden="true" /></Dropdown.Trigger><Dropdown.Popover placement="bottom end"><Dropdown.Menu onAction={(key) => { if (key === "report") void reportPost(); if (key === "pin") void togglePin(); if (key === "staff-pin") void toggleStaffPin(); if (key === "delete") void deletePost(); }}>{isOwn && <Dropdown.Item id="pin">{post.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}{post.pinned ? "Desfijar del perfil" : "Fijar en el perfil"}</Dropdown.Item>}{staff && <Dropdown.Item id="staff-pin">{staffPinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}{staffPinned ? "Quitar pin del feed" : "Fijar en el feed"}</Dropdown.Item>}{canDeletePost && <Dropdown.Item id="delete" className="feed-delete-item" textValue="Eliminar publicación"><Trash2 size={16} aria-hidden="true" />Eliminar publicación</Dropdown.Item>}{!isOwn && !canDeletePost && <Dropdown.Item id="report"><Flag size={16} aria-hidden="true" />Reportar publicación</Dropdown.Item>}</Dropdown.Menu></Dropdown.Popover></Dropdown></header>
    {bodyText && <p className="feed-card-body"><PostText body={bodyText} onOpenProfile={onOpenProfile} /></p>}
    {post.poll?.options.length ? <FeedPollBlock poll={post.poll} postId={post.id} onVoted={(poll) => onUpdate(post.id, { poll })} /> : null}
    {previewUrl && <LinkPreviewCard url={previewUrl} />}
    <MediaGallery json={post.media_json} onImageOpen={() => openDetail()} />
    {post.schedule_data && <SavedScheduleCalendar bundles={JSON.parse(post.schedule_data) as Bundle[]} />}
    <div className="feed-card-actions" aria-label="Interacciones de la publicación" data-prevent-post-open="">
      {Boolean(post.allow_post_likes) && <Button variant="ghost" size="sm" className="feed-action" aria-label={"Me gusta: " + post.likes} aria-pressed={Boolean(post.liked)} isDisabled={liking} onPress={() => void toggleLike()} data-cuelume-toggle=""><Heart size={18} fill={post.liked ? "currentColor" : "none"} /><span>{post.likes}</span></Button>}
      <Button variant="ghost" size="sm" className="feed-action" aria-label={"Comentarios: " + post.comments} aria-expanded={commentOpen} onPress={() => void toggleComments()} data-cuelume-open={!commentOpen ? "" : undefined} data-cuelume-close={commentOpen ? "" : undefined}><MessageCircle size={18} /><span>{post.comments}</span></Button>
      <span className="feed-views" aria-label={post.views + " vistas"}><BarChart3 size={19} /><span>{post.views}</span></span>
    </div>
    {reportMessage && <p className="feed-report-message" data-status={reportStatus} role="status">{reportMessage}</p>}
    <AnimatePresence initial={false}>
      {commentOpen && !detailOpen && <motion.div className="feed-comments" initial={reducedMotion ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reducedMotion ? undefined : { height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
        {commentsBlock}
      </motion.div>}
    </AnimatePresence>
    </div>
    {detailOpen && createPortal(<div className="feed-post-detail" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetail(); }} onClick={(event) => { if (event.target === event.currentTarget) event.preventDefault(); }}>
      <div className="feed-post-detail-dialog" role="dialog" aria-modal="true" aria-label="Publicación" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        <header className="feed-post-detail-header">
          <button type="button" aria-label="Cerrar publicación" onClick={closeDetail}><ArrowLeft size={20} /></button>
          <strong>Publicación</strong>
        </header>
        <div className="feed-post-detail-body">
          <article className={post.schedule_data ? "feed-card feed-schedule-card" : "feed-card"} data-detail="true" data-staff-pinned={staffPinned || undefined} style={accentStyle}>
            {staffPinned && <span className="feed-pinned-badge is-staff feed-staff-pin" title={technicalStaffPinLabel}><Pin size={13} aria-hidden="true" />{technicalStaffPinLabel}</span>}
            <button type="button" className="feed-avatar-trigger" aria-label={`Ver perfil de ${post.author}`} onClick={(event) => onOpenProfile(post.user_id, event.currentTarget)}><FeedAvatar name={post.author} avatarId={post.avatar_id} /></button>
            <div className="feed-card-main">
              <header className="feed-card-head"><div className="feed-card-author"><button type="button" className="feed-person-trigger" onClick={(event) => onOpenProfile(post.user_id, event.currentTarget)}><strong>{post.author}</strong><LevelBadge xp={post.author_xp ?? 0} />{post.handle && <span className="feed-card-handle">@{post.handle}</span>}</button><span aria-label={"Publicado hace " + timeAgo(post.created_at)}>· {timeAgo(post.created_at)}</span></div><Dropdown><Dropdown.Trigger className="feed-more" aria-label="Opciones de la publicación" data-cuelume-open="" isDisabled={managing}><Ellipsis size={20} aria-hidden="true" /></Dropdown.Trigger><Dropdown.Popover placement="bottom end"><Dropdown.Menu onAction={(key) => { if (key === "report") void reportPost(); if (key === "pin") void togglePin(); if (key === "staff-pin") void toggleStaffPin(); if (key === "delete") void deletePost(); }}>{isOwn && <Dropdown.Item id="pin">{post.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}{post.pinned ? "Desfijar del perfil" : "Fijar en el perfil"}</Dropdown.Item>}{staff && <Dropdown.Item id="staff-pin">{staffPinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}{staffPinned ? "Quitar pin del feed" : "Fijar en el feed"}</Dropdown.Item>}{canDeletePost && <Dropdown.Item id="delete" className="feed-delete-item" textValue="Eliminar publicación"><Trash2 size={16} aria-hidden="true" />Eliminar publicación</Dropdown.Item>}{!isOwn && !canDeletePost && <Dropdown.Item id="report"><Flag size={16} aria-hidden="true" />Reportar publicación</Dropdown.Item>}</Dropdown.Menu></Dropdown.Popover></Dropdown></header>
              {bodyText && <p className="feed-card-body"><PostText body={bodyText} onOpenProfile={onOpenProfile} /></p>}
              {post.poll?.options.length ? <FeedPollBlock poll={post.poll} postId={post.id} onVoted={(poll) => onUpdate(post.id, { poll })} /> : null}
              <MediaGallery json={post.media_json} />
              {post.schedule_data && <SavedScheduleCalendar bundles={JSON.parse(post.schedule_data) as Bundle[]} />}
              <div className="feed-card-actions" aria-label="Interacciones de la publicación">
                {Boolean(post.allow_post_likes) && <Button variant="ghost" size="sm" className="feed-action" aria-label={"Me gusta: " + post.likes} aria-pressed={Boolean(post.liked)} isDisabled={liking} onPress={() => void toggleLike()} data-cuelume-toggle=""><Heart size={18} fill={post.liked ? "currentColor" : "none"} /><span>{post.likes}</span></Button>}
                <Button variant="ghost" size="sm" className="feed-action" aria-label={"Comentarios: " + post.comments} aria-expanded={true}><MessageCircle size={18} /><span>{post.comments}</span></Button>
                <span className="feed-views" aria-label={post.views + " vistas"}><BarChart3 size={19} /><span>{post.views}</span></span>
              </div>
              <div className="feed-comments is-detail">{commentsBlock}</div>
            </div>
          </article>
        </div>
      </div>
    </div>, document.body)}
  </article>;
}

export function CommunityFeed({ username, viewerId, viewerRole, hasAvatar, viewerAccent, posts, hasMore, loadingMore, onLoadMore, focus, openedPostId, onPostDetailChange, recentChanges, onCreated, onUpdate, onRemove, onMessage, onOpenFullProfile }: {
  username: string; viewerId: string; viewerRole?: string; hasAvatar: boolean; viewerAccent?: string | null; posts: FeedPost[];
  hasMore: boolean; loadingMore: boolean; onLoadMore: () => void;
  focus?: FeedFocus | null;
  openedPostId?: string | null;
  onPostDetailChange?: (postId: string, open: boolean) => void;
  recentChanges: RecentChange[];
  onCreated: (post: FeedPost) => void;
  onUpdate: (id: string, changes: Partial<FeedPost>) => void;
  onRemove?: (id: string) => void;
  onNavigate?: (destination: Destination) => void;
  onMessage: (userId: string) => void;
  onOpenFullProfile: (userId: string) => void;
}) {
  const composerAccentStyle = accentCssVars("post", viewerAccent);
  const [draft, setDraft] = useState("");
  const [mentionUsers, setMentionUsers] = useState<{ id: string; handle: string; name: string; avatar_id: string | null; xp: number }[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [profileSelection, setProfileSelection] = useState<{ userId: string; anchor: HTMLElement } | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const draftSelection = useRef<CaretRange | null>(null);
  const cleanedPollOptions = pollOpen
    ? [...new Set(pollOptions.map((option) => option.trim().replace(/\s+/g, " ")).filter(Boolean))].slice(0, 4)
    : [];
  const overLimit = draft.length > FEED_POST_BODY_MAX;
  const canPublish = Boolean((draft.trim() || files.length || cleanedPollOptions.length >= 2) && !overLimit);

  useEffect(() => {
    const node = draftRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(Math.max(node.scrollHeight, 76), 280)}px`;
  }, [draft]);

  useEffect(() => {
    const query = draft.match(/(?:^|\s)@([\w.-]{1,32})$/)?.[1];
    if (!query) { setMentionUsers([]); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => void fetch(`/api/users/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : { users: [] })
      .then(result => setMentionUsers(result.users))
      .catch(() => {}), 180);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [draft]);

  useEffect(() => {
    if (!hasMore || loadingMore || !loadMoreRef.current) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) onLoadMore(); }, { rootMargin: "300px" });
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onLoadMore]);

  async function publish() {
    const body = draft.trim();
    if ((!body && !files.length && cleanedPollOptions.length < 2) || busy) return;
    if (draft.length > FEED_POST_BODY_MAX) {
      setError(`El texto puede tener hasta ${FEED_POST_BODY_MAX} caracteres.`);
      return;
    }
    if (pollOpen && (cleanedPollOptions.length < 2 || cleanedPollOptions.length > 4)) {
      setError("La encuesta necesita entre 2 y 4 opciones.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.set("body", body);
      files.forEach(file => form.append("media", file));
      cleanedPollOptions.forEach((option) => form.append("poll_option", option));
      const response = await fetch("/api/feed", { method: "POST", body: form });
      const result = await response.json().catch(() => null) as { post?: FeedPost; error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "No pudimos publicar.");
      if (!result?.post) throw new Error("No pudimos publicar.");
      onCreated(result.post);
      window.dispatchEvent(new Event("uabc:xp-updated"));
      setDraft("");
      setFiles([]);
      setPollOpen(false);
      setPollOptions(["", ""]);
      play("success", { theme: "bubble", emphasis: "subtle" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos publicar.");
      play("error", { theme: "bubble", emphasis: "subtle" });
    } finally { setBusy(false); }
  }

  return <div className="feed-column"><section className="feed-composer" aria-label="Crear publicación" style={composerAccentStyle}><div className="feed-composer-top"><FeedAvatar name={username} own hasAvatar={hasAvatar} /><div className="feed-composer-field"><label className="sr-only" htmlFor="feed-post-text">¿Qué quieres compartir?</label><div className="feed-composer-edit">{draft.includes("@") && <div className="feed-composer-highlight" aria-hidden="true">{draft.split(/(@[\w.-]+)/g).map((part, index) => part.startsWith("@") ? <strong key={index}>{part}</strong> : part)}</div>}<textarea ref={draftRef} className={draft.includes("@") ? "has-mention" : undefined} id="feed-post-text" value={draft} maxLength={FEED_POST_BODY_MAX} rows={2} placeholder={"¿Qué está pasando, " + username + "?"} onChange={(event) => { setDraft(event.target.value); rememberCaret(draftSelection, event); setError(""); }} onSelect={(event) => rememberCaret(draftSelection, event)} onClick={(event) => rememberCaret(draftSelection, event)} onKeyUp={(event) => rememberCaret(draftSelection, event)} onBlur={(event) => rememberCaret(draftSelection, event)} onPaste={(event) => { const pasteError = pasteAttachedImages(event, files, setFiles); if (pasteError) setError(pasteError); }} data-cuelume-type="" /></div>{mentionUsers.length > 0 && <div className="feed-mention-list" role="listbox" aria-label="Personas para etiquetar">{mentionUsers.map(user => <button type="button" key={user.id} onClick={() => { setDraft(value => value.replace(/@[\w.-]{1,32}$/, `@${user.handle} `)); setMentionUsers([]); }}><FeedAvatar name={user.name} avatarId={user.avatar_id} /><span className="feed-mention-identity"><strong>{user.name}<LevelBadge xp={user.xp} /></strong><small>@{user.handle}</small></span></button>)}</div>}<MediaFilesPreviews files={files} onChange={setFiles} /></div></div>{pollOpen && <div className="feed-poll-composer" aria-label="Opciones de encuesta">
      {pollOptions.map((option, index) => <label key={index} className="feed-poll-composer-row">
        <span className="sr-only">Opción {index + 1}</span>
        <input value={option} maxLength={80} placeholder={`Opción ${index + 1}`} onChange={(event) => setPollOptions((current) => current.map((value, i) => i === index ? event.target.value : value))} />
        {pollOptions.length > 2 && <button type="button" aria-label={`Quitar opción ${index + 1}`} onClick={() => setPollOptions((current) => current.filter((_, i) => i !== index))}><X size={14} /></button>}
      </label>)}
      {pollOptions.length < 4 && <button type="button" className="feed-poll-composer-add" onClick={() => setPollOptions((current) => current.length < 4 ? [...current, ""] : current)}>Agregar opción</button>}
    </div>}
    {(overLimit || error) && <p className="feed-error" role="alert">{overLimit ? `El texto puede tener hasta ${FEED_POST_BODY_MAX} caracteres.` : error}</p>}<div className="feed-composer-bottom"><MediaFilesPicker files={files} onChange={setFiles} showPreviews={false} onEmojiSelect={insertEmojiAtCaret(setDraft, draftRef, draftSelection, FEED_POST_BODY_MAX)}><button type="button" className="media-picker-button feed-poll-toggle" aria-label="Encuesta" title="Encuesta" aria-pressed={pollOpen} onClick={() => { setPollOpen((value) => !value); setError(""); if (pollOpen) setPollOptions(["", ""]); else setPollOptions((current) => current.length >= 2 ? current : ["", ""]); }}><ChartColumn size={19} aria-hidden="true" /></button></MediaFilesPicker><span>{draft.length}/{FEED_POST_BODY_MAX}</span><Button type="button" size="sm" variant="primary" aria-label={busy ? "Publicando" : "Publicar"} isDisabled={!canPublish || busy} onPress={() => void publish()} data-cuelume-tap=""><span className="feed-publish-label">{busy ? "Publicando…" : "Publicar"}</span><Send size={16} aria-hidden="true" /></Button></div></section><FeedInfoCarousel recentChanges={recentChanges} onOpenProfile={(userId, anchor) => setProfileSelection({ userId, anchor })} /><div className="feed-list">{posts.map((post) => <FeedPostCard key={post.id} post={post} username={username} hasAvatar={hasAvatar} viewerId={viewerId} viewerRole={viewerRole} focus={focus?.postId === post.id ? focus : undefined} startOpen={openedPostId === post.id} routeDetailOpen={openedPostId === post.id} onDetailChange={onPostDetailChange} onUpdate={onUpdate} onRemove={onRemove} onOpenProfile={(userId, anchor) => setProfileSelection({ userId, anchor })} />)}{hasMore && <div ref={loadMoreRef} className="feed-load-more"><Button variant="ghost" onPress={onLoadMore} isDisabled={loadingMore}>{loadingMore ? "Cargando publicaciones…" : "Ver publicaciones anteriores"}</Button></div>}</div><FeedProfilePreview userId={profileSelection?.userId ?? null} anchor={profileSelection?.anchor ?? null} viewerId={viewerId} onClose={() => setProfileSelection(null)} onMessage={onMessage} onOpenFullProfile={(id) => { setProfileSelection(null); onOpenFullProfile(id); }} /></div>;
}
