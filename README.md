# Desmos+

A Tampermonkey userscript that adds state management and persistent settings to the [Desmos Scientific Calculator](https://www.desmos.com/scientific).

## Features

### State Management
- **Save** named calculator states with an inline name input
- **Load** any saved state with one click
- **Reload** the active state to discard unsaved changes
- **Update** (overwrite) a saved state with the current calculator state
- **Rename** states inline with Enter to confirm, Escape to cancel
- **Delete** states
- **Drag-to-reorder** saved states in any order you want
- **Modified indicator** — orange dot shows when the active state has unsaved changes
- Reload and Update buttons are dimmed when there are no changes to save/discard

### Persistent Settings
Settings that Desmos doesn't persist across page reloads:
- **Reverse Contrast** (dark mode)
- **Display Size** (Default / Large)
- **Angle Mode** (Degree / Radian)
- **Confirm Actions** — toggle to skip confirmation dialogs on load/reload/update/delete

### Export / Import
- **Export All** — download all saved states and settings as a single JSON file
- **Import** — restore from a backup file, merging states by ID

### UI
- Side panel on the right edge of the page, pushing the calculator left
- Collapsible via a "D+" tab — panel state (open/closed) persists across reloads
- Dark/light theme that adapts to Desmos' reverse contrast mode
- Zero injection into Desmos' own toolbar — no risk of breaking the calculator layout

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) for your browser
2. Open Tampermonkey dashboard -> Create a new script
3. Replace the template with the contents of [`desmos-plus.user.js`](desmos-plus.user.js)
4. Save (Ctrl+S)
5. Visit [desmos.com/scientific](https://www.desmos.com/scientific)

## How It Works

The script waits for Desmos' `window.Calc` API to become available, then:

1. Applies persisted settings via `Calc.updateSettings()`
2. Restores the last active state via `Calc.setState()`
3. Injects the side panel (fully outside Desmos' DOM)
4. Starts change detection via `Calc.observeEvent('change')`

All data is stored in `localStorage` under `desmos-plus-*` keys.

## Storage Keys

| Key | Description |
|-----|-------------|
| `desmos-plus-states` | JSON array of saved states |
| `desmos-plus-settings` | Persisted settings object |
| `desmos-plus-active` | ID of the currently loaded state |
| `desmos-plus-panel-open` | Panel open/closed state |
| `desmos-plus-confirm-load` | Whether confirm dialogs are enabled |

## Important Note

This userscript depends on Desmos' undocumented `window.Calc` API (`getState`, `setState`, `updateSettings`, `observeEvent`). If Desmos introduces breaking changes to how calculator state is structured, previously saved states may become incompatible and fail to load correctly. There is no migration path — if the state format changes, you may need to delete affected saved states and re-create them. Exporting backups regularly is recommended.

## License

MIT
