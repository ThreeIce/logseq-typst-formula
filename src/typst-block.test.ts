import { describe, expect, it } from "vitest";
import {
  buildTypstMathDocument,
  escapeHtml,
  extractTypstFormula,
  formatRenderError,
} from "./typst-block";

describe("extractTypstFormula", () => {
  it("extracts the formula and strips a plain #Typst tag", () => {
    expect(extractTypstFormula("x^2 + y^2 = z^2 #Typst")).toEqual({
      formula: "x^2 + y^2 = z^2",
      original: "x^2 + y^2 = z^2 #Typst",
    });
  });

  it("extracts the formula and strips a Logseq page-ref tag", () => {
    expect(extractTypstFormula("sum_(i=1)^n i #[[Typst]]")?.formula).toBe(
      "sum_(i=1)^n i",
    );
  });

  it("ignores blocks without the tag", () => {
    expect(extractTypstFormula("x^2 + y^2 = z^2")).toBeNull();
  });
});

describe("buildTypstMathDocument", () => {
  it("wraps content in a Typst math context", () => {
    expect(buildTypstMathDocument("x^2 + y^2 = z^2")).toContain(
      "$ x^2 + y^2 = z^2 $",
    );
  });

  it("uses a point font size", () => {
    expect(buildTypstMathDocument("x", { textSizePt: 24 })).toContain(
      "#set text(size: 24.0pt)",
    );
  });
});

describe("html and error formatting", () => {
  it("escapes html for injected templates", () => {
    expect(escapeHtml("<script>alert('x')</script>")).toBe(
      "&lt;script&gt;alert(&#039;x&#039;)&lt;/script&gt;",
    );
  });

  it("formats unknown errors readably", () => {
    expect(formatRenderError(undefined)).toContain("Typst render failed");
  });
});
