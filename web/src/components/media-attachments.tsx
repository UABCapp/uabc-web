"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, FileText, ImagePlus, Paperclip, Smile, Video, X } from "lucide-react";
import { Button } from "@heroui/react";
import type { MediaItem } from "@/lib/media";
import { isImageMime, isPdfFile, isPdfMime, isVideoMime, isVisualMime, mediaUrl } from "@/lib/media-mime";
import { PdfPagePreview, PdfViewer } from "@/components/pdf-preview";

const fileAccept = ".pdf,.txt,.docx,.xlsx,.pptx,.zip";
const emojis = ["😀", "😂", "🥹", "😍", "😎", "🤔", "😭", "😤", "🥳", "🤩", "😅", "😊", "💚", "❤️", "🔥", "✨", "👍", "👏", "🙌", "🙏", "👀", "💀", "🎉", "🤝", "📚", "☕", "🌮", "🎓", "🐱", "🐶", "🌈", "⭐"];

function EmojiPicker({ onSelect }: { onSelect: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false); };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const closeOnScroll = () => setOpen(false);
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("scroll", closeOnScroll, true);
    return () => { document.removeEventListener("pointerdown", closeOnOutside); document.removeEventListener("keydown", closeOnEscape); window.removeEventListener("scroll", closeOnScroll, true); };
  }, [open]);
  return <div className="media-emoji-picker" ref={root}>
    <button type="button" className="media-picker-button" aria-label="Elegir emoji" aria-expanded={open} aria-haspopup="dialog" title="Emoji" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (!open && root.current) { const rect = root.current.getBoundingClientRect(); setPosition({ top: rect.top >= 172 ? rect.top - 164 : rect.bottom + 8, left: Math.max(8, Math.min(rect.left, window.innerWidth - 288)) }); } setOpen(value => !value); }}><Smile size={19} aria-hidden="true" /></button>
    {open && createPortal(<div className="media-emoji-grid" role="dialog" aria-label="Elegir emoji" ref={menu} style={position}>{emojis.map(emoji => <button key={emoji} type="button" aria-label={`Insertar ${emoji}`} onMouseDown={(event) => event.preventDefault()} onClick={() => { onSelect(emoji); setOpen(false); }}>{emoji}</button>)}</div>, document.body)}
  </div>;
}

const imagePasteTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export function filesFromClipboard(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const found: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file" || !imagePasteTypes.has(item.type)) continue;
    const file = item.getAsFile();
    if (!file) continue;
    const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
    found.push(file.name ? file : new File([file], `pegado-${Date.now()}.${extension}`, { type: file.type }));
  }
  if (found.length) return found;
  return Array.from(data.files ?? []).filter((file) => imagePasteTypes.has(file.type));
}

export function mergeAttachedFiles(current: File[], incoming: File[]): { files: File[]; error?: string } {
  if (!incoming.length) return { files: current };
  const next = [...current, ...incoming];
  if (next.length > 3) return { files: current, error: "Puedes adjuntar hasta tres archivos." };
  if (next.some((file) => file.size > (file.type.startsWith("image/") ? 5_000_000 : isVideoMime(file.type) ? 25_000_000 : 10_000_000))) {
    return { files: current, error: "Las fotos admiten hasta 5 MB, los videos hasta 25 MB y los archivos hasta 10 MB." };
  }
  if (next.reduce((sum, file) => sum + file.size, 0) > 30_000_000)
    return { files: current, error: "Los adjuntos juntos no pueden superar 30 MB." };
  return { files: next };
}

export function pasteAttachedImages(event: { clipboardData: DataTransfer | null; preventDefault(): void }, current: File[], onChange: (files: File[]) => void): string | null {
  const incoming = filesFromClipboard(event.clipboardData);
  if (!incoming.length) return null;
  event.preventDefault();
  const result = mergeAttachedFiles(current, incoming);
  if (result.error) return result.error;
  onChange(result.files);
  return null;
}

export function MediaFilesPreviews({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const [previews, setPreviews] = useState<string[]>([]);
  const [openPdf, setOpenPdf] = useState<File | null>(null);
  useEffect(() => {
    const urls = files.map(file => file.type.startsWith("image/") || isVideoMime(file.type) ? URL.createObjectURL(file) : "");
    setPreviews(urls);
    return () => urls.forEach(url => { if (url) URL.revokeObjectURL(url); });
  }, [files]);
  useEffect(() => {
    if (openPdf && !files.includes(openPdf)) setOpenPdf(null);
  }, [files, openPdf]);
  if (!files.length) return null;
  return <div className="media-picker-previews">{files.map((file, index) => {
    const pdf = isPdfFile(file);
    return <div className="media-picker-preview" data-image={Boolean(previews[index] || pdf)} data-pdf={pdf || undefined} key={`${file.name}-${index}`}>
      {pdf ? <button type="button" className="pdf-thumb-open" aria-label={`Ver ${file.name}`} onClick={() => setOpenPdf(file)}><PdfPagePreview source={file} filename={file.name} maxWidth={224} /></button>
        : previews[index] && isVideoMime(file.type) ? <video src={previews[index]} controls playsInline preload="metadata" aria-label={file.name} />
        : previews[index] ? <img src={previews[index]} alt={file.name} /> : <FileText size={20} aria-hidden="true" />}
      <span title={file.name}>{file.name}</span>
      <Button variant="ghost" size="sm" isIconOnly aria-label={`Quitar ${file.name}`} onPress={() => onChange(files.filter((_, fileIndex) => fileIndex !== index))}><X size={14} /></Button>
    </div>;
  })}{openPdf && <PdfViewer source={openPdf} filename={openPdf.name} onClose={() => setOpenPdf(null)} />}</div>;
}

export function MediaFilesPicker({ files, onChange, compact = false, inline = false, showPreviews = true, onEmojiSelect, children }: { files: File[]; onChange: (files: File[]) => void; compact?: boolean; inline?: boolean; showPreviews?: boolean; onEmojiSelect?: (emoji: string) => void; children?: ReactNode }) {
  const [error, setError] = useState("");
  const add = (selected: FileList | null) => {
    if (!selected) return;
    const result = mergeAttachedFiles(files, Array.from(selected));
    if (result.error) { setError(result.error); return; }
    setError("");
    onChange(result.files);
  };
  return <div className={`media-picker${compact ? " is-compact" : ""}${inline ? " is-inline" : ""}`}>
    <div className="media-picker-actions">
    <label className="media-picker-button" title="Adjuntar foto"><ImagePlus size={19} aria-hidden="true" /><input type="file" aria-label="Adjuntar foto" accept="image/jpeg,image/png,image/webp" multiple disabled={files.length >= 3} onChange={event => { add(event.target.files); event.target.value = ""; }} /></label>
      <label className="media-picker-button" title="Adjuntar video"><Video size={19} aria-hidden="true" /><input type="file" aria-label="Adjuntar video" accept="video/mp4,video/webm,video/quicktime,.mov" disabled={files.length >= 3} onChange={event => { add(event.target.files); event.target.value = ""; }} /></label>
      <label className="media-picker-button" title="Adjuntar archivo"><Paperclip size={19} aria-hidden="true" /><input type="file" aria-label="Adjuntar archivo" accept={fileAccept} multiple disabled={files.length >= 3} onChange={event => { add(event.target.files); event.target.value = ""; }} /></label>
      {onEmojiSelect && <EmojiPicker onSelect={onEmojiSelect} />}
      {children}
    </div>
    {showPreviews && <MediaFilesPreviews files={files} onChange={onChange} />}
    {error && <p className="media-picker-error" role="alert">{error}</p>}
  </div>;
}

export function ImageLightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [onClose]);
  return createPortal(<div className="media-lightbox" role="presentation" onClick={onClose}>
    <button type="button" className="media-lightbox-close" aria-label="Cerrar imagen" onClick={(event) => { event.stopPropagation(); onClose(); }}><X size={24} /></button>
    <div className="media-lightbox-stage" role="dialog" aria-modal="true" aria-label={alt}>
      <img src={src} alt={alt} onClick={(event) => event.stopPropagation()} />
    </div>
  </div>, document.body);
}

function MediaLightbox({ images, index, onClose, onIndex }: { images: MediaItem[]; index: number; onClose: () => void; onIndex: (index: number) => void }) {
  const current = images[index];
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      if (event.key === "ArrowRight" && index < images.length - 1) onIndex(index + 1);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [images.length, index, onClose, onIndex]);
  if (!current) return null;
  return createPortal(<div className="media-lightbox" role="presentation" onClick={onClose}>
    <button type="button" className="media-lightbox-close" aria-label="Cerrar imagen" onClick={(event) => { event.stopPropagation(); onClose(); }}><X size={24} /></button>
    {index > 0 && <button type="button" className="media-lightbox-nav is-prev" aria-label="Imagen anterior" onClick={(event) => { event.stopPropagation(); onIndex(index - 1); }}><ChevronLeft size={28} /></button>}
    {index < images.length - 1 && <button type="button" className="media-lightbox-nav is-next" aria-label="Imagen siguiente" onClick={(event) => { event.stopPropagation(); onIndex(index + 1); }}><ChevronRight size={28} /></button>}
    <div className="media-lightbox-stage" role="dialog" aria-modal="true" aria-label={current.filename}>
      <img src={`/api/media/${encodeURIComponent(current.id)}`} alt={current.filename} onClick={(event) => event.stopPropagation()} />
    </div>
    {images.length > 1 && <p className="media-lightbox-count" onClick={(event) => event.stopPropagation()}>{index + 1} / {images.length}</p>}
  </div>, document.body);
}

export function MediaGallery({ json, onImageOpen }: { json?: string | null; onImageOpen?: (index: number) => void }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [openPdf, setOpenPdf] = useState<MediaItem | null>(null);
  let items: MediaItem[] = [];
  try { items = JSON.parse(json || "[]") as MediaItem[]; } catch { return null; }
  if (!items.length) return null;
  const images = items.filter(item => isImageMime(item.mime));
  const visuals = items.filter(item => isVisualMime(item.mime));
  const documents = items.filter(item => !isVisualMime(item.mime));
  return <div className="media-gallery">
    {visuals.length > 0 && <div className="media-gallery-images" data-count={visuals.length} data-video={visuals.some(item => isVideoMime(item.mime)) || undefined}>{visuals.map((item) => {
      if (isVideoMime(item.mime)) return <video className="media-gallery-video" key={item.id} src={mediaUrl(item.id)} controls playsInline preload="metadata" aria-label={item.filename} />;
      if (isPdfMime(item.mime)) {
        return <button type="button" onClick={() => setOpenPdf(item)} key={item.id} aria-label={`Ver ${item.filename}`}>
          <PdfPagePreview source={mediaUrl(item.id)} filename={item.filename} />
        </button>;
      }
      const index = images.findIndex(image => image.id === item.id);
      return <button type="button" onClick={() => onImageOpen ? onImageOpen(index) : setSelectedIndex(index)} key={item.id} aria-label={`Ver ${item.filename}`}>
        <img src={mediaUrl(item.id)} alt={item.filename} loading="lazy" />
      </button>;
    })}</div>}
    {documents.length > 0 && <div className="media-gallery-files">{documents.map(item => <a href={mediaUrl(item.id)} key={item.id} download={item.filename}><FileText size={17} /><span>{item.filename}</span><small>{(item.size / 1024).toFixed(0)} KB</small></a>)}</div>}
    {selectedIndex !== null && <MediaLightbox images={images} index={selectedIndex} onClose={() => setSelectedIndex(null)} onIndex={setSelectedIndex} />}
    {openPdf && <PdfViewer source={mediaUrl(openPdf.id)} filename={openPdf.filename} downloadHref={mediaUrl(openPdf.id)} onClose={() => setOpenPdf(null)} />}
  </div>;
}
