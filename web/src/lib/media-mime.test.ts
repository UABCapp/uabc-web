import { describe, expect, it } from "vitest";
import { isPdfFile, isPdfMime, isVideoMime, isVisualMime, mediaByteRange, mediaContentDisposition } from "./media-mime";

describe("media mime helpers", () => {
  it("treats pdfs as visual attachments served inline", () => {
    expect(isPdfMime("application/pdf")).toBe(true);
    expect(isVisualMime("application/pdf")).toBe(true);
    expect(isVisualMime("image/jpeg")).toBe(true);
    expect(isVisualMime("text/plain")).toBe(false);
    expect(mediaContentDisposition("application/pdf", "Horario 2027-1.pdf")).toBe(
      "inline; filename*=UTF-8''Horario%202027-1.pdf",
    );
    expect(mediaContentDisposition("text/plain", "notas.txt")).toMatch(/^attachment;/);
  });

  it("detects pdf files from type or extension", () => {
    expect(isPdfFile({ type: "application/pdf", name: "a.bin" })).toBe(true);
    expect(isPdfFile({ type: "", name: "guia.pdf" })).toBe(true);
    expect(isPdfFile({ type: "text/plain", name: "guia.txt" })).toBe(false);
  });

  it("serves playable videos inline and parses seeking ranges", () => {
    expect(isVideoMime("video/mp4")).toBe(true);
    expect(isVisualMime("video/webm")).toBe(true);
    expect(mediaContentDisposition("video/mp4", "clip.mp4")).toMatch(/^inline;/);
    expect(mediaByteRange("bytes=5-9", 100)).toEqual({ start: 5, end: 9 });
    expect(mediaByteRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(mediaByteRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(mediaByteRange("bytes=90-999", 100)).toEqual({ start: 90, end: 99 });
    expect(() => mediaByteRange("bytes=100-", 100)).toThrow(RangeError);
  });
});
