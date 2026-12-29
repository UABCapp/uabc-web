"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CalendarDays, ChevronDown, House, LifeBuoy, LogOut, Settings2, Store, UserRound, Utensils, X } from "lucide-react";
import { DirectMessages } from "@/components/direct-messages";
import { getMessageDockSize, messageDockSizeEvent, type MessageDockSize } from "@/components/message-dock-size";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CommunityFeed, type FeedFocus, type FeedPost, type RecentChange } from "@/components/community-feed";
import { SupportSection } from "@/components/dashboard-sections";
import { NotificationsSection, ProfileSection, SavedSchedulesSection, SettingsSection, type DashboardAccount } from "@/components/dashboard-personal-sections";
import { PublicProfilePage } from "@/components/user-profile-modal";
import type { MarketplaceItemRow, PersonalNotification, ReviewRow, SavedPlanRow } from "@/lib/db";
import { prefetchRankingCatalog } from "@/lib/ranking-catalog-client";
import type { RankingCatalogPayload } from "@/lib/ranking-catalog-types";
import { Avatar } from "@heroui/react";
import packageInfo from "../../package.json";
import { LevelStatus } from "@/components/level-badge";
import { ProfileSearch } from "@/components/profile-search";
import type { LevelSummary } from "@/lib/levels";
import { dashboardRoutePath, parseDashboardPath, publicPostPath, publicProfilePath, publicProfessorPath, type DashboardRoute } from "@/lib/dashboard-routes";

const DashboardProfessorRanking = lazy(() => import("@/components/dashboard-professor-ranking").then((mod) => ({ default: mod.DashboardProfessorRanking })));
const FoodSection = lazy(() => import("@/components/food-section").then((mod) => ({ default: mod.FoodSection })));
const MarketplacePreview = lazy(() => import("@/components/marketplace-preview").then((mod) => ({ default: mod.MarketplacePreview })));

function RankingPodium({ size = 24, strokeWidth = 2 }: { size?: number; strokeWidth?: number; "aria-hidden"?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 21v-8h7v8M9 21V7h6v14m0 0v-6h7v6M2 21h20" />
  </svg>;
}

const destinations = [
  { id: "feed", label: "Feed", icon: House },
  { id: "marketplace", label: "Marketplace", icon: Store },
  { id: "profesores", label: "Ranking", icon: RankingPodium },
  { id: "comida", label: "Restaurantes", icon: Utensils },
] as const;

type Destination = (typeof destinations)[number]["id"];
type SidebarSection = "horarios" | "notificaciones" | "ajustes" | "perfil" | "soporte";

const sidebarSections = [
  { id: "horarios", label: "Horarios", icon: CalendarDays },
  { id: "notificaciones", label: "Notificaciones", icon: Bell },
  { id: "ajustes", label: "Ajustes", icon: Settings2 },
  { id: "perfil", label: "Perfil", icon: UserRound },
] as const;

const sectionLayouts: Record<Destination | SidebarSection, { title: string; panels: readonly [string, string, string, string] }> = {
  feed: { title: "Feed", panels: ["Publicaciones", "Comunidad", "Novedades", "Actividad"] },
  marketplace: { title: "Marketplace", panels: ["Explorar", "Categorías", "Publicaciones", "Guardados"] },
  profesores: { title: "Ranking", panels: ["Ranking", "Por campus", "Reseñas", "Buscar profesor"] },
  comida: { title: "Restaurantes", panels: ["Lugares", "Cerca de ti", "Reseñas", "Favoritos"] },
  perfil: { title: "Perfil", panels: ["Portada", "Información", "Publicaciones", "Reseñas"] },
  notificaciones: { title: "Notificaciones", panels: ["Recientes", "Actividad", "Avisos", "Solicitudes"] },
  ajustes: { title: "Ajustes", panels: ["Cuenta", "Privacidad", "Notificaciones", "Preferencias"] },
  horarios: { title: "Horarios", panels: ["Guardados", "Agregar", "Editar", "Eliminar"] },
  soporte: { title: "Soporte", panels: ["Tus tickets", "Nuevo ticket", "Estado", "Ayuda"] },
};

type SectionChange = { source: "navbar" | "sidebar"; direction: -1 | 1 };

const sectionVariants = {
  enter: ({ source, direction }: SectionChange) => ({ opacity: source === "navbar" ? 0.92 : 0.98, x: source === "navbar" ? direction * 28 : 0 }),
  center: { opacity: 1, x: 0 },
  exit: ({ source, direction }: SectionChange) => ({ opacity: source === "navbar" ? 0.92 : 0.98, x: source === "navbar" ? direction * -28 : 0 }),
};

export function DashboardNavigation({ initialRoute, username, hasAvatar, initialLevel, initialPosts, initialItems, initialPlans, notifications, recentChanges, account }: { initialRoute: DashboardRoute; username: string; hasAvatar: boolean; initialLevel: LevelSummary; initialPosts: FeedPost[]; initialItems: MarketplaceItemRow[]; initialPlans: SavedPlanRow[]; notifications: PersonalNotification[]; recentChanges: RecentChange[]; account: DashboardAccount }) {
  const router = useRouter();
  const [active, setActive] = useState<Destination | SidebarSection>(initialRoute.kind === "section" ? initialRoute.section : initialRoute.kind === "professor" ? "profesores" : initialRoute.kind === "user" ? "perfil" : "feed");
  const [messagePeer, setMessagePeer] = useState<string | null>(null);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [messageDockSize, setMessageDockSizeState] = useState<MessageDockSize>("expanded");
  const [messagePanelVisible, setMessagePanelVisible] = useState(false);
  const messageCollapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sectionChange, setSectionChange] = useState<SectionChange>({ source: "sidebar", direction: 1 });
  const [posts, setPosts] = useState(initialPosts);
  const [unreadFeed, setUnreadFeed] = useState(0);
  const [feedHasMore, setFeedHasMore] = useState(initialPosts.length === 30);
  const [feedLoading, setFeedLoading] = useState(false);
  const feedLoadingRef = useRef(false);
  const [feedFocus, setFeedFocus] = useState<FeedFocus | null>(null);
  const [viewedUserId, setViewedUserId] = useState<string | null>(initialRoute.kind === "user" && initialRoute.id !== account.id ? initialRoute.id : null);
  const [openedPostId, setOpenedPostId] = useState<string | null>(initialRoute.kind === "post" ? initialRoute.id : null);
  const [selectedProfessorKey, setSelectedProfessorKey] = useState<string | null>(initialRoute.kind === "professor" ? initialRoute.id : null);
  const [rankingCatalog, setRankingCatalog] = useState<RankingCatalogPayload | null>(null);
  const [rankingReviews, setRankingReviews] = useState<ReviewRow[] | null>(null);
  const [rankingError, setRankingError] = useState("");
  const [personalNotifications, setPersonalNotifications] = useState(notifications);
  const [lastSeenNotification, setLastSeenNotification] = useState("");
  const [notificationSeenReady, setNotificationSeenReady] = useState(false);
  useEffect(() => {
    if (!parseDashboardPath(window.location.pathname) && !window.history.state?.dashboardRoute) {
      window.history.replaceState({ ...window.history.state, dashboardRoute: initialRoute }, "", window.location.href);
    }
    const syncFromUrl = () => {
      const route = parseDashboardPath(window.location.pathname) ?? window.history.state?.dashboardRoute as DashboardRoute | null;
      if (!route) { window.location.reload(); return; }
      setActive(route.kind === "section" ? route.section : route.kind === "professor" ? "profesores" : route.kind === "user" ? "perfil" : "feed");
      setViewedUserId(route.kind === "user" && route.id !== account.id ? route.id : null);
      setOpenedPostId(route.kind === "post" ? route.id : null);
      setSelectedProfessorKey(route.kind === "professor" ? route.id : null);
      if (route.kind === "post") setFeedFocus({ postId: route.id, commentId: new URLSearchParams(window.location.search).get("comentario"), token: Date.now() });
    };
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, []);
  useEffect(() => {
    if (!openedPostId || posts.some(post => post.id === openedPostId)) return;
    const controller = new AbortController();
    void fetch(`/api/feed/${encodeURIComponent(openedPostId)}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (result?.post) setPosts(current => current.some(post => post.id === result.post.id) ? current : [result.post, ...current]); })
      .catch(() => {});
    return () => controller.abort();
  }, [openedPostId]);
  useEffect(() => { setPosts(initialPosts); setFeedHasMore(initialPosts.length === 30); }, [initialPosts]);
  useEffect(() => { setPersonalNotifications(notifications); }, [notifications]);
  useEffect(() => {
    setLastSeenNotification(window.localStorage.getItem(`uabc-notifications-seen:${account.id}`) ?? "");
    setNotificationSeenReady(true);
  }, [account.id]);
  const rankingOpen = active === "profesores";
  useEffect(() => {
    if (!rankingOpen) return;
    const controller = new AbortController();
    setRankingError("");
    prefetchRankingCatalog()
      .then((catalog) => { if (!controller.signal.aborted) setRankingCatalog(catalog); })
      .catch(() => { if (!controller.signal.aborted) setRankingError("No se pudo cargar el ranking."); });
    const loadReviews = () => fetch("/api/ranking/reviews", { cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<{ reviews: ReviewRow[] }> : null)
      .then((result) => { if (!controller.signal.aborted) setRankingReviews(result?.reviews ?? []); })
      .catch(() => { if (!controller.signal.aborted) setRankingReviews((current) => current ?? []); });
    void loadReviews();
    window.addEventListener("uabc:reviews-updated", loadReviews);
    return () => {
      controller.abort();
      window.removeEventListener("uabc:reviews-updated", loadReviews);
    };
  }, [rankingOpen]);
  useEffect(() => {
    const sync = () => setMessageDockSizeState(getMessageDockSize());
    sync();
    window.addEventListener(messageDockSizeEvent, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(messageDockSizeEvent, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/notifications", { cache: "no-store" })
        .then((response) => response.ok ? response.json() : null)
        .then((result) => { if (result?.notifications) setPersonalNotifications(result.notifications); })
        .catch(() => {});
    };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  const [accountOpen, setAccountOpen] = useState(false);
  const [navVisible, setNavVisible] = useState(true);
  const [leavingForPlanner, setLeavingForPlanner] = useState(false);
  const plannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const lastNavIndex = useRef(0);
  const reducedMotion = useReducedMotion();
  const activeNavIndex = destinations.findIndex(({ id }) => id === active);
  const section = sectionLayouts[active];
  const unreadNotifications = notificationSeenReady ? personalNotifications.filter((item) => item.created_at > lastSeenNotification).length : 0;
  useEffect(() => {
    if (active !== "notificaciones" || !notificationSeenReady || !personalNotifications.length) return;
    const newest = personalNotifications[0].created_at;
    if (newest > lastSeenNotification) {
      window.localStorage.setItem(`uabc-notifications-seen:${account.id}`, newest);
      setLastSeenNotification(newest);
    }
  }, [active, account.id, lastSeenNotification, notificationSeenReady, personalNotifications]);
  useEffect(() => { document.title = (openedPostId ? "Publicación" : viewedUserId ? "Perfil" : selectedProfessorKey ? "Profesor" : section.title) + " · UABC.app"; }, [openedPostId, viewedUserId, selectedProfessorKey, section.title]);
  useEffect(() => {
    let cancelled = false;
    const storageKey = `uabc-feed-seen:${account.id}`;
    const refreshUnreadFeed = async () => {
      if (document.visibilityState !== "visible") return;
      const stored = window.localStorage.getItem(storageKey);
      const after = stored && /^\d{1,15}$/.test(stored) ? stored : "0";
      try {
        const response = await fetch(`/api/feed/unread?after=${after}`, { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json() as { latest: number; unread: number };
        if (cancelled) return;
        if (stored === null) {
          window.localStorage.setItem(storageKey, String(result.latest));
          setUnreadFeed(0);
          return;
        }
        setUnreadFeed(result.unread);
      } catch { /* Retry on the next poll or when the tab becomes visible. */ }
    };
    void refreshUnreadFeed();
    const timer = window.setInterval(() => void refreshUnreadFeed(), 30_000);
    document.addEventListener("visibilitychange", refreshUnreadFeed);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshUnreadFeed); };
  }, [account.id]);
  useEffect(() => {
    const heartbeat = () => {
      if (document.visibilityState === "visible") void fetch("/api/messages/presence", { method: "POST", cache: "no-store" }).catch(() => {});
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 60_000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", heartbeat); };
  }, []);

  const markFeedSeen = async () => {
    const storageKey = `uabc-feed-seen:${account.id}`;
    try {
      const response = await fetch("/api/feed/unread?after=0", { cache: "no-store" });
      if (!response.ok) return;
      const result = await response.json() as { latest: number };
      window.localStorage.setItem(storageKey, String(result.latest));
      setUnreadFeed(0);
    } catch { /* Keep the refresh pill available for a retry. */ }
  };

  const refreshNewPosts = async () => {
    try {
      const response = await fetch("/api/feed", { cache: "no-store" });
      if (!response.ok) return;
      const fresh = await response.json() as { posts: FeedPost[]; hasMore: boolean };
      setPosts((current) => {
        const ids = new Set(fresh.posts.map((post) => post.id));
        return [...fresh.posts, ...current.filter((post) => !ids.has(post.id))];
      });
      setFeedHasMore((current) => current || fresh.hasMore);
      await markFeedSeen();
      window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
    } catch { /* Keep the refresh pill available for a retry. */ }
  };

  useEffect(() => {
    if (active !== "feed") return;
    const controller = new AbortController();
    fetch("/api/feed", { cache: "no-store", signal: controller.signal })
      .then(async response => { if (response.ok && !controller.signal.aborted) {
        const fresh = await response.json() as { posts: FeedPost[]; hasMore: boolean };
        if (!controller.signal.aborted) {
          setPosts(current => {
            const ids = new Set(fresh.posts.map(post => post.id));
            return [...fresh.posts, ...current.filter(post => !ids.has(post.id))];
          });
          setFeedHasMore(current => current || fresh.hasMore);
        }
      } }).catch(() => {});
    return () => controller.abort();
  }, [active]);

  const loadOlderPosts = async () => {
    if (feedLoadingRef.current || !feedHasMore || !posts.length) return;
    feedLoadingRef.current = true;
    setFeedLoading(true);
    try {
      const response = await fetch(`/api/feed?before=${encodeURIComponent(posts[posts.length - 1].id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("No pudimos cargar más publicaciones.");
      const page = await response.json() as { posts: FeedPost[]; hasMore: boolean };
      setPosts(current => {
        const ids = new Set(current.map(post => post.id));
        return [...current, ...page.posts.filter(post => !ids.has(post.id))];
      });
      setFeedHasMore(page.hasMore);
    } catch { /* Keep the load button available for a retry. */ }
    finally { feedLoadingRef.current = false; setFeedLoading(false); }
  };

  useEffect(() => {
    const hideable = window.matchMedia("(max-width: 700px)").matches || active === "feed" || active === "perfil" || Boolean(viewedUserId);
    if (!hideable) { setNavVisible(true); return; }
    let lastY = window.scrollY;
    let direction = 0;
    let distance = 0;
    const onScroll = () => {
      const nextY = window.scrollY;
      const delta = nextY - lastY;
      lastY = nextY;
      if (nextY <= 72) { setNavVisible(true); distance = 0; return; }
      const nextDirection = Math.sign(delta);
      if (!nextDirection) return;
      distance = nextDirection === direction ? distance + Math.abs(delta) : Math.abs(delta);
      direction = nextDirection;
      if (distance >= 30) { setNavVisible(nextDirection < 0); distance = 0; }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [active, viewedUserId]);

  useEffect(() => () => { if (plannerTimer.current) clearTimeout(plannerTimer.current); if (messageCollapseTimer.current) clearTimeout(messageCollapseTimer.current); }, []);

  useEffect(() => {
    if (!messagesOpen || !window.matchMedia("(max-width: 700px)").matches) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [messagesOpen]);

  const openMessages = () => {
    if (messageCollapseTimer.current) clearTimeout(messageCollapseTimer.current);
    setMessagePanelVisible(true);
    setMessagesOpen(true);
  };

  const toggleMessages = () => {
    if (!messagesOpen) { openMessages(); return; }
    setMessagesOpen(false);
    messageCollapseTimer.current = setTimeout(() => setMessagePanelVisible(false), reducedMotion ? 0 : 420);
  };

  const createSchedule = () => {
    if (plannerTimer.current || leavingForPlanner) return;
    setLeavingForPlanner(true);
    plannerTimer.current = setTimeout(() => {
      plannerTimer.current = null;
      router.push("/dashboard/horarios");
    }, reducedMotion ? 0 : 360);
  };

  const navigateUrl = (route: DashboardRoute, replace = false, query = "", publicPath?: string) => {
    const url = (publicPath ?? dashboardRoutePath(route)) + query;
    if (window.location.pathname + window.location.search === url) return;
    window.history[replace ? "replaceState" : "pushState"]({ dashboardRoute: route }, "", url);
  };

  const openFullProfile = (userId: string) => {
    window.scrollTo(0, 0);
    if (userId === account.id) navigateUrl({ kind: "user", id: userId }, false, "", publicProfilePath(username));
    else void fetch(`/api/users/${encodeURIComponent(userId)}`, { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(result => navigateUrl({ kind: "user", id: userId }, false, "", result?.profile?.handle ? publicProfilePath(result.profile.handle) : undefined))
      .catch(() => navigateUrl({ kind: "user", id: userId }));
    setViewedUserId(userId === account.id ? null : userId);
    setOpenedPostId(null);
    setSelectedProfessorKey(null);
    setSectionChange({ source: "sidebar", direction: 1 });
    setActive("perfil");
  };

  const selectNav = (id: Destination) => {
    if (id === active && !viewedUserId && !openedPostId && !selectedProfessorKey) return;
    navigateUrl({ kind: "section", section: id });
    const nextIndex = destinations.findIndex((destination) => destination.id === id);
    setSectionChange({ source: "navbar", direction: nextIndex >= lastNavIndex.current ? 1 : -1 });
    lastNavIndex.current = nextIndex;
    setNavVisible(true);
    setViewedUserId(null);
    setOpenedPostId(null);
    setSelectedProfessorKey(null);
    window.scrollTo(0, 0);
    setActive(id);
  };

  const openNotification = async (postId: string, commentId: string | null) => {
    let post = posts.find(item => item.id === postId);
    setActive("feed");
    setViewedUserId(null);
    setOpenedPostId(postId);
    setSelectedProfessorKey(null);
    if (!post) {
      try {
        const response = await fetch(`/api/feed/${encodeURIComponent(postId)}`, { cache: "no-store" });
        if (response.ok) {
          const result = await response.json() as { post: FeedPost };
          post = result.post;
          setPosts(current => current.some(item => item.id === result.post.id) ? current : [result.post, ...current]);
        }
      } catch { /* The feed still opens if the post is unavailable. */ }
    }
    navigateUrl({ kind: "post", id: postId }, false, commentId ? `?comentario=${encodeURIComponent(commentId)}` : "", post?.public_number ? publicPostPath(post.public_number) : undefined);
    setFeedFocus({ postId, commentId, token: Date.now() });
  };

  const onPostDetailChange = (postId: string, open: boolean) => {
    if (open) {
      const number = posts.find(post => post.id === postId)?.public_number;
      navigateUrl({ kind: "post", id: postId }, false, "", number ? publicPostPath(number) : undefined);
      setOpenedPostId(postId);
    } else if (openedPostId === postId) {
      navigateUrl({ kind: "section", section: "feed" }, true);
      setOpenedPostId(null);
      setFeedFocus(null);
    }
  };

  const onProfessorSelection = (key: string | null) => {
    navigateUrl(key ? { kind: "professor", id: key } : { kind: "section", section: "profesores" }, !key, "", key ? publicProfessorPath(key) : undefined);
    setSelectedProfessorKey(key);
  };

  const selectSidebar = (id: SidebarSection) => {
    setAccountOpen(false);
    if (id === "notificaciones") void fetch("/api/notifications", { cache: "no-store" }).then((response) => response.ok ? response.json() : null).then((result) => { if (result?.notifications) setPersonalNotifications(result.notifications); }).catch(() => {});
    if (id === active && !viewedUserId && !openedPostId && !selectedProfessorKey) return;
    if (id === "perfil") navigateUrl({ kind: "user", id: account.id }, false, "", publicProfilePath(username));
    else navigateUrl({ kind: "section", section: id });
    const mobile = window.matchMedia("(max-width: 700px)").matches;
    const previousIndex = sidebarSections.findIndex((section) => section.id === active);
    const nextIndex = sidebarSections.findIndex((section) => section.id === id);
    setSectionChange({ source: mobile ? "navbar" : "sidebar", direction: nextIndex >= previousIndex ? 1 : -1 });
    setNavVisible(true);
    setViewedUserId(null);
    setOpenedPostId(null);
    setSelectedProfessorKey(null);
    window.scrollTo(0, 0);
    setActive(id);
  };

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (event: PointerEvent) => { if (!accountMenuRef.current?.contains(event.target as Node)) setAccountOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setAccountOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [accountOpen]);

  return <div className="dashboard-transition-layer" data-leaving={leavingForPlanner}>
    <div className="dashboard-mobile-topbar" data-visible={navVisible}>
      <div className="dashboard-mobile-topline">
        <div className="dashboard-brand-cluster">
          <button type="button" className="dashboard-brand" aria-label="UABC.app, ir al feed" onClick={() => selectNav("feed")}><img src="/uabc-app-logo-white.png" alt="UABC.app" /></button>
          <LevelStatus initial={initialLevel} />
        </div>
        <ProfileSearch onSelect={openFullProfile} visible={navVisible} />
      </div>
      <nav className="dashboard-mobile-sections" aria-label="Secciones de la cuenta">
        {sidebarSections.map(({ id, label, icon: Icon }) => <button key={id} type="button" className="dashboard-sidebar-item" aria-current={active === id ? "page" : undefined} aria-label={id === "notificaciones" && unreadNotifications ? `${label}, ${unreadNotifications} sin leer` : label} onClick={() => selectSidebar(id)}><span className="dashboard-sidebar-icon"><Icon size={20} strokeWidth={1.8} aria-hidden="true" />{id === "notificaciones" && unreadNotifications > 0 && <span className="dashboard-notification-badge" aria-hidden="true">{unreadNotifications > 9 ? "9+" : unreadNotifications}</span>}</span><span className="dashboard-sidebar-label">{label}</span>{active === id && <motion.span className="dashboard-mobile-active-line" layoutId="dashboard-mobile-active-line" transition={{ duration: reducedMotion ? 0 : 0.26, ease: [0.22, 1, 0.36, 1] }} aria-hidden="true" />}</button>)}
      </nav>
    </div>
    <header className="dashboard-header" data-feed={active === "feed"} data-scroll-nav={active === "feed" || active === "perfil" || Boolean(viewedUserId) || undefined} data-visible={navVisible}>
      <nav className="dashboard-top-navigation" aria-label="Secciones principales">
        <span className="dashboard-nav-indicator" aria-hidden="true" style={{ transform: `translateX(${Math.max(activeNavIndex, 0) * 100}%)`, opacity: activeNavIndex < 0 ? 0 : 1 }} />
        {destinations.map(({ id, label, icon: Icon }) =>
          <button
            key={id}
            type="button"
            className="dashboard-nav-item"
            aria-label={id === "feed" && unreadFeed ? `${label}, ${unreadFeed} publicaciones nuevas` : label}
            aria-pressed={active === id}
            title={label}
            onPointerEnter={() => { if (id === "profesores") void prefetchRankingCatalog(); }}
            onFocus={() => { if (id === "profesores") void prefetchRankingCatalog(); }}
            onClick={() => selectNav(id)}
          >
            <span className="dashboard-nav-icon"><Icon size={26} strokeWidth={1.8} aria-hidden={true} />{id === "feed" && unreadFeed > 0 && <span className="dashboard-feed-badge" aria-hidden="true">{unreadFeed > 9 ? "9+" : unreadFeed}</span>}</span>
            <span className="dashboard-nav-label">{label}</span>
          </button>,
        )}
      </nav>
    </header>
    {active === "feed" && unreadFeed > 0 && <div className="dashboard-feed-refresh">
      <button type="button" className="dashboard-feed-refresh-pill" onClick={() => void refreshNewPosts()}>
        {unreadFeed === 1 ? "1 Publicación nueva" : `${unreadFeed > 9 ? "9+" : unreadFeed} Publicaciones nuevas`}
      </button>
    </div>}
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar" aria-label="Tu espacio">
        <nav className="dashboard-sidebar-links" aria-label="Secciones de la cuenta">
          {sidebarSections.map(({ id, label, icon: Icon }) => <button key={id} type="button" className="dashboard-sidebar-item" aria-current={active === id ? "page" : undefined} aria-label={id === "notificaciones" && unreadNotifications ? `${label}, ${unreadNotifications} sin leer` : label} onClick={() => selectSidebar(id)}><span className="dashboard-sidebar-icon"><Icon size={20} strokeWidth={1.8} aria-hidden="true" />{id === "notificaciones" && unreadNotifications > 0 && <span className="dashboard-notification-badge" aria-hidden="true">{unreadNotifications > 9 ? "9+" : unreadNotifications}</span>}</span><span className="dashboard-sidebar-label">{label}</span></button>)}
        </nav>
      </aside>
    <AnimatePresence mode="wait" custom={sectionChange}>
      <motion.section key={viewedUserId ? `user-${viewedUserId}` : active} className="dashboard-content" aria-labelledby="dashboard-section-title"
        custom={sectionChange} variants={sectionVariants} initial="enter" animate="center" exit="exit"
        transition={{ duration: reducedMotion ? 0 : sectionChange.source === "navbar" ? 0.22 : 0.18, ease: [0.22, 1, 0.36, 1] }}>
        <h1 id="dashboard-section-title">{openedPostId ? "Publicación" : viewedUserId ? "Perfil" : selectedProfessorKey ? "Profesor" : section.title}</h1>
        {viewedUserId ? <PublicProfilePage
          userId={viewedUserId}
          viewerId={account.id}
          viewerRole={account.role}
          viewerUsername={username}
          viewerHasAvatar={hasAvatar}
          onBack={() => selectNav("feed")}
          onMessage={userId => { setMessagePeer(userId); openMessages(); }}
          onOpenFullProfile={openFullProfile}
        /> :
        active === "feed" ? <CommunityFeed username={username} viewerId={account.id} viewerRole={account.role} hasAvatar={hasAvatar} viewerAccent={account.favoriteColor} posts={posts} hasMore={feedHasMore} loadingMore={feedLoading} onLoadMore={loadOlderPosts} focus={feedFocus} openedPostId={openedPostId} onPostDetailChange={onPostDetailChange} recentChanges={recentChanges} onCreated={(post) => setPosts((current) => [post, ...current])} onUpdate={(id, changes) => setPosts((current) => {
          const next = current.map((post) => {
            if (post.id === id) return { ...post, ...changes };
            if (changes.pinned === 1 && post.user_id === account.id) return { ...post, pinned: 0 };
            if (changes.staff_pinned === 1) return { ...post, staff_pinned: 0, staff_pinned_until: null };
            return post;
          });
          if (changes.staff_pinned === 1) return [...next].sort((a, b) => Number(b.staff_pinned ?? 0) - Number(a.staff_pinned ?? 0));
          return next;
        })} onRemove={(id) => setPosts((current) => current.filter((post) => post.id !== id))} onNavigate={selectNav} onMessage={userId => { setMessagePeer(userId); openMessages(); }} onOpenFullProfile={openFullProfile} /> :
        active === "marketplace" ? <Suspense fallback={<p className="dashboard-ranking-empty">Cargando marketplace…</p>}><MarketplacePreview initialItems={initialItems} userId={account.id} userCampus={account.campus}
          onMessage={seller => { setMessagePeer(seller); openMessages(); }} /></Suspense> :
        active === "profesores" ? <Suspense fallback={<p className="dashboard-ranking-empty">Cargando ranking…</p>}>{rankingError && !rankingCatalog ? <p className="dashboard-ranking-empty">{rankingError}</p> : rankingCatalog && rankingReviews ? <DashboardProfessorRanking professors={rankingCatalog.professors} publicProfiles={rankingCatalog.publicProfessors} canonicalIds={rankingCatalog.canonicalIds} reviews={rankingReviews} rankingSubjects={rankingCatalog.subjects} viewerFaculty={account.faculty} routeProfessorKey={selectedProfessorKey} onProfessorSelection={onProfessorSelection} /> : <p className="dashboard-ranking-empty">Cargando ranking…</p>}</Suspense> :
        active === "comida" ? <Suspense fallback={<p className="dashboard-ranking-empty">Cargando restaurantes…</p>}><FoodSection campus={account.campus} faculty={account.faculty} viewerId={account.id} viewerName={account.name} /></Suspense> :
        active === "perfil" ? <ProfileSection account={account} username={username} hasAvatar={hasAvatar} onOpenFullProfile={openFullProfile} onMessage={userId => { setMessagePeer(userId); openMessages(); }} /> :
        active === "horarios" ? <SavedSchedulesSection initialPlans={initialPlans} onCreateSchedule={createSchedule} /> :
        active === "notificaciones" ? <NotificationsSection notifications={personalNotifications} onFeed={(postId, commentId) => void openNotification(postId, commentId)} onOpenProfile={openFullProfile} onFriendResponded={(id) => setPersonalNotifications((current) => current.filter((item) => item.id !== id))} /> :
        active === "soporte" ? <SupportSection canManage={["admin", "staff", "mod"].includes(account.role)} onOpenTicket={(peer) => { setMessagePeer(peer); openMessages(); }} /> :
        <SettingsSection account={account} onProfile={() => selectSidebar("perfil")} onSupport={() => selectSidebar("soporte")} />}
      </motion.section>
    </AnimatePresence>
    </div>
    <div className="dashboard-account-dock">
      <div className="dashboard-account-menu" ref={accountMenuRef} data-open={accountOpen}>
        <button type="button" className="dashboard-account-trigger" aria-expanded={accountOpen} aria-controls="dashboard-account-options" onClick={() => setAccountOpen((value) => !value)} data-cuelume-open="">
          <Avatar size="sm" className="dashboard-account-avatar" aria-hidden="true">{hasAvatar && <Avatar.Image src="/api/auth/avatar" alt="" />}<Avatar.Fallback><UserRound size={17} /></Avatar.Fallback></Avatar>
          <span className="dashboard-account-name">{username}</span><ChevronDown className="dashboard-account-chevron" size={17} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <div className="dashboard-account-expand" id="dashboard-account-options" inert={!accountOpen}>
          <div className="dashboard-account-options">
            <button type="button" className="dashboard-account-item" onClick={() => selectSidebar("soporte")}><LifeBuoy size={18} strokeWidth={1.8} aria-hidden="true" />Soporte</button>
            <form action="/api/auth/logout" method="post" className="dashboard-account-logout"><button type="submit" className="dashboard-account-item dashboard-account-item-danger" data-cuelume-close=""><LogOut size={18} strokeWidth={1.8} aria-hidden="true" />Cerrar sesión</button></form>
          </div>
        </div>
      </div>
      <span className="dashboard-version" aria-label={`Versión ${packageInfo.version}`}>v{packageInfo.version}</span>
    </div>
    <div className="dashboard-message-dock" data-open={messagesOpen} data-dock-size={messageDockSize}>
      {messagesOpen && <button type="button" className="dashboard-message-close" aria-label="Cerrar mensajes" onClick={toggleMessages}><X size={22} strokeWidth={1.8} aria-hidden="true" /></button>}
      <div className="dashboard-message-window" data-open={messagesOpen} data-expanded={messagePanelVisible}>
        <DirectMessages userId={account.id} viewerRole={account.role} viewerAccent={account.favoriteColor} peer={messagePeer} onPeerChange={setMessagePeer} onUnreadChange={setUnreadMessages} open={messagesOpen} onToggle={toggleMessages} unreadCount={messageDockSize === "expanded" ? unreadMessages : 0} onOpenFullProfile={openFullProfile} />
      </div>
      {unreadMessages > 0 && !messagesOpen && messageDockSize === "compact" && <span className="dashboard-message-badge" aria-label={`${unreadMessages} conversaciones sin leer`}>{unreadMessages > 9 ? "9+" : unreadMessages}</span>}
    </div>
  </div>;
}
