import { $typst } from "@myriaddreamin/typst.ts";
import compilerWasmUrl from "@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url";
import rendererWasmUrl from "@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url";
import { buildTypstMathDocument } from "./typst-block";

$typst.setCompilerInitOptions({
  getModule: () => compilerWasmUrl,
});
$typst.setRendererInitOptions({
  getModule: () => rendererWasmUrl,
});

export async function renderTypstFormulaToSvg(formula: string): Promise<string> {
  const mainContent = buildTypstMathDocument(formula);

  return $typst.svg({
    mainContent,
  });
}
