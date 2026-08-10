# qcode

qcode is a macOS Electron desktop client for the Codex app-server. It provides project and task navigation, model-provider settings, Skills and MCP management, artifact previews, and a native macOS application bundle.

## Development

Requirements: Node.js 22+, pnpm 10+, and a local Codex CLI installation.

```bash
pnpm install
pnpm dev
```

## Validation

```bash
pnpm typecheck
pnpm test
pnpm test:e2e
```

## Build the macOS app

```bash
pnpm dist:mac
open release/mac-arm64/qcode.app
```

The macOS build stages the locally installed Codex executable inside the application bundle so qcode can start the app-server when launched from Finder. API credentials are configured inside qcode and stored through Electron's system-backed safe storage; do not add credentials or `.env` files to the repository.
