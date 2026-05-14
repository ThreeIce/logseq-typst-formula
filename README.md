# Logseq Typst Formula

Render Logseq blocks tagged with `#Typst` as centered Typst math formulas.

> DB graphs only (`supportsDBOnly: true`).

## Requirements

- Node.js 20 or newer
- pnpm
- Logseq desktop with developer mode enabled

## Install and Build

```powershell
pnpm install
pnpm build
```

The build output is written to `dist/`. Load this project folder as an unpacked local plugin in Logseq.

## Use in Logseq

Write a normal block and add the `#Typst` tag:

```text
x^2 + y^2 = z^2 #Typst
```

The plugin removes only the `#Typst` tag from the rendered formula input, wraps the remaining block text in a Typst math context, renders it to SVG, and centers the result at the block.

The Logseq page-reference tag form is also accepted:

```text
sum_(i=1)^n i #[[Typst]]
```

Blocks without `#Typst` are ignored.

## Local Plugin Loading

1. Run `pnpm build`.
2. Open Logseq.
3. Enable developer mode in Logseq settings.
4. Open the plugins page.
5. Choose "Load unpacked plugin".
6. Select this project directory.

The plugin manifest lives in `package.json`; `main` points to `dist/index.html`.

After rebuilding, disable and re-enable the local plugin or remove and load it again.

## Settings

| Setting                | Default | Description                          |
| ---------------------- | ------- | ------------------------------------ |
| Formula Font Size (pt) | 20      | Typst formula font size in points.   |

## Error Handling

Typst syntax or compilation errors are displayed in the block instead of crashing the plugin. For example, an incomplete expression such as:

```text
x^ #Typst
```

should show a readable Typst render error.

## Validation

Automated checks:

```powershell
pnpm test
pnpm validate:typst
pnpm build
```

Manual checks in Logseq:

- `x^2 + y^2 = z^2 #Typst` renders as a centered formula.
- `x^2 + y^2 = z^2` remains a normal block.
- Invalid Typst math displays a readable error message.
- Editing a tagged block through Logseq's plugin renderer toggle shows the original block content.

## Notes

This plugin renders a whole tagged block as one Typst math formula. It does not implement mixed prose with multiple formulas, automatic formula detection for untagged blocks, full Typst document layout, external file imports, package downloads, or mobile-specific behavior.
