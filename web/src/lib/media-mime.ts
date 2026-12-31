export function isImageMime(mime: string) {
  return mime.startsWith("image/");
}

export function isPdfMime(mime: string) {
  return mime === "application/pdf";
}

export function isVideoMime(mime: string) {
  return mime === "video/mp4" || mime === "video/webm" || mime === "video/quicktime";
}

export function isVisualMime(mime: string) {
  return isImageMime(mime) || isPdfMime(mime) || isVideoMime(mime);
}

export function mediaByteRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2]) || size < 1) throw new RangeError("Invalid media range");
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end || (!match[1] && Number(match[2]) === 0))
    throw new RangeError("Invalid media range");
  return { start, end };
}

export function isPdfFile(file: Pick<File, "type" | "name">) {
  return isPdfMime(file.type) || /\.pdf$/i.test(file.name);
}

export function mediaUrl(id: string) {
  return `/api/media/${encodeURIComponent(id)}`;
}

export function mediaContentDisposition(mime: string, filename: string) {
  const mode = isVisualMime(mime) ? "inline" : "attachment";
  return `${mode}; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
