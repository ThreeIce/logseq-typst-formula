# Logseq Typst Formula

Render Logseq math formulas using the Typst typesetting engine.

> DB graphs only (`supportsDBOnly: true`).

![Typst Formula preview](docs/screenshots/preview.svg)

## Features

- **Block renderer**: Tag a block with `#Typst` to render it as a centered Typst formula. Click the rendered formula to edit.
- **KaTeX hijack**: Intercepts all default inline (`$...$`) and display (`$$...$$`) formula rendering, replacing KaTeX with Typst. Falls back to the other engine on error.
- **Configurable default engine**: Choose between Typst and KaTeX as the primary renderer. If the primary fails, the other is used as fallback.

## Usage

### Block renderer (tagged blocks)

Add the `#Typst` tag to a normal Logseq block:

```text
x^2 + y^2 = z^2 #Typst
```

The plugin removes only the `#Typst` tag from the rendered formula input, wraps the remaining block text in a Typst math context, renders it to SVG, and centers the result at the block.

The Logseq page-reference tag form is also accepted:

```text
sum_(i=1)^n i #[[Typst]]
```

The tag can also be placed on its own line:

```text
#Typst
integral_0^1 x dif x
```

Blocks without `#Typst` are ignored.

### KaTeX hijack (inline and display formulas)

When the default engine is set to "typst", all standard Logseq formulas are rendered with Typst:

- Inline: `$x^2$` renders inline with surrounding text
- Display: `$$x^2 + y^2 = z^2$$` renders centered on its own line

Typst inline math mode automatically handles compact layout for fractions and other complex expressions.

## Settings

| Setting                       | Default | Description                                                                 |
| ----------------------------- | ------- | --------------------------------------------------------------------------- |
| Default Render Engine         | typst   | Primary engine for formula rendering. Falls back to the other on failure.   |
| Display Formula Font Size (pt)| 20      | Font size for block/display formulas (`$$...$$` and `#Typst` blocks).       |
| Inline Formula Font Size (pt) | 16      | Font size for inline formulas (`$...$`).                                    |

## Error Handling

- If the default engine fails, the other engine is tried as fallback.
- If both engines fail, the default engine's error is displayed.
- For block renderer mode, Typst syntax or compilation errors are displayed in the block.

## Local Plugin Loading

Requirements:

- Node.js 20 or newer
- pnpm
- Logseq desktop with developer mode enabled

1. Run `pnpm build`.
2. Open Logseq.
3. Enable developer mode in Logseq settings.
4. Open the plugins page.
5. Choose "Load unpacked plugin".
6. Select this project directory.

The plugin manifest lives in `package.json`; `main` points to `dist/index.html`.

After rebuilding, disable and re-enable the local plugin or remove and load it again.

## Validation

Automated checks:

```powershell
pnpm test
pnpm validate:typst
pnpm build
```

Manual checks in Logseq:

- `x^2 + y^2 = z^2 #Typst` renders as a centered formula.
- `$x^2$` renders inline with Typst when default engine is "typst".
- `$$x^2 + y^2 = z^2$$` renders centered with Typst.
- Invalid Typst math falls back to KaTeX or displays a readable error.
- Clicking a rendered block formula enters edit mode directly.

## Notes

This plugin renders Typst math formulas in two modes: block renderer (tagged blocks) and KaTeX hijack (inline/display). It does not implement mixed prose with multiple formulas in a single block, full Typst document layout, external file imports, package downloads, or mobile-specific behavior.
