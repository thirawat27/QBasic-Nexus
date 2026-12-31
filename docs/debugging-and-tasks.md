# Debugging and build tasks

## Debug a program

You need QB64-PE, or QB64 2.0 or newer. The debugger does not work in the Retro CRT.

1. Open the `.bas` file.
2. Click left of a line number to set a breakpoint. A red dot appears.
3. Press `Ctrl+Shift+D`, click **Run and Debug** and choose **QB64-PE** if VS Code asks.
4. If the program has no `$DEBUG` line, click **Add $DEBUG and Debug**.

**You should see:** the program starts and stops at the red dot. The line is highlighted.

| Key | Action |
| --- | --- |
| `F5` | Continue |
| `F10` | Step over |
| `F11` | Step into |
| `Shift+F11` | Step out |
| `F6` | Pause |
| `Shift+F5` | Stop, which also ends the program |

`F5` starts **Compile & Run** when no program is being debugged, so start the debugger from the Run and Debug view.

### Limits

- Values of variables cannot be shown or changed. QB64-PE does not send them to other programs.
- Breakpoints work in the main `.bas` file only, not in `$INCLUDE` files or after `$CHECKING:OFF`.

### Save the configuration

Only needed to always debug the same file, or to stop on the first line. Create `.vscode/launch.json`:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "qb64",
      "request": "launch",
      "name": "Debug QB64-PE program",
      "program": "${workspaceFolder}/src/game.bas",
      "stopOnEntry": true
    }
  ]
}
```

Use `"${file}"` as `program` to debug the file that is open.

## Build with a task

1. Open the `.bas` file.
2. Choose **Terminal > Run Task...**, then **qb64**, then **qb64: Build current file**.

**You should see:** the compiler output in the terminal. Errors also go to the Problems panel.

### Always build the same file

Create `.vscode/tasks.json`:

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "type": "qb64",
      "file": "src/game.bas",
      "args": ["-w"],
      "group": { "kind": "build", "isDefault": true },
      "label": "Build game"
    }
  ]
}
```

**Terminal > Run Build Task...** now builds `src/game.bas`, whichever file is open. In a QBasic file, `Ctrl+Shift+B` stays with **QBasic Compile 🔨**, which builds the open file.

### Your own shell commands

Add `"problemMatcher": "$qb64"` to a shell task. Output lines such as `game.bas:12: warning: ...` then appear in the Problems panel.
