import { readFileSync } from "node:fs";
import { $typst } from "@myriaddreamin/typst.ts";

const compilerWasm = new Uint8Array(
  readFileSync(
    "node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm",
  ),
);
const rendererWasm = new Uint8Array(
  readFileSync(
    "node_modules/@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm",
  ),
);

$typst.setCompilerInitOptions({
  getModule: () => compilerWasm,
});
$typst.setRendererInitOptions({
  getModule: () => rendererWasm,
});

function buildMathDocument(formula) {
  return [
    "#set page(width: auto, height: auto, margin: 0pt)",
    "#set text(size: 1.08em)",
    "#align(center)[",
    `$ ${formula} $`,
    "]",
    "",
  ].join("\n");
}

const svg = await $typst.svg({
  mainContent: buildMathDocument("x^2 + y^2 = z^2"),
});

if (!svg.includes("<svg")) {
  throw new Error("Expected Typst to render an SVG document.");
}

let errorWasReported = false;
try {
  await $typst.svg({
    mainContent: buildMathDocument("x^"),
  });
} catch (error) {
  errorWasReported =
    error instanceof Error
      ? error.message.trim().length > 0
      : String(error).trim().length > 0;
}

if (!errorWasReported) {
  throw new Error("Expected invalid Typst math to throw a readable error.");
}

console.log("Typst render validation passed.");
