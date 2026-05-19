import "@logseq/libs";
import type { SettingSchemaDesc } from "@logseq/libs/dist/LSPlugin";
import styles from "./style.css?inline";
import {
  extractTypstFormula,
  formatRenderError,
} from "./typst-block";
import { renderTypstFormulaToSvg } from "./typst-renderer";
import { registerKatexEnhancer, patchSvgDimensions } from "./katex-enhancer";

type UnknownRecord = Record<string, unknown>;

type RenderEngine = "typst" | "katex";

type PluginSettings = {
  formulaFontSizePt?: number;
  inlineFontSizePt?: number;
  defaultEngine?: RenderEngine;
};

const DEFAULT_FORMULA_FONT_SIZE_PT = 20;
const DEFAULT_INLINE_FONT_SIZE_PT = 16;
const SETTINGS_SCHEMA: SettingSchemaDesc[] = [
  {
    key: "defaultEngine",
    type: "enum",
    default: "typst",
    title: "Default Render Engine",
    description:
      "The primary engine for formula rendering. If it fails, the other engine is used as fallback.",
    enumChoices: ["typst", "katex"],
    enumPicker: "radio",
  },
  {
    key: "formulaFontSizePt",
    type: "number",
    default: DEFAULT_FORMULA_FONT_SIZE_PT,
    title: "Display Formula Font Size (pt)",
    description: "Font size for block/display formulas ($$...$$). Try 20, 24, or 28.",
  },
  {
    key: "inlineFontSizePt",
    type: "number",
    default: DEFAULT_INLINE_FONT_SIZE_PT,
    title: "Inline Formula Font Size (pt)",
    description: "Font size for inline formulas ($...$). Try 12, 14, or 16.",
  },
];

let blockRendererRegistered = false;

function isTypstTagName(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }

  return value.trim().replace(/^#/, "").toLowerCase() === "typst";
}

function valueHasTypstTag(value: unknown, depth = 0): boolean {
  if (depth > 4 || value === null || value === undefined) {
    return false;
  }

  if (typeof value === "string") {
    return isTypstTagName(value) || /(^|\s)#(?:Typst|\[\[Typst\]\])(?=$|\s)/i.test(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return false;
  }

  if (Array.isArray(value)) {
    return value.some((item) => valueHasTypstTag(item, depth + 1));
  }

  if (typeof value === "object") {
    const record = value as UnknownRecord;
    for (const key of [
      "originalName",
      "name",
      "title",
      "tag",
      "tags",
      "refs",
      "block/tags",
      ":block/tags",
      "block/refs",
      ":block/refs",
      "block/path-refs",
      ":block/path-refs",
    ]) {
      if (valueHasTypstTag(record[key], depth + 1)) {
        return true;
      }
    }
  }

  return false;
}

function getFormulaContent(content: string): string {
  return extractTypstFormula(content)?.formula ?? content.trim();
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getFormulaFontSizePt(): number {
  const raw = (logseq.settings as PluginSettings | undefined)?.formulaFontSizePt;
  const numeric = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_FORMULA_FONT_SIZE_PT;
  }

  return clampNumber(numeric, 8, 96);
}

function getInlineFontSizePt(): number {
  const raw = (logseq.settings as PluginSettings | undefined)?.inlineFontSizePt;
  const numeric = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_INLINE_FONT_SIZE_PT;
  }

  return clampNumber(numeric, 6, 72);
}

type BlockRendererProps = {
  blockId?: string;
  uuid?: string;
  content?: string;
  title?: string;
  properties?: Record<string, unknown>;
  children?: unknown[];
  [key: string]: unknown;
};

function rendererContent(props: BlockRendererProps): string {
  return props.content ?? props.title ?? "";
}

function rendererHasTypstTag(props: BlockRendererProps): boolean {
  const content = rendererContent(props);
  if (extractTypstFormula(content)) {
    return true;
  }

  return valueHasTypstTag(props.properties) ||
    valueHasTypstTag(props.tags) ||
    valueHasTypstTag(props.refs) ||
    valueHasTypstTag(props["block/tags"]) ||
    valueHasTypstTag(props[":block/tags"]) ||
    valueHasTypstTag(props["block/refs"]) ||
    valueHasTypstTag(props[":block/refs"]);
}

function registerTypstBlockRenderer(): boolean {
  if (blockRendererRegistered) {
    return true;
  }

  const experiments = (logseq as unknown as {
    Experiments?: {
      React?: {
        createElement: (...args: unknown[]) => unknown;
        useEffect: (effect: () => void | (() => void), deps?: unknown[]) => void;
        useState: <T>(initial: T) => [T, (value: T) => void];
      };
      registerBlockRenderer?: (
        key: string,
        opts: {
          when?: (props: BlockRendererProps) => boolean;
          includeChildren?: boolean;
          priority?: number;
          render: (props: BlockRendererProps) => unknown;
        },
      ) => unknown;
    };
  }).Experiments;

  const React = experiments?.React;
  if (!experiments?.registerBlockRenderer || !React) {
    return false;
  }

  const ReactApi = React;

  function TypstRenderer(props: { blockId: string; formula: string }): unknown {
    type RenderState =
      | { status: "loading" }
      | { status: "success"; svg: string }
      | { status: "error"; message: string };

    const [state, setState] = ReactApi.useState<RenderState>({ status: "loading" });
    const [textSizePt, setTextSizePt] = ReactApi.useState(getFormulaFontSizePt());

    ReactApi.useEffect(() => {
      let cancelled = false;
      setState({ status: "loading" });

      void renderTypstFormulaToSvg(props.formula, { textSizePt })
        .then((svg) => {
          if (!cancelled) {
            setState({ status: "success", svg: patchSvgDimensions(svg) });
          }
        })
        .catch((error) => {
          if (!cancelled) {
            setState({ status: "error", message: formatRenderError(error) });
          }
        });

      return () => {
        cancelled = true;
      };
    }, [props.formula, textSizePt]);

    ReactApi.useEffect(() => {
      const off = logseq.onSettingsChanged(() => {
        setTextSizePt(getFormulaFontSizePt());
      });

      return () => {
        off?.();
      };
    }, []);

    const handleClick = () => {
      if (props.blockId) {
        logseq.Editor.editBlock(props.blockId);
      }
    };

    if (state.status === "loading") {
      return ReactApi.createElement(
        "div",
        {
          className: "typst-formula-root typst-formula-loading",
          "data-block-uuid": props.blockId,
          onClick: handleClick,
        },
        "Rendering Typst...",
      );
    }

    if (state.status === "error") {
      return ReactApi.createElement(
        "div",
        {
          className: "typst-formula-root typst-formula-error",
          "data-block-uuid": props.blockId,
          onClick: handleClick,
        },
        [
          ReactApi.createElement(
            "div",
            { key: "title", className: "typst-formula-error-title" },
            "Typst render error",
          ),
          ReactApi.createElement("pre", { key: "message" }, state.message),
        ],
      );
    }

    return ReactApi.createElement("div", {
      className: "typst-formula-root typst-formula-success",
      "data-block-uuid": props.blockId,
      onClick: handleClick,
      dangerouslySetInnerHTML: { __html: state.svg },
    });
  }

  experiments.registerBlockRenderer("typst-formula", {
    when: (props) => rendererHasTypstTag(props),
    includeChildren: false,
    priority: 80,
    render: (props) => {
      const blockId = props.blockId ?? props.uuid ?? "";
      const formula = getFormulaContent(rendererContent(props));
      return ReactApi.createElement(TypstRenderer, { blockId, formula });
    },
  });

  blockRendererRegistered = true;
  return true;
}

async function main(): Promise<void> {
  logseq.useSettingsSchema(SETTINGS_SCHEMA);
  logseq.provideStyle(styles);
  registerTypstBlockRenderer();
  registerKatexEnhancer({
    getDefaultEngine: () =>
      ((logseq.settings as PluginSettings | undefined)?.defaultEngine as RenderEngine) ?? "typst",
    getDisplaySizePt: getFormulaFontSizePt,
    getInlineSizePt: getInlineFontSizePt,
  });
}

logseq.ready(main).catch((error) => {
  console.error("[logseq-typst-formula] Failed to initialize", error);
});
