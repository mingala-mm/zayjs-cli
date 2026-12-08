# ZayJS CLI Reference

Official GitHub-installable command-line interface for the **ZayJS** modular headless commerce framework (`Mingala-IT/zayjs`).

Zero npm publishing required — run directly from GitHub with `npx` or install globally with `npm`.

---

## System Architecture

```mermaid
flowchart LR
  dev["Developer Terminal"]:::entry --> cli["zayjs-cli (GitHub)"]:::ioc
  cli -->|"Pinned Release Tag"| gh["Mingala-IT/zayjs Archive"]:::app
  gh --> proj["Standalone Store Workspace"]:::data
  proj --> mods["Custom Business Modules"]:::async
  proj --> db["PostgreSQL + Drizzle"]:::db

  classDef entry fill:#e0f2fe,stroke:#0284c7,stroke-width:1.5px,color:#0369a1,rx:6px,ry:6px;
  classDef ioc fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#92400e,rx:6px,ry:6px;
  classDef app fill:#ede9fe,stroke:#7c3aed,stroke-width:1.5px,color:#5b21b6,rx:6px,ry:6px;
  classDef data fill:#f1f5f9,stroke:#475569,stroke-width:1.5px,color:#1e293b,rx:6px,ry:6px;
  classDef db fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#9f1239,rx:6px,ry:6px;
  classDef async fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#065f46,rx:6px,ry:6px;
```

---

## Getting Started

### Prerequisites

- **Node.js `>=22.0.0`** (enforced on CLI startup)
- **PostgreSQL `>=15`** (for `zay db migrate`, `zay db seed`, and `zay dev`)
- **`pnpm` `>=8`** (default) or **`npm` `>=9`**

### Installation

Run directly from GitHub without installing permanently (`npx` executes the CLI temporarily):

```bash
npx github:Mingala-IT/zayjs-cli --help
npx github:Mingala-IT/zayjs-cli new my-store
```

Or install persistently on your `PATH` so `zay` is available everywhere:

```bash
npm install -g https://github.com/Mingala-IT/zayjs-cli/archive/refs/heads/main.tar.gz
zay --version
```

### Quickstart Workflow

```bash
# 1. Scaffold a new standalone ZayJS store (pinned to release tag v0.1.0-beta.1)
zay new my-store
cd my-store

# 2. Configure DATABASE_URL in .env, then run core PostgreSQL migrations
zay db status
zay db migrate

# 3. Scaffold, auto-register, and validate a custom business module
zay module create loyalty --private
zay module validate

# 4. Verify environment and start the development server
zay doctor
zay dev
```

---

## Command Reference

### Project Commands

| Command | Description |
|---|---|
| `zay new <name>` | Create a new ZayJS store from a pinned `Mingala-IT/zayjs` release tag or commit SHA |
| `zay dev` | Start the ZayJS development server (`@zay/server`) |
| `zay build` | Build all workspace packages and applications in dependency order |
| `zay start` | Start the compiled production server (`@zay/server`) |
| `zay doctor` | Check Node.js version, package manager, lockfile hygiene, `zay.config.ts`, and `DATABASE_URL` |
| `zay info` | Print CLI version, runtime versions, package manager, and registered modules |

Options for `zay new <name>`:

| Flag | Default | Description |
|---|---|---|
| `--package-manager`, `--pm` | `pnpm` | Target package manager (`pnpm` or `npm`) |
| `--ref`, `--version` | `v0.1.0-beta.1` | Pinned GitHub release tag or commit SHA (never unpinned `main` by default) |
| `--repo` | `Mingala-IT/zayjs` | Override source GitHub repository |
| `--from-local <path>` | — | Copy framework starter from a local directory (for offline or CI testing) |
| `--skip-install` | `false` | Scaffold files without running dependency installation |

### Module Commands

| Command | Description |
|---|---|
| `zay module create <name> --private` | Scaffold a private module in `src/modules/<slug>` and register it in `zay.config.ts` |
| `zay module create <name> --public` | Scaffold a publishable module package in `modules/<slug>` with `package.json`, `tsconfig.json`, and `tsup.config.ts` |
| `zay module list` | List modules registered in `zay.config.ts` and discovered locally |
| `zay module inspect <name>` | Display a module's manifest, distribution type, table prefix, and validation status |
| `zay module validate [name]` | Validate `defineModule()`, `tablePrefix`, forbidden internal imports, `respond.*` usage, and public exports |

Both private and public modules follow the identical `@zay/module-sdk` contract (`defineModule`, `respond`, `requireModulePermission`, `ModuleDatabaseAccess`, auditable SQL migrations, and `@zay/admin-sdk` extensions). Custom project features are never added by editing core framework files.

### Database Commands

| Command | Description |
|---|---|
| `zay db migrate` | Execute pending PostgreSQL Drizzle migrations via `@zay/db` |
| `zay db status` | Check `DATABASE_URL` and list core SQL migration files in `packages/db/drizzle` |
| `zay db seed` | Run the ZayJS database seed script via `@zay/db` |

Migrations are always invoked explicitly through `zay db migrate` and are never run automatically during server startup.

### Code Generators

| Command | Generated Output |
|---|---|
| `zay generate service <name> [--module <slug>]` | `ModuleDatabaseAccess`-backed service class |
| `zay generate workflow <name> [--module <slug>]` | Durable Saga workflow definition (`createStep` / `createWorkflow`) |
| `zay generate subscriber <name> [--module <slug>]` | Typed `EventBusLike` event subscriber |
| `zay generate api <name> [--module <slug>]` | Hono router using `respond.*` and `requireModulePermission` |
| `zay generate admin-page <name> [--module <slug>]` | `@zay/admin-sdk` admin route extension (`defineModuleAdminExtension`) |

Pass `--module <slug>` to place generated files inside `src/modules/<slug>/src/`; omit it to place files in `src/generated/`.

---

## Dependency Strategy

Because `@zay/core`, `@zay/db`, `@zay/module-sdk`, `@zay/types`, `@zay/admin-sdk`, `@zay/js-sdk`, `@zay/config`, `@zay/utils`, and `@zay/ui` are distributed via GitHub rather than npm:

1. **Zero-dependency CLI**: `zayjs-cli` uses only Node.js `>=22` built-in APIs and ships `dist/cli.js` + `templates/` directly from GitHub (`~15 kB` packed), avoiding npm publishing or runtime install overhead.
2. **Versioned Starter Archives**: `zay new` downloads a pinned archive from `https://codeload.github.com/Mingala-IT/zayjs/tar.gz/<ref>`, strips monorepo-only directories (`apps/docs`, `.github`, `packages/create-*`), and generates a standalone merchant workspace independent of any local framework clone.
3. **Package Manager Parity**:
   - **`pnpm` (default)**: Retains `pnpm-workspace.yaml` and `workspace:*` protocol.
   - **`npm` (`--package-manager npm`)**: Rewrites `workspace:*` to exact workspace versions (`0.1.0`), configures `"workspaces"` in root `package.json`, adapts root scripts to `npm -w`, and removes `pnpm-lock.yaml` / `pnpm-workspace.yaml` so only one lockfile exists.

---

## Local Development

```bash
pnpm install
pnpm build       # Compiles src/cli.ts -> dist/cli.js (ESM with node shebang)
pnpm typecheck   # Strict TypeScript check
pnpm test        # Runs Vitest unit tests
```
