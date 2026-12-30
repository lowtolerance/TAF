# TAF widget kit

Use in an existing ESM project with TAF installed. These are TAF terminal controls, with no React dependency. The widgets use the MIT license in this kit.

## Desktop

Copy **one** file from `desktop/` into your project's src/widgets folder. Use the automatic JSX runtime with `jsxImportSource` set to `@lowtolerance/taf`. Each file exports a named component and a default demo that accepts a TAF view host.

For example, put `desktop/progress-card.jsx` under `src/widgets/`. In a TAF JSX starter the import names the emitted .js file.

```jsx
import { ProgressCard } from './widgets/progress-card.js';

/** @param {{sent: number, total: number}} props */
export function UploadStatus({ sent, total }) {
  return <ProgressCard label="Uploads" done={sent} total={total} />;
}
```

For precompiled components, copy the matching file from `widgets/` instead. Each top-level JSX example imports its component from that folder. The JS modules import only the TAF JSX runtime. Each module includes a matching type declaration. They have no gallery dependency. To use the kit as a local package, install this directory with `npm install --install-links ./path/to/kit` next to an existing TAF dependency and import a named component from `taf-widget-kit/progress-card`.

## Portable

Each file in `portable/` is a self-contained panel. Copy a panel into `examples/portable/` in an [E17-compatible TAF checkout](https://github.com/lowtolerance/TAF/tree/experimental/jsx-widgets), then run `npm run build:portable` there. This generates a desktop module and updates the native launcher header. Use a clean working copy. The portable compiler needs a single default function, so adapt the state declarations and layer together when combining examples. Give each button a unique ID and avoid overlapping cell positions.

[Widget index and keyboard examples](https://github.com/lowtolerance/TAF/tree/experimental/jsx-widgets/examples/widgets)
