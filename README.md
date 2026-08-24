# Cofre

**Save a link once. Find it when it matters.**

Cofre is a small, keyboard-first Windows app for people who want to save web links without interrupting what they are doing. Copy a URL with `Ctrl+C` and Cofre stores it locally, identifies its website, and organizes it automatically.

![Cofre library](docs/screenshots/cofre-library.png)

## Why Cofre

Bookmarks often require choosing a folder before the link can be saved. Unstructured notes make links difficult to find later. Cofre removes that decision from the capture step:

1. Highlight or copy a web link.
2. Press `Ctrl+C`.
3. Cofre saves it and groups it by website.
4. Search by title, URL, website, content type, or your own note.

Everything stays on the device. Cofre has no account, cloud service, or analytics.

## Features

- Automatic URL capture from the Windows clipboard
- Website categories created from saved domains
- Real website favicons and fetched page metadata
- Fast full-library search and website filtering
- Expandable notes for reminders and context
- Favorites and compact sorting controls
- Duplicate-link handling
- Local SQLite storage
- JSON backup import and export
- Delete, clear, and undo flows
- System tray operation and optional Windows autostart
- Five distinct interface themes with reduced-motion support

## Link Notes

The note bubble stays compact until it is needed. Open it to add context such as why a link matters, what to review, or what to do next. Notes are stored locally, included in backups, and searchable with the rest of the link metadata.

![Cofre note editor](docs/screenshots/cofre-notes.png)

## Settings

Capture behavior, notifications, excluded websites, autostart, animation intensity, and library backups are managed inside Cofre.

![Cofre settings](docs/screenshots/cofre-settings.png)

## Keyboard Controls

| Key | Action |
| --- | --- |
| `Ctrl+C` | Save a copied URL while Cofre is running |
| `Ctrl+K` or `/` | Focus search |
| `Up` / `Down` | Navigate links |
| `Enter` | Open selected link |
| `C` | Copy selected link |
| `F` | Favorite selected link |
| `Delete` | Delete selected link |
| `Ctrl+Enter` | Save an open note |
| `Esc` | Close the current surface or hide Cofre |

## Installation

Cofre currently supports Windows 10 and Windows 11.

1. Download `Cofre_*_x64-setup.exe` from [GitHub Releases](../../releases/latest).
2. Run the installer.
3. Open Cofre and copy a web URL to begin.

The current installer is not code-signed. Windows SmartScreen may show an unknown-publisher warning until signed releases are available.

## Development

Prerequisites:

- Node.js and pnpm
- Rust stable toolchain
- Microsoft C++ Build Tools
- Microsoft Edge WebView2 Runtime

```powershell
pnpm install
pnpm tauri dev
```

Validation commands:

```powershell
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
```

Build the Windows installer:

```powershell
pnpm tauri build --bundles nsis
```

## Architecture

- React and TypeScript provide the compact interface and library workflows.
- Tauri and Rust provide the Windows window, tray, clipboard, notifications, and installer integration.
- SQLite stores links, metadata, notes, and favorites locally.
- Vite builds the frontend, while Vitest covers URL, backup, settings, and library behavior.

## Privacy

Cofre stores the library under the current Windows user profile. Metadata requests are made only for URLs the user saves. No library data is uploaded to a Cofre service because no Cofre service exists.

## Status

Cofre is an early Windows release. Reboot-level autostart verification and broader multi-monitor/high-DPI testing are still part of the release checklist.

## License

Released under the [MIT License](LICENSE).
