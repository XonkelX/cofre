import { describe, expect, it } from "vitest";
import { isExcludedHostname, normalizeExcludedDomains } from "./settings";

describe("Cofre capture settings", () => {
  it("normalizes pasted domains and removes duplicates", () => {
    expect(normalizeExcludedDomains("https://www.YouTube.com/watch, example.com\nYOUTUBE.com")).toEqual([
      "youtube.com",
      "example.com",
    ]);
  });

  it("excludes a domain and all of its subdomains", () => {
    expect(isExcludedHostname("news.example.com", ["example.com"])).toBe(true);
    expect(isExcludedHostname("notexample.com", ["example.com"])).toBe(false);
  });
});
