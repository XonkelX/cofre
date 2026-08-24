import { describe, expect, it } from "vitest";
import { extractClipboardUrl, normalizeAndClassifyUrl } from "./links";

describe("normalizeAndClassifyUrl", () => {
  it("normalizes YouTube share URLs and strips tracking", () => {
    const result = normalizeAndClassifyUrl("https://youtu.be/abc123?si=tracking&utm_source=test");
    expect(result.canonicalUrl).toBe("https://youtube.com/watch?v=abc123");
    expect(result.source).toBe("YouTube");
    expect(result.contentType).toBe("Video");
  });

  it("classifies GitHub repositories", () => {
    const result = normalizeAndClassifyUrl("http://www.github.com/microsoft/terminal/#readme");
    expect(result.canonicalUrl).toBe("https://github.com/microsoft/terminal");
    expect(result.source).toBe("GitHub");
    expect(result.contentType).toBe("Repository");
  });

  it("creates a website category for every other hostname", () => {
    expect(normalizeAndClassifyUrl("https://en.wikipedia.org/wiki/URL").source).toBe("en.wikipedia.org");
    expect(normalizeAndClassifyUrl("https://stackoverflow.com/questions/1").source).toBe("stackoverflow.com");
  });

  it("rejects non-web clipboard values", () => {
    expect(() => normalizeAndClassifyUrl("not a url")).toThrow("valid URL");
    expect(() => normalizeAndClassifyUrl("file:///C:/notes.txt")).toThrow("Only web links");
  });

  it("extracts one URL from copied prose and trims sentence punctuation", () => {
    expect(extractClipboardUrl("Read this: https://example.com/article?q=one)."))
      .toBe("https://example.com/article?q=one");
    expect(extractClipboardUrl("Visit www.example.com/docs for details."))
      .toBe("https://www.example.com/docs");
  });

  it("does not guess when copied text contains different URLs", () => {
    expect(extractClipboardUrl("https://one.example and https://two.example")).toBeNull();
  });

  it("treats repeated equivalent URLs as one clipboard candidate", () => {
    expect(extractClipboardUrl("https://example.com/?utm_source=a https://example.com/"))
      .toBe("https://example.com/");
  });

  it("deduplicates common YouTube URL forms", () => {
    const expected = "https://youtube.com/watch?v=abc123";
    expect(normalizeAndClassifyUrl("https://m.youtube.com/shorts/abc123?feature=share").canonicalUrl).toBe(expected);
    expect(normalizeAndClassifyUrl("https://youtube.com/watch?v=abc123&t=30").canonicalUrl).toBe(expected);
  });

  it("strips tracking parameters case-insensitively and rejects credentials", () => {
    expect(normalizeAndClassifyUrl("https://example.com/?UTM_Source=test&id=4").canonicalUrl)
      .toBe("https://example.com/?id=4");
    expect(() => normalizeAndClassifyUrl("https://user:secret@example.com"))
      .toThrow("credentials");
  });
});
