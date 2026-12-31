# Commands and shortcuts

Press `Ctrl+Shift+P` (macOS: `Cmd+Shift+P`) and type `QBasic` to see every command. The shortcuts work while a QBasic file is open.

## Run

| Command | Shortcut | What it does |
| --- | --- | --- |
| **QBasic Compile & Run 🌀** | `F5` | Builds with QB64 and starts the program. While you debug, `F5` continues the program instead |
| **QBasic Compile 🔨** | `Ctrl+Shift+B` | Builds with QB64 without starting the program |
| **QBasic Run in Retro CRT 📺** | - | Runs the program inside VS Code, without QB64 |
| **QBasic Start Interactive Tutorial 🎮** | - | Opens the list of [lessons](tutorial.md) |

## Tools

| Command | Shortcut | What it does |
| --- | --- | --- |
| **QBasic Open Help for Keyword 📖** | `F1` | Opens the QB64 help page of the word at the cursor |
| **QBasic Show Code Statistics 📊** | `Ctrl+Shift+I` | Counts lines, procedures, loops and more |
| **QBasic Remove Line Numbers 🔢** | `Ctrl+Alt+R` | Removes line numbers, except those that code jumps to |
| **QBasic Renumber Lines 🔄** | `Ctrl+Alt+N` | Numbers the lines and updates every `GOTO`, `GOSUB`, `THEN` and so on |
| **QBasic Show ASCII Chart 📋** | `Ctrl+Alt+A` | Shows all 256 characters |
| **QBasic Insert CHR$() at Cursor ✍️** | - | Inserts a character as `CHR$()` |
| **Refresh TODOs 🔄** | - | Searches the workspace for `TODO` notes again |

Remove and renumber work on the selected lines, or on the whole file without a selection.

## Settings

| Command | What it changes |
| --- | --- |
| **QBasic Configure System ⚙️** | All of the settings below in one list |
| **QBasic Configure QB64 Path 🛤️** | Where QB64 is |
| **QBasic Configure QB64 Args 🧪** | Extra compiler arguments |
| **QBasic Configure Linting 🩺** | Checking on or off |
| **QBasic Set Lint Delay ⏱️** | Wait before a check |
| **QBasic Configure Auto Format 💾** | Formatting on save |
| **QBasic Set Line Number Defaults 🔢** | Start and step for renumbering |
| **QBasic Tune Compile Worker Resilience 🛡️** | Limits of Retro CRT builds |
| **QBasic Tune Lint Worker Resilience 🛡️** | Limits of checks |

What each value means is in [Configuration](configuration.md).

## Change a shortcut

1. Press `Ctrl+K`, then `Ctrl+S`.
2. Type `QBasic` in the search box.
3. Double-click a command, press the new keys and then `Enter`.
