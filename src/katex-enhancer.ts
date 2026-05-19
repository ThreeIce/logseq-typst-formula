import { renderTypstFormulaToSvg } from "./typst-renderer";
import { formatRenderError } from "./typst-block";

type RenderEngine = "typst" | "katex";

export interface KatexEnhancerOptions {
  getDefaultEngine: () => RenderEngine;
  getDisplaySizePt: () => number;
  getInlineSizePt: () => number;
}

/**
 * Register a KaTeX enhancer that monkey-patches `katex.render` to support
 * Typst rendering with fallback.
 *
 * Strategy:
 * - Default engine renders first.
 * - If it fails, fallback to the other engine.
 * - If both fail, show the default engine's error.
 */
export function registerKatexEnhancer(options: KatexEnhancerOptions): void {
  const experiments = (logseq as unknown as {
    Experiments?: {
      registerExtensionsEnhancer?: (
        type: "katex" | "codemirror",
        enhancer: (v: unknown) => Promise<unknown>,
      ) => unknown;
    };
  }).Experiments;

  if (!experiments?.registerExtensionsEnhancer) {
    console.warn(
      "[logseq-typst-formula] Experiments.registerExtensionsEnhancer not available, KaTeX hijack disabled.",
    );
    return;
  }

  experiments.registerExtensionsEnhancer("katex", async (katex: unknown) => {
    const katexObj = katex as {
      render: (
        expression: string,
        element: HTMLElement,
        options?: Record<string, unknown>,
      ) => void;
    };

    const originalRender = katexObj.render.bind(katexObj);

    katexObj.render = function patchedRender(
      expression: string,
      element: HTMLElement,
      renderOptions?: Record<string, unknown>,
    ): void {
      const defaultEngine = options.getDefaultEngine();

      if (defaultEngine === "typst") {
        renderWithTypstFirst(expression, element, renderOptions, originalRender, options);
      } else {
        renderWithKatexFirst(expression, element, renderOptions, originalRender, options);
      }
    };
  });
}

function getEffectiveSize(
  options: KatexEnhancerOptions,
  displayMode: boolean | undefined,
): number {
  return displayMode ? options.getDisplaySizePt() : options.getInlineSizePt();
}

/**
 * Inject inline style on the SVG element to set explicit px dimensions
 * and correct vertical alignment.
 *
 * Typst inline math uses a fixed SVG height equal to the line height, with the
 * text baseline positioned at approximately 99.3% from the top (descent ≈ 0.7%
 * of height). Complex formulas (fractions, etc.) extend above/below via
 * overflow:visible but the baseline position remains constant.
 */
export function patchSvgDimensions(svg: string): string {
  const widthMatch = svg.match(/ width="([\d.]+)"/);
  const heightMatch = svg.match(/ height="([\d.]+)"/);

  if (widthMatch && heightMatch) {
    const w = widthMatch[1];
    const h = parseFloat(heightMatch[1]);

    // Baseline is at ~99.3% of SVG height (descent ≈ 0.7% of height).
    // This ratio is consistent across all inline math formulas in Typst.
    const descent = h * 0.007;
    const valign = -descent;

    return svg.replace(
      /(<svg\b)/,
      `$1 style="width:${w}px;height:${h}px;overflow:visible;vertical-align:${valign.toFixed(2)}px;"`,
    );
  }
  return svg;
}

function wrapSvg(svg: string, displayMode: boolean | undefined): string {
  const patchedSvg = patchSvgDimensions(svg);

  if (displayMode) {
    return `<span class="typst-hijack-display">${patchedSvg}</span>`;
  }
  return patchedSvg;
}

/**
 * Typst as primary engine, KaTeX as fallback.
 */
function renderWithTypstFirst(
  expression: string,
  element: HTMLElement,
  renderOptions: Record<string, unknown> | undefined,
  originalRender: (
    expression: string,
    element: HTMLElement,
    options?: Record<string, unknown>,
  ) => void,
  options: KatexEnhancerOptions,
): void {
  element.classList.add("typst-hijack-loading");
  element.textContent = "";

  const displayMode = renderOptions?.displayMode as boolean | undefined;
  const effectiveSize = getEffectiveSize(options, displayMode);

  renderTypstFormulaToSvg(expression, { textSizePt: effectiveSize, displayMode: !!displayMode })
    .then((svg) => {
      if (!element.isConnected) return;
      element.classList.remove("typst-hijack-loading");
      element.classList.add("typst-hijack-success");
      element.innerHTML = wrapSvg(svg, displayMode);
    })
    .catch((typstError) => {
      if (!element.isConnected) return;
      element.classList.remove("typst-hijack-loading");

      try {
        originalRender(expression, element, renderOptions);
      } catch (_katexError) {
        element.classList.add("typst-hijack-error");
        element.innerHTML = `<span class="typst-hijack-error-msg" title="${escapeAttr(formatRenderError(typstError))}">${escapeHtml(expression)}</span>`;
      }
    });
}

/**
 * KaTeX as primary engine, Typst as fallback.
 */
function renderWithKatexFirst(
  expression: string,
  element: HTMLElement,
  renderOptions: Record<string, unknown> | undefined,
  originalRender: (
    expression: string,
    element: HTMLElement,
    options?: Record<string, unknown>,
  ) => void,
  options: KatexEnhancerOptions,
): void {
  try {
    originalRender(expression, element, renderOptions);
  } catch (katexError) {
    element.classList.add("typst-hijack-loading");
    element.textContent = "";

    const displayMode = renderOptions?.displayMode as boolean | undefined;
    const effectiveSize = getEffectiveSize(options, displayMode);

    renderTypstFormulaToSvg(expression, { textSizePt: effectiveSize, displayMode: !!displayMode })
      .then((svg) => {
        if (!element.isConnected) return;
        element.classList.remove("typst-hijack-loading");
        element.classList.add("typst-hijack-success");
        element.innerHTML = wrapSvg(svg, displayMode);
      })
      .catch((_typstError) => {
        if (!element.isConnected) return;
        element.classList.remove("typst-hijack-loading");
        element.classList.add("typst-hijack-error");
        element.innerHTML = `<span class="typst-hijack-error-msg" title="${escapeAttr(formatRenderError(katexError))}">${escapeHtml(expression)}</span>`;
      });
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;");
}
