# Configuration

Every setting has a default that works. Change one only when you need to.

## Change a setting

**The quick way**

1. Open a `.bas` file.
2. Click **Config** in the status bar, or run **QBasic Configure System ⚙️** from the Command Palette (`Ctrl+Shift+P`).
3. Pick the setting, then the new value.

**In the Settings page**

1. Press `Ctrl+,` (macOS: `Cmd+,`).
2. Type `QBasic Nexus` in the search box.

**In `settings.json`**

1. Press `Ctrl+Shift+P` and choose **Preferences: Open User Settings (JSON)**.
2. Add the lines you need between the outer `{ }`:

   ```json
   {
     "qbasic-nexus.compilerPath": "C:\\QB64\\qb64.exe",
     "qbasic-nexus.lintDelay": 500,
     "qbasic-nexus.lineNumberStart": 10,
     "qbasic-nexus.lineNumberStep": 10
   }
   ```

   Write `\\` for every `\` in a Windows path.

New values work at once. There is no need to reload VS Code.

## Compiler

| Setting | Default | What it does |
| --- | --- | --- |
| `qbasic-nexus.compilerPath` | not set | Full path of the QB64 executable, with the file name. Kept per computer, so a workspace cannot change it |
| `qbasic-nexus.compilerArgs` | `""` | Extra arguments for QB64 |
| `qbasic-nexus.externalBuildTimeoutMs` | `300000` | Stops a build that takes longer (5 minutes). `0` turns the limit off |
| `qbasic-nexus.warnQB64PEOnly` | `true` | Warns about keywords that only QB64-PE has when you use the original QB64 |

### How QB64 is found

Without `compilerPath`, the extension takes the first compiler it finds in this order:

1. The environment variables `QB64_COMPILER`, `QB64_PATH`, `QB64_HOME`, `QB64PE_PATH` and `QB64PE_HOME`.
2. The usual folders, such as `C:\QB64`, `C:\QB64pe`, `/Applications/QB64`, `~/qb64` and `/opt/qb64`.
3. Your `PATH`.

Forks of QB64 with another file name work too. Set `compilerPath` or `QB64_COMPILER` to the full path of the executable.

### Compiler arguments

| Argument | Effect |
| --- | --- |
| `-w` | Show warnings |
| `-e` | Every variable must be declared, as with `OPTION _EXPLICIT`. Programs that use undeclared variables no longer compile |

The extension already passes `-x`, `-c` and `-o`. To list every argument of your compiler, run it with `-?`:

```powershell
C:\QB64\qb64.exe -?
```

## Editor

| Setting | Default | What it does |
| --- | --- | --- |
| `qbasic-nexus.enableLinting` | `true` | Shows mistakes while you type |
| `qbasic-nexus.lintDelay` | `500` | Longest wait in milliseconds before the check, from 100 to 3000. Small edits are checked sooner |
| `qbasic-nexus.autoFormatOnSave` | `true` | Writes keywords in capitals and fixes the indentation when you save |

## Language features

| Setting | Default | What it does |
| --- | --- | --- |
| `qbasic-nexus.codeLens.references` | `true` | Shows the number of calls above each `SUB` and `FUNCTION` |
| `qbasic-nexus.codeLens.complexityThreshold` | `10` | Shows `complexity N` above procedures from this value on. `0` turns it off |
| `qbasic-nexus.inlayHints.parameterNames` | `true` | Shows parameter names in calls |
| `qbasic-nexus.inlayHints.variableTypes` | `false` | Shows the type that a suffix such as `%` stands for |
| `qbasic-nexus.analysis.typos` | `true` | Suggests the right name for a misspelled one |
| `qbasic-nexus.analysis.unusedProcedures` | `true` | Fades out procedures that nothing calls |
| `qbasic-nexus.analysis.duplicateCode` | `true` | Points out repeated blocks |
| `qbasic-nexus.analysis.duplicateMinLines` | `6` | Smallest block that counts as repeated, 3 or more |
| `qbasic-nexus.analysis.gotoLoops` | `true` | Offers to turn `GOTO` loops into `DO...LOOP` |
| `qbasic-nexus.completion.learnedRanking` | `true` | Sorts suggestions by what you usually write |

VS Code's own `editor.inlayHints.enabled` and `editor.codeLens` apply as well.

## Line numbers

Used by **QBasic Renumber Lines 🔄**.

| Setting | Default | What it does |
| --- | --- | --- |
| `qbasic-nexus.lineNumberStart` | `1` | Number of the first line |
| `qbasic-nexus.lineNumberStep` | `1` | Distance to the next number |

Start `10` with step `10` gives the classic 10, 20, 30.

## Background workers

Checks and Retro CRT builds run in the background. Leave these alone unless a very large project needs more time.

| Setting | Default | What it does |
| --- | --- | --- |
| `qbasic-nexus.compileWorkerMaxQueueSize` | `64` | Retro CRT builds that may wait |
| `qbasic-nexus.compileWorkerRequestTimeoutMs` | `30000` | Time for one build in milliseconds. `0` means no limit |
| `qbasic-nexus.lintWorkerMaxQueueSize` | `96` | Checks that may wait |
| `qbasic-nexus.lintWorkerRequestTimeoutMs` | `15000` | Time for one check in milliseconds. `0` means no limit |
