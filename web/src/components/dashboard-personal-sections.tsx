"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Alert,
  AlertDialog,
  Avatar,
  Button,
  Card,
  EmptyState,
  Input,
  InputOTP,
  Label,
  ListBox,
  Select,
  Switch,
  TextArea,
  Typography,
  useOverlayState,
} from "@heroui/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Bell,
  Camera,
  Check,
  Download,
  FolderOpen,
  Heart,
  Link2,
  Mail,
  MessageCircle,
  Moon,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  X,
  RectangleEllipsis,
  ArrowLeft,
  LogOut,
  LifeBuoy,
} from "lucide-react";
import { defaultAvatarFor } from "@/lib/default-avatar";
import { DiscordMark } from "@/components/discord-mark";
import { getAppTheme, setAppTheme } from "@/components/app-theme";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import {
  getMessageDockSize,
  setMessageDockSize,
  type MessageDockSize,
} from "@/components/message-dock-size";
import { ProfileWall } from "@/components/profile-wall";
import { academicOptions } from "@/lib/academic-offer";
import type { PersonalNotification, SavedPlanRow } from "@/lib/db";
import {
  accentChoicesFor,
  normalizeProfileAccent,
} from "@/lib/profile-accents";
import type { Bundle } from "@/lib/scheduler";
import { SavedScheduleCalendar } from "@/components/saved-schedule-calendar";
import { exportScheduleImage } from "@/lib/schedule-image";

export type DashboardAccount = {
  id: string;
  email: string;
  name: string;
  firstName: string;
  lastName: string;
  campus: string | null;
  faculty: string | null;
  career: string | null;
  bio: string | null;
  birthDate: string | null;
  website: string | null;
  usernameChangedAt: string | null;
  hasBanner: boolean;
  favoriteColor: string | null;
  savedPlans: number;
  role: string;
  showCampus: boolean;
  showFaculty: boolean;
  discordUsername: string | null;
  showCareer: boolean;
  allowPostLikes: boolean;
  allowPostComments: boolean;
  xp: number;
};

function usernameLockedUntil(changedAt: string | null) {
  if (!changedAt) return null;
  const stamp = Date.parse(
    changedAt.includes("T") ? changedAt : `${changedAt.replace(" ", "T")}Z`,
  );
  if (!Number.isFinite(stamp)) return null;
  const unlock = stamp + 14 * 24 * 60 * 60 * 1000;
  return Date.now() < unlock ? unlock : null;
}

async function responseMessage(response: Response, fallback: string) {
  const result = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return result?.error ?? fallback;
}

export function ProfileSection({
  account,
  username,
  hasAvatar,
  onOpenFullProfile,
  onMessage,
}: {
  account: DashboardAccount;
  username: string;
  hasAvatar: boolean;
  onOpenFullProfile: (userId: string) => void;
  onMessage?: (userId: string) => void;
}) {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [editing, setEditing] = useState(false);
  const [user, setUser] = useState(username);
  const [firstName, setFirstName] = useState(
    account.firstName || account.name.split(" ")[0] || "",
  );
  const [lastName, setLastName] = useState(
    account.lastName || account.name.split(" ").slice(1).join(" ") || "",
  );
  const [bio, setBio] = useState(account.bio ?? "");
  const [birthDate, setBirthDate] = useState(account.birthDate ?? "");
  const [campus, setCampus] = useState(account.campus ?? "");
  const [faculty, setFaculty] = useState(account.faculty ?? "");
  const [career, setCareer] = useState(account.career ?? "");
  const [website, setWebsite] = useState(account.website ?? "");
  const [favoriteColor, setFavoriteColor] = useState(
    normalizeProfileAccent(account.favoriteColor),
  );
  const [avatar, setAvatar] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [banner, setBanner] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const [cropSource, setCropSource] = useState<{
    file: File;
    kind: "avatar" | "banner";
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const campuses = [...new Set(academicOptions.map((option) => option.campus))];
  const faculties = [
    ...new Set(
      academicOptions
        .filter((option) => option.campus === campus)
        .map((option) => option.faculty),
    ),
  ];
  const careerOptions = [
    ...new Set(
      academicOptions
        .filter(
          (option) => option.campus === campus && option.faculty === faculty,
        )
        .map((option) => option.career),
    ),
  ];
  const usernameUnlock = usernameLockedUntil(account.usernameChangedAt);
  const usernameLocked = Boolean(usernameUnlock);

  function pickMedia(kind: "avatar" | "banner", file?: File | null) {
    if (!file) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > (kind === "avatar" ? 2 : 4) * 1024 * 1024
    ) {
      setMessage(
        `Elige una imagen PNG, JPEG o WebP de hasta ${kind === "avatar" ? 2 : 4} MB.`,
      );
      return;
    }
    setMessage("");
    setCropSource({ file, kind });
  }

  useEffect(() => {
    if (!avatar) {
      setAvatarPreview(null);
      return;
    }
    const url = URL.createObjectURL(avatar);
    setAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatar]);

  useEffect(() => {
    if (!banner) {
      setBannerPreview(null);
      return;
    }
    const url = URL.createObjectURL(banner);
    setBannerPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [banner]);

  useEffect(() => {
    if (!editing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setEditing(false);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [editing, busy]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    const form = new FormData();
    for (const [key, value] of Object.entries({
      username: user,
      firstName,
      lastName,
      bio,
      birthDate,
      campus,
      faculty,
      career,
      website,
      color: favoriteColor,
    }))
      form.set(key, value);
    if (avatar) form.set("avatar", avatar);
    if (banner) form.set("banner", banner);
    try {
      const response = await fetch("/api/auth/profile", {
        method: "PATCH",
        body: form,
      });
      if (!response.ok)
        throw new Error(
          await responseMessage(response, "No pudimos guardar el perfil."),
        );
      setEditing(false);
      setAvatar(null);
      setBanner(null);
      setMessage("Perfil actualizado.");
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No pudimos guardar el perfil.",
      );
    } finally {
      setBusy(false);
    }
  }

  const editForm =
    typeof document === "undefined"
      ? null
      : createPortal(
          <AnimatePresence>
            {editing && (
              <motion.div
                key="profile-edit"
                className="profile-edit-overlay"
                role="presentation"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.2 }}
                onClick={() => {
                  if (!busy) setEditing(false);
                }}
              >
                <motion.form
                  className="profile-edit-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Editar perfil"
                  initial={
                    reducedMotion ? false : { opacity: 0, y: 24, scale: 0.98 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reducedMotion
                      ? undefined
                      : { opacity: 0, y: 16, scale: 0.98 }
                  }
                  transition={{
                    duration: reducedMotion ? 0 : 0.28,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={(event) => event.stopPropagation()}
                  onSubmit={(event) => void save(event)}
                >
                  <header className="profile-edit-header">
                    <button
                      type="button"
                      className="profile-edit-close"
                      aria-label="Cerrar"
                      onClick={() => setEditing(false)}
                    >
                      <X size={20} />
                    </button>
                    <strong>Editar perfil</strong>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      isDisabled={busy}
                    >
                      {busy ? "Guardando…" : "Guardar"}
                    </Button>
                  </header>
                  <div className="profile-edit-scroll">
                    <div className="profile-edit-media">
                      <div
                        className="profile-edit-banner"
                        style={
                          bannerPreview || account.hasBanner
                            ? {
                                backgroundImage: `url("${bannerPreview ?? "/api/auth/banner"}")`,
                              }
                            : undefined
                        }
                      >
                        <label
                          className="profile-edit-camera"
                          title="Cambiar banner"
                        >
                          <Camera size={18} />
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            aria-label="Cambiar banner"
                            onChange={(event) => {
                              pickMedia("banner", event.target.files?.[0]);
                              event.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                      <label
                        className="profile-edit-avatar"
                        title="Cambiar foto"
                      >
                        <Avatar size="lg" className="profile-edit-avatar-image">
                          {(avatarPreview || hasAvatar) && (
                            <Avatar.Image
                              src={avatarPreview ?? "/api/auth/avatar"}
                              alt=""
                            />
                          )}
                          <Avatar.Fallback>
                            <UserRound size={32} />
                          </Avatar.Fallback>
                        </Avatar>
                        <span className="profile-edit-camera is-avatar">
                          <Camera size={16} />
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          aria-label="Cambiar foto"
                          onChange={(event) => {
                            pickMedia("avatar", event.target.files?.[0]);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    <div className="profile-edit-fields">
                      <label>
                        Nombre
                        <Input
                          value={firstName}
                          onChange={(event) => setFirstName(event.target.value)}
                          required
                          minLength={2}
                          maxLength={80}
                        />
                      </label>
                      <label>
                        Apellido
                        <Input
                          value={lastName}
                          onChange={(event) => setLastName(event.target.value)}
                          required
                          minLength={2}
                          maxLength={80}
                        />
                      </label>
                      <label className="profile-edit-wide">
                        <span className="profile-edit-label-row">
                          <span className="profile-edit-label-title">
                            Usuario
                          </span>
                          <span className="profile-edit-label-note">
                            Solo se puede cambiar cada 14 días
                          </span>
                        </span>
                        <div className="profile-edit-username">
                          <span aria-hidden="true">@</span>
                          <Input
                            value={user}
                            onChange={(event) =>
                              setUser(
                                event.target.value
                                  .replace(/^@/, "")
                                  .toLowerCase(),
                              )
                            }
                            required
                            minLength={3}
                            maxLength={24}
                            disabled={usernameLocked}
                            aria-describedby="username-change-hint"
                          />
                        </div>
                        {usernameLocked && usernameUnlock && (
                          <small
                            id="username-change-hint"
                            className="profile-edit-hint"
                          >
                            Podrás cambiarlo de nuevo el{" "}
                            {new Intl.DateTimeFormat("es-MX", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            }).format(usernameUnlock)}
                            .
                          </small>
                        )}
                      </label>
                      <label className="profile-edit-wide">
                        Bio
                        <TextArea
                          value={bio}
                          onChange={(event) => setBio(event.target.value)}
                          maxLength={240}
                          rows={3}
                        />
                      </label>
                      <label>
                        Fecha de nacimiento
                        <Input
                          type="date"
                          value={birthDate}
                          max={new Date().toISOString().slice(0, 10)}
                          onChange={(event) => setBirthDate(event.target.value)}
                        />
                      </label>
                      <label>
                        Sitio web
                        <Input
                          value={website}
                          onChange={(event) => setWebsite(event.target.value)}
                          placeholder="https://tu-sitio.com"
                          maxLength={200}
                          inputMode="url"
                        />
                      </label>
                      <Select
                        value={campus || null}
                        placeholder="Elige tu campus"
                        onChange={(value) => {
                          setCampus(String(value ?? ""));
                          setFaculty("");
                          setCareer("");
                        }}
                      >
                        <Label>Ubicación</Label>
                        <Select.Trigger>
                          <Select.Value />
                          <Select.Indicator />
                        </Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            {campuses.map((value) => (
                              <ListBox.Item
                                id={value}
                                key={value}
                                textValue={value}
                              >
                                {value}
                              </ListBox.Item>
                            ))}
                          </ListBox>
                        </Select.Popover>
                      </Select>
                      <Select
                        value={faculty || null}
                        placeholder="Elige tu facultad"
                        isDisabled={!campus}
                        onChange={(value) => {
                          setFaculty(String(value ?? ""));
                          setCareer("");
                        }}
                      >
                        <Label>Facultad</Label>
                        <Select.Trigger>
                          <Select.Value />
                          <Select.Indicator />
                        </Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            {faculties.map((value) => (
                              <ListBox.Item
                                id={value}
                                key={value}
                                textValue={value}
                              >
                                {value}
                              </ListBox.Item>
                            ))}
                          </ListBox>
                        </Select.Popover>
                      </Select>
                      <Select
                        className="profile-edit-wide"
                        value={career || null}
                        placeholder="Elige tu carrera"
                        isDisabled={!faculty}
                        onChange={(value) => setCareer(String(value ?? ""))}
                      >
                        <Label>Carrera</Label>
                        <Select.Trigger>
                          <Select.Value />
                          <Select.Indicator />
                        </Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            {careerOptions.map((value) => (
                              <ListBox.Item
                                id={value}
                                key={value}
                                textValue={value}
                              >
                                {value}
                              </ListBox.Item>
                            ))}
                          </ListBox>
                        </Select.Popover>
                      </Select>
                      <fieldset className="profile-edit-wide profile-accent-picker">
                        <legend>Color de acento</legend>
                        <div
                          className="profile-accent-swatches"
                          role="radiogroup"
                          aria-label="Color de acento del perfil"
                        >
                          {accentChoicesFor(favoriteColor).map((choice) => {
                            const selected = favoriteColor === choice.hex;
                            return (
                              <button
                                key={choice.hex}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                aria-label={choice.label}
                                title={choice.label}
                                className="profile-accent-swatch"
                                data-selected={selected || undefined}
                                style={{ ["--swatch" as string]: choice.hex }}
                                onClick={() => setFavoriteColor(choice.hex)}
                              >
                                {selected && (
                                  <Check size={14} aria-hidden="true" />
                                )}
                                <span>{choice.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </fieldset>
                      {message && (
                        <p
                          role="alert"
                          className="dashboard-form-message profile-edit-wide"
                        >
                          {message}
                        </p>
                      )}
                    </div>
                  </div>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        );

  return (
    <>
      <ProfileWall
        userId={account.id}
        account={account}
        username={username}
        hasAvatar={hasAvatar}
        editing={editing}
        onEdit={() => {
          setEditing((value) => !value);
          setMessage("");
        }}
        editForm={editForm}
        onOpenFullProfile={onOpenFullProfile}
        onMessage={onMessage}
      />
      {cropSource && (
        <ImageCropDialog
          file={cropSource.file}
          kind={cropSource.kind}
          onCancel={() => setCropSource(null)}
          onCropped={(file) => {
            if (cropSource.kind === "avatar") setAvatar(file);
            else setBanner(file);
            setCropSource(null);
          }}
        />
      )}
    </>
  );
}

export function NotificationsSection({
  notifications,
  onFeed,
  onOpenProfile,
  onFriendResponded,
}: {
  notifications: PersonalNotification[];
  onFeed: (postId: string, commentId: string | null) => void;
  onOpenProfile?: (userId: string) => void;
  onFriendResponded?: (notificationId: string) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const openNotification = (item: PersonalNotification) => {
    if (item.kind === "friend_request") {
      if (item.actor_id) onOpenProfile?.(item.actor_id);
      return;
    }
    onFeed(item.post_id, item.comment_id);
  };
  const respondFriend = async (
    item: PersonalNotification,
    action: "accept" | "decline",
  ) => {
    if (busyId || item.kind !== "friend_request") return;
    setBusyId(item.id);
    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(item.post_id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      if (!response.ok) return;
      onFriendResponded?.(item.id);
    } finally {
      setBusyId(null);
    }
  };
  return (
    <div className="dashboard-section-stack dashboard-notifications">
      {notifications.length ? (
        notifications.map((item) => (
          <article
            key={item.id}
            className="dashboard-notification-card"
            data-kind={item.kind}
            role="button"
            tabIndex={0}
            onClick={() => openNotification(item)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openNotification(item);
              }
            }}
          >
            <span
              className="dashboard-notification-icon"
              data-kind={
                item.kind === "like"
                  ? "like"
                  : item.kind === "friend_request"
                    ? "friend"
                    : "comment"
              }
              aria-hidden="true"
            >
              {item.kind === "like" ? (
                <Heart size={18} strokeWidth={1.8} fill="currentColor" />
              ) : item.kind === "friend_request" ? (
                <UserRound size={18} strokeWidth={1.8} fill="currentColor" />
              ) : (
                <MessageCircle
                  size={18}
                  strokeWidth={1.8}
                  fill="currentColor"
                />
              )}
            </span>
            <div className="dashboard-notification-content">
              <p>
                <strong>{item.actor}</strong>{" "}
                {item.kind === "like"
                  ? "le dio me gusta a tu publicación"
                  : item.kind === "reply"
                    ? "respondió a tu comentario"
                    : item.kind === "mention"
                      ? "te mencionó en una publicación"
                      : item.kind === "friend_request"
                        ? "te envió una solicitud de amistad"
                        : "comentó una publicación relacionada contigo"}
              </p>
              {item.kind !== "friend_request" && (
                <p
                  className="dashboard-notification-detail"
                  title={item.detail}
                >
                  {item.detail}
                </p>
              )}
              {item.kind === "friend_request" && (
                <div
                  className="dashboard-notification-friend-actions"
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant="primary"
                    className="dashboard-notification-friend-accept"
                    isDisabled={busyId === item.id}
                    onPress={() => void respondFriend(item, "accept")}
                  >
                    <Check size={14} aria-hidden="true" />
                    Aceptar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="dashboard-notification-friend-decline"
                    aria-label={`Rechazar solicitud de ${item.actor}`}
                    isDisabled={busyId === item.id}
                    onPress={() => void respondFriend(item, "decline")}
                  >
                    <X size={14} aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
            {item.kind === "friend_request" ? (
              <span
                className="dashboard-notification-preview dashboard-notification-preview-avatar"
                aria-hidden="true"
              >
                <img
                  src={
                    item.actor_avatar_id
                      ? `/api/auth/avatar?user=${encodeURIComponent(item.actor_avatar_id)}`
                      : defaultAvatarFor(item.actor)
                  }
                  alt=""
                  loading="lazy"
                />
              </span>
            ) : item.preview_media_id ? (
              <span
                className="dashboard-notification-preview"
                aria-hidden="true"
              >
                <img
                  src={`/api/media/${encodeURIComponent(item.preview_media_id)}`}
                  alt=""
                  loading="lazy"
                />
              </span>
            ) : null}
          </article>
        ))
      ) : (
        <Card className="dashboard-info-card dashboard-empty-state">
          <Bell size={22} />
          <Typography type="body-sm">
            No tienes notificaciones todavía.
          </Typography>
          <Typography type="body-sm" color="muted">
            Aquí aparecerán las interacciones con tus publicaciones.
          </Typography>
        </Card>
      )}
    </div>
  );
}

export function SettingsSection({
  account,
  onProfile,
  onSupport,
}: {
  account: DashboardAccount;
  onProfile: () => void;
  onSupport: () => void;
}) {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [likes, setLikes] = useState(account.allowPostLikes);
  const [comments, setComments] = useState(account.allowPostComments);
  const [darkMode, setDarkMode] = useState(false);
  const [messageDockSize, setMessageDockSizeState] =
    useState<MessageDockSize>("expanded");
  const [editingEmail, setEditingEmail] = useState(false);
  const [editingPassword, setEditingPassword] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [closeSessions, setCloseSessions] = useState(true);
  const [verified, setVerified] = useState(false);
  const [devCode, setDevCode] = useState("");
  const [discordUser, setDiscordUser] = useState(account.discordUsername);
  const [discordMessage, setDiscordMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setDarkMode(getAppTheme() === "dark");
    setMessageDockSizeState(getMessageDockSize());
  }, []);
  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get("discord");
    if (status === "connected")
      setDiscordMessage("Cuenta de Discord vinculada.");
    else if (status === "claimed")
      setDiscordMessage(
        "Esa cuenta de Discord ya está vinculada a otra cuenta.",
      );
    else if (status === "unavailable")
      setDiscordMessage("La conexión con Discord aún no está configurada.");
    else if (status)
      setDiscordMessage("No se pudo vincular Discord. Inténtalo de nuevo.");
  }, []);
  async function unlinkDiscord() {
    setDiscordMessage("");
    const response = await fetch("/api/discord/link", {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      setDiscordMessage("No se pudo desvincular Discord.");
      return;
    }
    setDiscordUser(null);
    setDiscordMessage("Cuenta de Discord desvinculada.");
    window.dispatchEvent(new Event("uabc:xp-updated"));
    router.refresh();
  }
  async function update(nextLikes: boolean, nextComments: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allowPostLikes: nextLikes,
          allowPostComments: nextComments,
        }),
      });
      if (!response.ok)
        throw new Error(
          await responseMessage(response, "No pudimos guardar la preferencia."),
        );
      setLikes(nextLikes);
      setComments(nextComments);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No pudimos guardar la preferencia.",
      );
    } finally {
      setBusy(false);
    }
  }

  function closeEmail() {
    setEditingEmail(false);
    setNewEmail("");
    setPassword("");
    setCode("");
    setDevCode("");
    setCodeSent(false);
    setVerified(false);
    setEmailMessage("");
    setCloseSessions(true);
  }

  function closePassword() {
    setEditingPassword(false);
    setNewPassword("");
    setPassword("");
    setPasswordMessage("");
    setCloseSessions(true);
  }

  async function sendJson(url: string, method: string, body: object) {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok)
      throw new Error(
        await responseMessage(response, "No pudimos cambiar el correo."),
      );
    return response.json();
  }

  async function applyEmail(email: string) {
    await sendJson(
      `/api/users/${encodeURIComponent(account.id)}/email`,
      "PATCH",
      { new_email: email, password, close_sessions: closeSessions },
    );
    closeEmail();
    router.refresh();
  }

  async function saveEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setEmailMessage("");
    const email = newEmail.trim().toLowerCase();
    try {
      if (verified) {
        await applyEmail(email);
        return;
      }
      const result = await sendJson("/api/auth/otp", "POST", { email });
      setCode("");
      setDevCode(result.devCode ?? "");
      setCodeSent(true);
    } catch (cause) {
      setEmailMessage(
        cause instanceof Error
          ? cause.message
          : "No pudimos cambiar el correo.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setPasswordMessage("");
    try {
      await sendJson(
        `/api/users/${encodeURIComponent(account.id)}/password`,
        "PATCH",
        { new_password: newPassword, password, close_sessions: closeSessions },
      );
      closePassword();
      router.refresh();
    } catch (cause) {
      setPasswordMessage(
        cause instanceof Error
          ? cause.message
          : "No pudimos cambiar la contraseña.",
      );
    } finally {
      setBusy(false);
    }
  }

  // Paso 2: se ejecuta solo al escribir el sexto dígito
  async function confirmEmail(value: string) {
    if (busy) return;
    setBusy(true);
    setEmailMessage("");
    const email = newEmail.trim().toLowerCase();
    let codeAccepted = false;
    try {
      await sendJson("/api/auth/otp/verify", "POST", { email, code: value });
      codeAccepted = true;
      setVerified(true);
      await applyEmail(email);
    } catch (cause) {
      // Si falló el guardado (p. ej. contraseña), vuelve al primer modal
      if (codeAccepted) setCodeSent(false);
      setEmailMessage(
        cause instanceof Error
          ? cause.message
          : "No pudimos cambiar el correo.",
      );
    } finally {
      setBusy(false);
    }
  }

  const emailForm =
    typeof document === "undefined"
      ? null
      : createPortal(
          <AnimatePresence>
            {editingEmail && !codeSent && (
              <motion.div
                key="email-edit"
                className="profile-edit-overlay"
                role="presentation"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.2 }}
                onClick={() => {
                  if (!busy) closeEmail();
                }}
              >
                <motion.form
                  className="profile-edit-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Cambiar correo"
                  initial={
                    reducedMotion ? false : { opacity: 0, y: 24, scale: 0.98 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reducedMotion
                      ? undefined
                      : { opacity: 0, y: 16, scale: 0.98 }
                  }
                  transition={{
                    duration: reducedMotion ? 0 : 0.28,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={(event) => event.stopPropagation()}
                  onSubmit={(event) => void saveEmail(event)}
                >
                  <header className="profile-edit-header">
                    <button
                      type="button"
                      className="profile-edit-close"
                      aria-label="Cerrar"
                      disabled={busy}
                      onClick={closeEmail}
                    >
                      <X size={20} />
                    </button>
                    <strong>Cambiar correo</strong>

                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      isDisabled={busy}
                    >
                      {busy ? "Un momento…" : "Siguiente"}
                    </Button>
                  </header>
                  <div className="profile-edit-scroll">
                    <div className="profile-edit-fields">
                      <label className="profile-edit-wide">
                        Nuevo correo
                        <Input
                          type="email"
                          value={newEmail}
                          required
                          maxLength={254}
                          autoComplete="email"
                          onChange={(event) => {
                            setNewEmail(event.target.value);
                            setVerified(false);
                          }}
                        />
                      </label>
                      <label className="profile-edit-wide">
                        Contraseña
                        <Input
                          type="password"
                          value={password}
                          required
                          maxLength={200}
                          autoComplete="current-password"
                          onChange={(event) => setPassword(event.target.value)}
                        />
                      </label>
                      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        Cerrar sesiones
                        <Switch
                          aria-label="Cerrar las demás sesiones"
                          isSelected={closeSessions}
                          isDisabled={busy}
                          onChange={setCloseSessions}
                        >
                          <Switch.Content>
                            <Switch.Control>
                              <Switch.Thumb />
                            </Switch.Control>
                          </Switch.Content>
                        </Switch>
                      </span>
                      {emailMessage && (
                        <p
                          role="alert"
                          className="dashboard-form-message profile-edit-wide"
                        >
                          {emailMessage}
                        </p>
                      )}
                    </div>
                  </div>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        );

  const codeForm =
    typeof document === "undefined"
      ? null
      : createPortal(
          <AnimatePresence>
            {editingEmail && codeSent && (
              <motion.div
                key="email-code"
                className="profile-edit-overlay"
                role="presentation"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0 }}
              >
                <div
                  className="profile-edit-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Verificar correo"
                >
                  <section className="auth-bento-main">
                    <button
                      type="button"
                      className="profile-edit-close"
                      aria-label="Cerrar"
                      disabled={busy}
                      onClick={closeEmail}
                    >
                      <X size={20} />
                    </button>
                    <Typography type="h1">Verifica tu correo</Typography>
                    <button
                      type="button"
                      className="auth-step-back"
                      disabled={busy}
                      onClick={() => {
                        setCodeSent(false);
                        setCode("");
                        setEmailMessage("");
                      }}
                    >
                      <ArrowLeft size={14} aria-hidden="true" />
                      {newEmail.trim().toLowerCase()}
                    </button>
                    <div className="auth-otp-field">
                      <Label>Código de seis dígitos</Label>
                      <InputOTP
                        autoFocus
                        maxLength={6}
                        pattern="^[0-9]+$"
                        inputMode="numeric"
                        value={code}
                        isDisabled={busy}
                        isInvalid={Boolean(emailMessage)}
                        onChange={(value) => {
                          setCode(value);
                          setEmailMessage("");
                        }}
                        onComplete={(value) => void confirmEmail(value)}
                      >
                        <InputOTP.Group>
                          {Array.from({ length: 6 }, (_, index) => (
                            <InputOTP.Slot index={index} key={index} />
                          ))}
                        </InputOTP.Group>
                      </InputOTP>
                      {devCode && (
                        <span className="auth-dev-code">
                          Código de prueba local: <strong>{devCode}</strong>
                        </span>
                      )}
                      {emailMessage && (
                        <span className="auth-field-error" role="alert">
                          {emailMessage}
                        </span>
                      )}
                    </div>
                  </section>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        );

  const passwordForm =
    typeof document === "undefined"
      ? null
      : createPortal(
          <AnimatePresence>
            {editingPassword  && (
              <motion.div
                key="password-edit"
                className="profile-edit-overlay"
                role="presentation"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.2 }}
                onClick={() => {
                  if (!busy) closeEmail();
                }}
              >
                <motion.form
                  className="profile-edit-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Cambiar correo"
                  initial={
                    reducedMotion ? false : { opacity: 0, y: 24, scale: 0.98 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reducedMotion
                      ? undefined
                      : { opacity: 0, y: 16, scale: 0.98 }
                  }
                  transition={{
                    duration: reducedMotion ? 0 : 0.28,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={(event) => event.stopPropagation()}
                  onSubmit={(event) => void savePassword(event)}
                >
                  <header className="profile-edit-header">
                    <button
                      type="button"
                      className="profile-edit-close"
                      aria-label="Cerrar"
                      disabled={busy}
                      onClick={closePassword}
                    >
                      <X size={20} />
                    </button>
                    <strong>Cambiar contraseña</strong>

                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      isDisabled={busy}
                    >
                      {busy ? "Un momento…" : "Confirmar"}
                    </Button>
                  </header>
                  <div className="profile-edit-scroll">
                    <div className="profile-edit-fields">
                      <label className="profile-edit-wide">
                        Contraseña actual
                        <Input
                          type="password"
                          value={password}
                          required
                          maxLength={200}
                          autoComplete="current-password"
                          onChange={(event) => {
                            setPassword(event.target.value);
                          }}
                        />
                      </label>
                      <label className="profile-edit-wide">
                        Nueva contraseña
                        <Input
                          type="password"
                          value={newPassword}
                          required
                          maxLength={200}
                          autoComplete="current-password"
                          onChange={(event) => setNewPassword(event.target.value)}
                        />
                      </label>
                      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        Cerrar sesiones
                        <Switch
                          aria-label="Cerrar las demás sesiones"
                          isSelected={closeSessions}
                          isDisabled={busy}
                          onChange={setCloseSessions}
                        >
                          <Switch.Content>
                            <Switch.Control>
                              <Switch.Thumb />
                            </Switch.Control>
                          </Switch.Content>
                        </Switch>
                      </span>
                      {passwordMessage && (
                        <p
                          role="alert"
                          className="dashboard-form-message profile-edit-wide"
                        >
                          {passwordMessage}
                        </p>
                      )}
                    </div>
                  </div>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        );


  return (
    <div className="dashboard-section-stack">
      <Card className="dashboard-info-card">
        <Typography type="h3">Apariencia</Typography>
        <div className="dashboard-toggle-list">
          <div>
            <span>
              <strong>
                <Moon size={16} aria-hidden="true" /> Modo oscuro
              </strong>
              <small>
                Usa colores oscuros en la app y el generador de horarios.
              </small>
            </span>
            <Switch
              aria-label="Modo oscuro"
              isSelected={darkMode}
              onChange={(value) => {
                setDarkMode(value);
                setAppTheme(value ? "dark" : "light");
              }}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
          </div>
          <div>
            <span>
              <strong>
                <MessageCircle size={16} aria-hidden="true" /> Pestaña de
                mensajes
              </strong>
              <small>Tamaño de la pestaña cuando está cerrada.</small>
            </span>
            <div
              className="dashboard-size-options"
              role="group"
              aria-label="Tamaño de la pestaña de mensajes"
            >
              <button
                type="button"
                aria-pressed={messageDockSize === "compact"}
                onClick={() => {
                  setMessageDockSizeState("compact");
                  setMessageDockSize("compact");
                }}
              >
                Compacta
              </button>
              <button
                type="button"
                aria-pressed={messageDockSize === "expanded"}
                onClick={() => {
                  setMessageDockSizeState("expanded");
                  setMessageDockSize("expanded");
                }}
              >
                Extendida
              </button>
            </div>
          </div>
        </div>
      </Card>
      <Card className="dashboard-info-card">
        <Typography type="h3">Interacciones</Typography>
        <div className="dashboard-toggle-list">
          <div>
            <span>
              <strong>
                <Heart size={16} aria-hidden="true" />
                Permitir me gusta
              </strong>
              <small>
                Otras personas pueden reaccionar a tus publicaciones.
              </small>
            </span>
            <Switch
              aria-label="Permitir me gusta"
              isSelected={likes}
              isDisabled={busy}
              onChange={(value) => void update(value, comments)}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
          </div>
          <div>
            <span>
              <strong>
                <MessageCircle size={16} aria-hidden="true" />
                Permitir comentarios
              </strong>
              <small>
                Otras personas pueden responder a tus publicaciones.
              </small>
            </span>
            <Switch
              aria-label="Permitir comentarios"
              isSelected={comments}
              isDisabled={busy}
              onChange={(value) => void update(likes, value)}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
          </div>
        </div>
        {error && (
          <p role="alert" className="dashboard-form-message">
            {error}
          </p>
        )}
      </Card>
      <Card className="dashboard-info-card dashboard-settings-account">
        <Typography type="h3">Cuenta</Typography>
        <dl>
          <div>
            <dt>
              <Mail size={16} aria-hidden="true" />
              Correo
            </dt>
            <dd style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {account.email}
              <Button
                size="sm"
                variant="outline"
                aria-label="Editar correo"
                onPress={() => {
                  setEditingEmail(true);
                }}
              >
                <Pencil size={12} aria-hidden="true" />
              </Button>
            </dd>
          </div>
          <div>
            <dt>
              <RectangleEllipsis size={16} aria-hidden="true" />
              Contraseña
            </dt>
            <dd style={{ display: "flex", alignItems: "center", gap: 8 }}>
              ***
              <Button
                size="sm"
                variant="outline"
                aria-label="Editar contraseña"
                onPress={() => {
                  setEditingPassword(true);
                }}
              >
                <Pencil size={12} aria-hidden="true" />
              </Button>
            </dd>
          </div>
          <div>
            <dt>
              <Link2 size={16} aria-hidden="true" />
              Discord
            </dt>
            <dd>{discordUser ? `@${discordUser}` : "Sin vincular"}</dd>
          </div>
        </dl>
        <div className="dashboard-account-actions">
          <Button variant="outline" onPress={onProfile}>
            <Pencil size={16} aria-hidden="true" />
            Editar perfil
          </Button>

          <Button variant="danger-soft" onPress={() => alert("Proximamente!")}>
            Desactivar cuenta
          </Button>

          <Button variant="danger" onPress={() => alert("Proximamente!")}>
            Eliminar cuenta
          </Button>

          {discordUser ? (
            <Button variant="outline" onPress={() => void unlinkDiscord()}>
              Desvincular Discord
            </Button>
          ) : (
            <a className="dashboard-discord-link" href="/api/discord/connect">
              <DiscordMark />
              Conectar con Discord
            </a>
          )}
        </div>
        <div className="dashboard-settings-mobile-actions">
          <Button variant="outline" onPress={onSupport}><LifeBuoy size={16} aria-hidden="true" />Soporte</Button>
          <form action="/api/auth/logout" method="post"><Button type="submit" variant="danger-soft"><LogOut size={16} aria-hidden="true" />Cerrar sesión</Button></form>
        </div>
        {discordMessage && (
          <p className="dashboard-form-message" role="status">
            {discordMessage}
          </p>
        )}
      </Card>
      {emailForm}
      {codeForm}
      {passwordForm}
    </div>
  );
}

export function SavedSchedulesSection({
  initialPlans,
  onCreateSchedule,
}: {
  initialPlans: SavedPlanRow[];
  onCreateSchedule: () => void;
}) {
  const router = useRouter();
  const [plans, setPlans] = useState(initialPlans);
  const [showImportNotice, setShowImportNotice] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const deleteDialog = useOverlayState();
  useEffect(() => {
    setPlans(initialPlans);
  }, [initialPlans]);
  async function remove(id: string) {
    setBusy(id);
    setError("");
    try {
      const response = await fetch(`/api/plans/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!response.ok)
        throw new Error(
          await responseMessage(response, "No pudimos eliminar el horario."),
        );
      setPlans((current) => current.filter((plan) => plan.id !== id));
      deleteDialog.close();
      setPendingDelete(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No pudimos eliminar el horario.",
      );
    } finally {
      setBusy(null);
    }
  }
  async function exportImage(id: string, number: number, bundles: Bundle[]) {
    if (exporting) return;
    setExporting(id);
    setError("");
    try {
      await exportScheduleImage(bundles, number);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No pudimos exportar el horario.",
      );
    } finally {
      setExporting(null);
    }
  }
  return (
    <div className="dashboard-section-stack">
      {plans.length > 0 && (
        <div className="dashboard-schedules-heading">
          <span />
          <Button variant="primary" onPress={onCreateSchedule}>
            <Plus size={16} />
            Crear horario
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="dashboard-form-message">
          {error}
        </p>
      )}
      {plans.length ? (
        plans.map((plan, index) => {
          let bundles: Bundle[] = [];
          try {
            bundles = JSON.parse(plan.data) as Bundle[];
          } catch {}
          return (
            <Card
              key={plan.id}
              className="dashboard-info-card dashboard-schedule-card"
            >
              <div className="dashboard-schedule-head">
                <Typography type="h3">
                  Calendario {plans.length - index}
                </Typography>
                <div className="dashboard-schedule-actions">
                  <Button
                    size="sm"
                    variant="outline"
                    className="dashboard-schedule-action"
                    isDisabled={exporting === plan.id || !bundles.length}
                    onPress={() =>
                      void exportImage(plan.id, plans.length - index, bundles)
                    }
                  >
                    <Download size={15} />
                    {exporting === plan.id ? "Exportando…" : "Exportar imagen"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="dashboard-schedule-action"
                    onPress={() =>
                      router.push(
                        `/dashboard/horarios?edit=${encodeURIComponent(plan.id)}`,
                      )
                    }
                  >
                    <Pencil size={15} />
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="dashboard-schedule-action dashboard-delete-plan"
                    isDisabled={busy === plan.id}
                    onPress={() => {
                      setPendingDelete(plan.id);
                      deleteDialog.open();
                    }}
                  >
                    <Trash2 size={15} />
                    Eliminar
                  </Button>
                </div>
              </div>
              <SavedScheduleCalendar bundles={bundles} />
            </Card>
          );
        })
      ) : (
        <EmptyState className="dashboard-schedules-empty">
          <span className="dashboard-schedules-empty-icon">
            <FolderOpen size={26} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <Typography type="h3">Aún no tienes horarios</Typography>
          <Typography type="body-sm" color="muted">
            Crea tu primer horario para organizar tus materias.
          </Typography>
          <div className="dashboard-schedules-empty-actions">
            <Button variant="primary" onPress={onCreateSchedule}>
              Crear horario
            </Button>
            <Button variant="outline" onPress={() => setShowImportNotice(true)}>
              Importar
            </Button>
          </div>
          {showImportNotice && (
            <Alert
              status="warning"
              className="dashboard-schedules-import-alert"
            >
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>
                  Importar horarios todavía no está disponible.
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )}
        </EmptyState>
      )}
      <AlertDialog
        isOpen={deleteDialog.isOpen}
        onOpenChange={deleteDialog.setOpen}
      >
        <AlertDialog.Backdrop>
          <AlertDialog.Container size="sm">
            <AlertDialog.Dialog>
              <AlertDialog.Header>
                <AlertDialog.Icon status="warning" />
                <AlertDialog.Heading>¿Eliminar horario?</AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body>
                El horario guardado se eliminará de tu cuenta.
              </AlertDialog.Body>
              <AlertDialog.Footer>
                <Button
                  variant="outline"
                  onPress={() => {
                    deleteDialog.close();
                    setPendingDelete(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  isDisabled={!pendingDelete || Boolean(busy)}
                  onPress={() => {
                    if (pendingDelete) void remove(pendingDelete);
                  }}
                >
                  Eliminar
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      </AlertDialog>
    </div>
  );
}
