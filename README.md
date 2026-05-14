# Logseq Typst Formula

Render Logseq blocks tagged with `#Typst` as centered Typst math formulas.

> DB graphs only (`supportsDBOnly: true`).

![Typst Formula preview](docs/screenshots/preview.svg)

## Usage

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

## Settings

| Setting                | Default | Description                        |
| ---------------------- | ------- | ---------------------------------- |
| Formula Font Size (pt) | 20      | Typst formula font size in points. |

## Error Handling

Typst syntax or compilation errors are displayed in the block instead of crashing the plugin.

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
- `x^2 + y^2 = z^2` remains a normal block.
- Invalid Typst math displays a readable error message.
- Editing a tagged block through Logseq's plugin renderer toggle shows the original block content.

## Notes

This plugin renders a whole tagged block as one Typst math formula. It does not implement mixed prose with multiple formulas, automatic formula detection for untagged blocks, full Typst document layout, external file imports, package downloads, or mobile-specific behavior.
