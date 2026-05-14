import "@logseq/libs";
import type {
  BlockEntity,
  PageEntity,
  SettingSchemaDesc,
} from "@logseq/libs/dist/LSPlugin";
import styles from "./style.css?inline";
import {
  escapeHtml,
  extractTypstFormula,
  formatRenderError,
} from "./typst-block";
import { renderTypstFormulaToSvg } from "./typst-renderer";

type CandidateBlock = {
  uuid: string;
  content: string;
};

type BlockTreeNode = {
  uuid: string;
  children?: unknown[];
  title?: string;
  content?: string;
};

type BlockTagLike = {
  id?: number;
  name?: string;
  originalName?: string;
  title?: string;
};

type UnknownRecord = Record<string, unknown>;

type PluginSettings = {
  formulaScale?: number;
};

const DEFAULT_FORMULA_SCALE = 120;
const SETTINGS_SCHEMA: SettingSchemaDesc[] = [
  {
    key: "formulaScale",
    type: "number",
    default: DEFAULT_FORMULA_SCALE,
    title: "Formula Size",
    description: "Typst formula size as a percentage. Recommended range: 80-200.",
    inputAs: "range",
  },
];

const renderTokenByBlockUuid = new Map<string, number>();
const renderedBlockUuids = new Set<string>();
const renderedBlockCss = new Map<string, string>();
const renderedBlockTemplates = new Map<string, string>();
const injectTimers = new Map<string, number>();
const tagIdCache = new Map<number, boolean>();
let scanTimer: number | undefined;
let blockRendererRegistered = false;

function pathKey(blockUuid: string): string {
  return `typst-formula-${blockUuid}`;
}

function cssAttrEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }

  return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function blockSelector(blockUuid: string): string {
  return `.ls-block[blockid="${cssAttrEscape(blockUuid)}"]`;
}

function blockContentPath(blockUuid: string): string {
  return `#block-content-${cssEscape(blockUuid)}`;
}

function blockContentId(blockUuid: string): string {
  return `block-content-${blockUuid}`;
}

function rawBlockContent(block: Partial<BlockEntity> & { title?: string }): string {
  return block.title ?? block.content ?? "";
}

function blockUuidFromRecord(record: UnknownRecord): string | null {
  const uuid =
    record.uuid ??
    record["block/uuid"] ??
    record[":block/uuid"];

  return typeof uuid === "string" ? uuid : null;
}

function blockContentFromRecord(record: UnknownRecord): string {
  const content =
    record.title ??
    record.content ??
    record["block/title"] ??
    record[":block/title"] ??
    record["block/content"] ??
    record[":block/content"];

  return typeof content === "string" ? content : "";
}

function isTypstTagName(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }

  return value.trim().replace(/^#/, "").toLowerCase() === "typst";
}

async function resolveTagId(id: number): Promise<boolean> {
  const cached = tagIdCache.get(id);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const tag = await logseq.Editor.getTag(id);
    const matched = isTypstTagName(tag?.originalName) || isTypstTagName(tag?.name);
    tagIdCache.set(id, matched);
    return matched;
  } catch {
    tagIdCache.set(id, false);
    return false;
  }
}

async function listHasTypstTag(list: unknown): Promise<boolean> {
  if (!Array.isArray(list)) {
    return false;
  }

  for (const item of list) {
    if (!item || typeof item !== "object") {
      continue;
    }

    const tag = item as BlockTagLike;
    if (
      isTypstTagName(tag.originalName) ||
      isTypstTagName(tag.name) ||
      isTypstTagName(tag.title)
    ) {
      return true;
    }

    if (typeof tag.id === "number" && (await resolveTagId(tag.id))) {
      return true;
    }
  }

  return false;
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

function candidateListsFromBlock(block: BlockEntity): unknown[] {
  const record = block as BlockEntity & UnknownRecord;

  return [
    record.tags,
    record.refs,
    record["block/tags"],
    record[":block/tags"],
    record["block/refs"],
    record[":block/refs"],
    record["block/path-refs"],
    record[":block/path-refs"],
  ];
}

async function getTypstCandidateBlock(
  uuid: string,
  fallbackContent = "",
): Promise<CandidateBlock | null> {
  try {
    const block = await logseq.Editor.getBlock(uuid);
    if (!block) {
      return null;
    }

    const content = rawBlockContent(block);
    for (const list of candidateListsFromBlock(block)) {
      if (await listHasTypstTag(list)) {
        return { uuid, content };
      }
    }

    if (extractTypstFormula(content)) {
      return { uuid, content };
    }
  } catch (error) {
    console.debug("[logseq-typst-formula] getBlock skipped", uuid, error);
  }

  if (extractTypstFormula(fallbackContent)) {
    return { uuid, content: fallbackContent };
  }

  return null;
}

function collectTreeNodes(value: unknown, output: BlockTreeNode[] = []): BlockTreeNode[] {
  if (!value || typeof value !== "object") {
    return output;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => collectTreeNodes(item, output));
    return output;
  }

  const record = value as UnknownRecord;
  const uuid = blockUuidFromRecord(record);
  if (uuid) {
    output.push({
      uuid,
      title: blockContentFromRecord(record),
      content: blockContentFromRecord(record),
      children: Array.isArray(record.children) ? record.children : undefined,
    });
  }

  for (const key of [
    "children",
    "block/children",
    ":block/children",
    "block/_parent",
    ":block/_parent",
  ]) {
    const children = record[key];
    if (Array.isArray(children)) {
      children.forEach((child) => collectTreeNodes(child, output));
    }
  }

  return output;
}

function collectCandidateBlocks(value: unknown, output: CandidateBlock[] = []): CandidateBlock[] {
  if (!value || typeof value !== "object") {
    return output;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => collectCandidateBlocks(item, output));
    return output;
  }

  const record = value as UnknownRecord;
  const uuid = blockUuidFromRecord(record);
  if (uuid) {
    output.push({
      uuid,
      content: blockContentFromRecord(record),
    });
  }

  for (const key of ["children", "block/children", ":block/children"]) {
    const children = record[key];
    if (Array.isArray(children)) {
      children.forEach((child) => collectCandidateBlocks(child, output));
    }
  }

  return output;
}

function renderShell(className: string, body: string, blockUuid: string): string {
  return `
    <div class="typst-formula-root ${className}" data-block-uuid="${escapeHtml(blockUuid)}">
      ${body}
    </div>
  `;
}

function renderLoading(blockUuid: string): string {
  return renderShell(
    "typst-formula-loading",
    '<span class="typst-formula-loading-label">Rendering Typst...</span>',
    blockUuid,
  );
}

function renderError(blockUuid: string, error: unknown): string {
  return renderShell(
    "typst-formula-error",
    `<div class="typst-formula-error-title">Typst render error</div><pre>${escapeHtml(formatRenderError(error))}</pre>`,
    blockUuid,
  );
}

function renderSvg(blockUuid: string, svg: string): string {
  return renderShell("typst-formula-success", svg, blockUuid);
}

function renderBlockCss(blockUuid: string): string {
  const sel = blockSelector(blockUuid);

  return `
${sel}:not(:focus-within) .block-content-inner,
${sel}:not(:focus-within) .block-body {
  display: none !important;
}

${sel}:not(:focus-within) .block-content {
  width: 100%;
}
`;
}

function updateDynamicStyle(): void {
  logseq.provideStyle({
    key: "typst-formula-dynamic",
    style: Array.from(renderedBlockCss.values()).join("\n"),
  });
}

function setRenderedBlockCss(blockUuid: string, css: string): void {
  renderedBlockCss.set(blockUuid, css);
  updateDynamicStyle();
}

function provideBlockUi(blockUuid: string, template: string | null): void {
  if (template === null) {
    renderedBlockTemplates.delete(blockUuid);
  } else {
    renderedBlockTemplates.set(blockUuid, template);
  }

  logseq.provideUI({
    key: pathKey(blockUuid),
    path: blockContentPath(blockUuid),
    reset: true,
    template,
  });
}

async function hasMountedBlockContent(blockUuid: string): Promise<boolean> {
  try {
    const queryElementById = (logseq.UI as unknown as {
      queryElementById?: (id: string) => Promise<unknown>;
    }).queryElementById;

    if (typeof queryElementById !== "function") {
      return true;
    }

    return Boolean(await queryElementById(blockContentId(blockUuid)));
  } catch (error) {
    console.debug("[logseq-typst-formula] target probe skipped", blockUuid, error);
    return true;
  }
}

function clearRenderedBlock(blockUuid: string): void {
  const timer = injectTimers.get(blockUuid);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    injectTimers.delete(blockUuid);
  }

  provideBlockUi(blockUuid, null);
  renderedBlockCss.delete(blockUuid);
  renderedBlockTemplates.delete(blockUuid);
  renderedBlockUuids.delete(blockUuid);
  renderTokenByBlockUuid.delete(blockUuid);
  updateDynamicStyle();
}

function getFormulaContent(content: string): string {
  return extractTypstFormula(content)?.formula ?? content.trim();
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getFormulaScale(): number {
  const raw = (logseq.settings as PluginSettings | undefined)?.formulaScale;
  const numeric = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_FORMULA_SCALE;
  }

  return clampNumber(numeric, 80, 200);
}

function getFormulaTextSizeEm(): number {
  return getFormulaScale() / 100;
}

async function renderBlock(blockUuid: string, content: string): Promise<void> {
  const formula = getFormulaContent(content);

  if (!(await hasMountedBlockContent(blockUuid))) {
    console.info("[logseq-typst-formula] skip unmounted block target", {
      blockUuid,
      target: blockContentPath(blockUuid),
      contentPreview: content.slice(0, 80),
    });
    return;
  }

  renderedBlockUuids.add(blockUuid);
  const renderToken = (renderTokenByBlockUuid.get(blockUuid) ?? 0) + 1;
  renderTokenByBlockUuid.set(blockUuid, renderToken);

  setRenderedBlockCss(blockUuid, renderBlockCss(blockUuid));
  provideBlockUi(blockUuid, renderLoading(blockUuid));

  if (formula.length === 0) {
    provideBlockUi(
      blockUuid,
      renderError(
        blockUuid,
        "The #Typst tag was found, but the formula content is empty.",
      ),
    );
    return;
  }

  try {
    const svg = await renderTypstFormulaToSvg(formula, {
      textSizeEm: getFormulaTextSizeEm(),
    });
    if (renderTokenByBlockUuid.get(blockUuid) !== renderToken) {
      return;
    }
    provideBlockUi(blockUuid, renderSvg(blockUuid, svg));
  } catch (error) {
    if (renderTokenByBlockUuid.get(blockUuid) !== renderToken) {
      return;
    }
    provideBlockUi(blockUuid, renderError(blockUuid, error));
  }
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
    console.info("[logseq-typst-formula] block renderer API unavailable");
    return false;
  }

  const ReactApi = React;

  function TypstRenderer(props: { blockId: string; formula: string }): unknown {
    type RenderState =
      | { status: "loading" }
      | { status: "success"; svg: string }
      | { status: "error"; message: string };

    const [state, setState] = ReactApi.useState<RenderState>({ status: "loading" });
    const [textSizeEm, setTextSizeEm] = ReactApi.useState(getFormulaTextSizeEm());

    ReactApi.useEffect(() => {
      let cancelled = false;
      setState({ status: "loading" });

      void renderTypstFormulaToSvg(props.formula, { textSizeEm })
        .then((svg) => {
          if (!cancelled) {
            setState({ status: "success", svg });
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
    }, [props.formula, textSizeEm]);

    ReactApi.useEffect(() => {
      const off = logseq.onSettingsChanged(() => {
        setTextSizeEm(getFormulaTextSizeEm());
      });

      return () => {
        off?.();
      };
    }, []);

    if (state.status === "loading") {
      return ReactApi.createElement(
        "div",
        {
          className: "typst-formula-root typst-formula-loading",
          "data-block-uuid": props.blockId,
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
  console.info("[logseq-typst-formula] block renderer registered");
  return true;
}

async function getTypstTagObjectCandidates(): Promise<CandidateBlock[]> {
  const candidates: CandidateBlock[] = [];
  const seen = new Set<string>();

  for (const tagName of ["Typst", "typst"]) {
    try {
      const blocks = await logseq.Editor.getTagObjects(tagName);
      for (const block of blocks ?? []) {
        if (!block?.uuid || seen.has(block.uuid)) {
          continue;
        }

        seen.add(block.uuid);
        candidates.push({
          uuid: block.uuid,
          content: rawBlockContent(block),
        });
      }
    } catch (error) {
      console.debug("[logseq-typst-formula] getTagObjects skipped", tagName, error);
    }
  }

  return candidates;
}

async function getTypstDatascriptCandidates(): Promise<CandidateBlock[]> {
  const queries = [
    `[:find (pull ?b [*])
      :where
      [?tag :block/name "typst"]
      [?b :block/refs ?tag]]`,
    `[:find (pull ?b [*])
      :where
      [?tag :block/name "typst"]
      [?b :block/tags ?tag]]`,
    `[:find (pull ?b [*])
      :where
      [?tag :block/title "Typst"]
      [?b :block/refs ?tag]]`,
    `[:find (pull ?b [*])
      :where
      [?tag :block/title "Typst"]
      [?b :block/tags ?tag]]`,
    `[:find (pull ?b [*])
      :where
      [?tag :block/title "typst"]
      [?b :block/refs ?tag]]`,
    `[:find (pull ?b [*])
      :where
      [?tag :block/title "typst"]
      [?b :block/tags ?tag]]`,
  ];

  const candidates = new Map<string, CandidateBlock>();

  for (const query of queries) {
    try {
      for (const candidate of collectCandidateBlocks(
        await logseq.DB.datascriptQuery(query),
      )) {
        if (!candidates.has(candidate.uuid)) {
          const block = await logseq.Editor.getBlock(candidate.uuid);
          candidates.set(candidate.uuid, {
            uuid: candidate.uuid,
            content: block ? rawBlockContent(block) : candidate.content,
          });
        }
      }
    } catch (error) {
      console.debug("[logseq-typst-formula] datascript query skipped", error);
    }
  }

  return Array.from(candidates.values());
}

async function getTypstDslCandidates(): Promise<CandidateBlock[]> {
  const candidates = new Map<string, CandidateBlock>();

  for (const query of ["[[Typst]]", "#Typst", "Typst", "typst"]) {
    try {
      for (const candidate of collectCandidateBlocks(await logseq.DB.q(query))) {
        if (!candidates.has(candidate.uuid)) {
          const block = await logseq.Editor.getBlock(candidate.uuid);
          candidates.set(candidate.uuid, {
            uuid: candidate.uuid,
            content: block ? rawBlockContent(block) : candidate.content,
          });
        }
      }
    } catch (error) {
      console.debug("[logseq-typst-formula] DSL query skipped", query, error);
    }
  }

  return Array.from(candidates.values());
}

async function getCurrentPageIdentity(): Promise<string | null> {
  const page = ((await logseq.Editor.getCurrentPage()) ??
    (await logseq.Editor.getTodayPage())) as PageEntity | BlockEntity | null;

  if (!page) {
    return null;
  }

  return (
    ("name" in page && typeof page.name === "string" && page.name) ||
    ("uuid" in page && typeof page.uuid === "string" && page.uuid) ||
    null
  );
}

async function scanCurrentPage(): Promise<void> {
  const seen = new Set<string>();
  const candidates = new Map<string, CandidateBlock>();
  let tagObjectCount = 0;
  let datascriptCount = 0;
  let dslCount = 0;

  try {
    const page = await getCurrentPageIdentity();
    const trees: unknown[] = [];

    try {
      trees.push(await logseq.Editor.getCurrentPageBlocksTree());
    } catch (error) {
      console.debug("[logseq-typst-formula] current page tree skipped", error);
    }

    if (page) {
      try {
        trees.push(await logseq.Editor.getPageBlocksTree(page));
      } catch (error) {
        console.debug("[logseq-typst-formula] page tree skipped", error);
      }
    }

    const currentNodes = collectTreeNodes(trees);
    for (const node of currentNodes) {
      const content = node.title ?? node.content ?? "";
      const candidate = await getTypstCandidateBlock(node.uuid, content);
      seen.add(node.uuid);

      if (candidate) {
        candidates.set(candidate.uuid, candidate);
      }
    }

    const tagObjectCandidates = await getTypstTagObjectCandidates();
    tagObjectCount = tagObjectCandidates.length;
    for (const candidate of tagObjectCandidates) {
      candidates.set(candidate.uuid, candidate);
    }

    const datascriptCandidates = await getTypstDatascriptCandidates();
    datascriptCount = datascriptCandidates.length;
    for (const candidate of datascriptCandidates) {
      candidates.set(candidate.uuid, candidate);
    }

    const dslCandidates = await getTypstDslCandidates();
    dslCount = dslCandidates.length;
    for (const candidate of dslCandidates) {
      candidates.set(candidate.uuid, candidate);
    }

    console.info(
      "[logseq-typst-formula] scan",
      {
        visibleBlocks: seen.size,
        tagObjectBlocks: tagObjectCount,
        datascriptBlocks: datascriptCount,
        dslBlocks: dslCount,
        typstBlocks: candidates.size,
      },
    );
  } catch (error) {
    console.warn("[logseq-typst-formula] scan error", error);
  }

  for (const candidate of candidates.values()) {
    await renderBlock(candidate.uuid, candidate.content);
  }
}

function scheduleScan(delay = 300): void {
  if (scanTimer !== undefined) {
    window.clearTimeout(scanTimer);
  }

  scanTimer = window.setTimeout(() => {
    scanTimer = undefined;
    void scanCurrentPage();
  }, delay);
}

async function main(): Promise<void> {
  console.info("[logseq-typst-formula] Plugin loaded");

  logseq.useSettingsSchema(SETTINGS_SCHEMA);
  logseq.provideStyle(styles);
  registerTypstBlockRenderer();

  window.setTimeout(() => {
    void scanCurrentPage();
  }, 800);

  logseq.App.onRouteChanged(() => scheduleScan(500));
  logseq.DB.onChanged(({ blocks }: { blocks: BlockEntity[] }) => {
    if (blocks.length > 0) {
      scheduleScan(300);
    }
  });
  logseq.onSettingsChanged(() => scheduleScan(100));

  logseq.beforeunload(async () => {
    if (scanTimer !== undefined) {
      window.clearTimeout(scanTimer);
    }
    renderedBlockUuids.clear();
    renderedBlockCss.clear();
    renderedBlockTemplates.clear();
    for (const timer of injectTimers.values()) {
      window.clearTimeout(timer);
    }
    injectTimers.clear();
    renderTokenByBlockUuid.clear();
  });
}

logseq.ready(main).catch((error) => {
  console.error("[logseq-typst-formula] Failed to initialize", error);
});
