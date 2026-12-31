# Features

What the editor does while you write BASIC. Everything here works without QB64 unless it says otherwise.

It covers `.bas`, `.bi`, `.bm` and `.inc` files.

## Write

| Feature | How to use it |
| --- | --- |
| **Suggestions** | Type, or press `Ctrl+Space`. Your own procedures and types are included, also those from `$INCLUDE` files. A ★ marks what you usually write next |
| **Parameter help** | Type `(` or a comma after a function name |
| **Snippets** | Type a short word such as `for` and press `Tab`. See [Snippets](snippets.md) |
| **Formatting** | Save the file. Keywords become capitals and the indentation is fixed. `Shift+Alt+F` does it without saving |
| **Color picker** | Point at a color such as `_RGB32(255, 0, 0)` and click the square |
| **ASCII chart** | `Ctrl+Alt+A`, then pick a character to get its `CHR$()` |

## Read and move around

| Feature | How to use it |
| --- | --- |
| **Quick help** | Point at a keyword |
| **Full help page** | Put the cursor on a keyword and press `F1`. Needs QB64 or QB64-PE. Pages that it does not have open in the online wiki |
| **Go to definition** | `F12`, or `Ctrl`+click. Works on `$INCLUDE` file names too |
| **Find all references** | `Shift+F12`, or click the count above a `SUB` |
| **Rename everywhere** | `F2`. Follows `$INCLUDE` and leaves strings and comments alone |
| **Call hierarchy** | `Shift+Alt+H` shows who calls a procedure and what it calls |
| **Go to symbol** | `Ctrl+T` in the workspace, `Ctrl+Shift+O` in the file |
| **Folding** | Click the arrow next to a line number |
| **TODO list** | Explorer > **QBasic TODOs** lists comments with `TODO`, `FIXME`, `FIXIT`, `HACK`, `BUG` or `NOTE` |
| **Statistics** | `Ctrl+Shift+I`, or click the counter in the status bar |

In QBasic files `F1` opens the help page, so use `Ctrl+Shift+P` for the Command Palette.

## Find mistakes

Mistakes are underlined while you type and listed in the Problems panel (`Ctrl+Shift+M`). For a fix, click the underlined word and press `Ctrl+.`.

| You see | Example | Quick fix |
| --- | --- | --- |
| Syntax and logic errors | A missing `END IF`, an unknown label, code that is never reached | |
| **Did you mean ...?** | `PIRNT 1` | Yes |
| QB64-PE only keyword | `_IIF` while you use the original QB64 | |
| Faded procedure | Nothing calls this `SUB` | |
| Repeated code | 6 or more equal lines in two places | |
| `GOTO` loop | `IF i < 5 THEN GOTO top` | Yes, rewrites it as `DO...LOOP` |
| `complexity N` above a procedure | Many decisions in one `SUB`: consider splitting it | |

These checks run on your computer. Nothing is sent anywhere. Each one can be turned off, see [Configuration](configuration.md#language-features).

## Old programs with line numbers

1. Open the program.
2. Press `Ctrl+Alt+R` to remove the numbers that nothing jumps to.
3. Or press `Ctrl+Alt+N` to number the lines again. Every `GOTO` and `GOSUB` is updated.

Choose the first number and the step in [Configuration](configuration.md#line-numbers).

## Run

- [Retro CRT](retro-crt.md): run inside VS Code, without a compiler
- [Getting started](getting-started.md#step-3---install-qb64): build with QB64
- [Debugging and build tasks](debugging-and-tasks.md)
