const TYPST_TAG = /(^|\s)#(?:Typst|\[\[Typst\]\])(?=$|\s)/gi;

export interface TypstBlockFormula {
  formula: string;
  original: string;
}

export function extractTypstFormula(content: string): TypstBlockFormula | null {
  if (!TYPST_TAG.test(content)) {
    TYPST_TAG.lastIndex = 0;
    return null;
  }

  TYPST_TAG.lastIndex = 0;
  const formula = content
    .replace(TYPST_TAG, "$1")
    .replace(/[ \t]+$/gm, "")
    .trim();

  TYPST_TAG.lastIndex = 0;
  return {
    formula,
    original: content,
  };
}

export interface TypstMathDocumentOptions {
  textSizeEm?: number;
}

export function buildTypstMathDocument(
  formula: string,
  options: TypstMathDocumentOptions = {},
): string {
  const textSizeEm = options.textSizeEm ?? 1.2;

  return [
    "#set page(width: auto, height: auto, margin: 0pt)",
    `#set text(size: ${textSizeEm.toFixed(2)}em)`,
    "#align(center)[",
    `$ ${formula} $`,
    "]",
    "",
  ].join("\n");
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function formatRenderError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return error.trim();
  }

  return "Typst render failed with an unknown error.";
}
