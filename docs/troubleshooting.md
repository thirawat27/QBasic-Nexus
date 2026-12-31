# Troubleshooting

Find your problem, then do the steps from the top until it is solved.

| Problem | Go to |
| --- | --- |
| No colors or commands in a `.bas` file | [The extension does nothing](#the-extension-does-nothing) |
| "QB64 compiler path is not configured" or "invalid or not found" | [QB64 is not found](#qb64-is-not-found) |
| The QB64 setup script stops | [QB64 setup fails](#qb64-setup-fails) |
| "Compilation failed" | [A program does not compile](#a-program-does-not-compile) |
| The `.exe` disappears | [Windows Defender removes the program](#windows-defender-removes-the-program) |
| "QB64 cannot be opened" on a Mac | [macOS blocks QB64](#macos-blocks-qb64) |
| "error while loading shared libraries" | [Linux: missing libraries](#linux-missing-libraries) |
| No sound, nothing on the screen, or it hangs | [The Retro CRT misbehaves](#the-retro-crt-misbehaves) |
| "Subscript out of range" and similar | [Errors while a program runs](#errors-while-a-program-runs) |
| VS Code is slow | [Typing is slow](#typing-is-slow) |

## The extension does nothing

1. Look at the language at the right end of the status bar. If it does not say **QBasic**, click it and choose **QBasic**.
2. Check **Help > About**. You need VS Code 1.125.0 or newer.
3. If the window says **Restricted Mode**, click it and trust the folder. Do this only for folders you know.
4. Press `Ctrl+Shift+P` and run **Developer: Reload Window**.
5. Turn off other BASIC extensions and reload again.

## QB64 is not found

1. Check that the compiler file exists: `qb64.exe` or `qb64pe.exe` on Windows, `qb64` or `qb64pe` elsewhere. If it is missing, [finish the installation](getting-started.md#step-3---install-qb64).
2. Run **QBasic Configure QB64 Path 🛤️** from the Command Palette and pick that file, not its folder.
3. On macOS and Linux, make sure that it may be started:

   ```bash
   chmod +x ~/qb64/qb64
   ```

**You should see:** **Run ⚡** in the status bar.

## QB64 setup fails

| Message | Solution |
| --- | --- |
| `Permission denied` | Start the script with `sh`, for example `sh ./setup_lnx.sh` |
| `gcc` or `g++` not found (macOS) | `xcode-select --install` |
| `gcc` or `g++` not found (Linux) | `sudo apt-get install build-essential` |
| X11 or GL not found (Linux) | [Install the libraries](#linux-missing-libraries) |
| No space left on device | Free some space (`df -h` shows how much is left) |

Then run the setup script again. If it still fails, extract QB64 into a new, empty folder and start over.

## A program does not compile

1. Press `Ctrl+Shift+M` and click the first error. Fix it and compile again: later errors are often caused by the first one.
2. Look at the full output in **View > Output**, then choose **QBasic Nexus** in the list.
3. "Variable ... not defined": every variable must be declared because the program has `OPTION _EXPLICIT`, or because `-e` is in `qbasic-nexus.compilerArgs`. Declare it with `DIM`, or remove `-e`.
4. "C++ compiler not found" or "C++ compilation failed": run the [setup script](getting-started.md#step-3---install-qb64) again.
5. "... is a QB64-PE addition": the original QB64 does not have this keyword. Use QB64-PE.
6. The build stops after 5 minutes: raise `qbasic-nexus.externalBuildTimeoutMs`.
7. Compile the file in QB64 itself. If it fails there too, the problem is in the program.

## Windows Defender removes the program

New `.exe` files that few people have are sometimes taken for malware.

1. Open **Windows Security > Virus & threat protection > Protection history**.
2. Click the entry and check that it names your own program.
3. Choose **Actions > Restore**.

If it happens every time, add the folder of your programs under **Virus & threat protection settings > Exclusions**. Defender does not check excluded folders any more, so use a folder that holds nothing but your own programs.

## macOS blocks QB64

1. Try to open QB64 once, and close the message.
2. Open **System Settings > Privacy & Security** and scroll down.
3. Click **Open Anyway** next to the message about QB64.

If QB64 does not start on a Mac with an Apple chip, install Rosetta:

```bash
softwareupdate --install-rosetta
```

## Linux: missing libraries

Ubuntu and Debian:

```bash
sudo apt-get install build-essential libx11-dev libxrandr-dev libgl1-mesa-dev
```

Fedora:

```bash
sudo dnf install gcc-c++ libX11-devel libXrandr-devel mesa-libGL-devel
```

Arch:

```bash
sudo pacman -S base-devel libx11 libxrandr mesa
```

## The Retro CRT misbehaves

| You see | Solution |
| --- | --- |
| No sound | Click once inside the screen |
| Keys do nothing | Click once inside the screen |
| It hangs, or the fan gets loud | Add `_LIMIT 60` to the loop, see [Keep loops responsive](retro-crt.md#keep-loops-responsive) |
| Nothing is drawn | Check that the coordinates are on the screen. `SCREEN 13` goes from (0, 0) to (319, 199) |
| Nothing is drawn, coordinates are right | Use a color that differs from the background, such as 15 |
| A command has no effect | See [What needs QB64](retro-crt.md#what-needs-qb64) |
| Files are no longer saved | The 10 MB disk is full. Delete files with `KILL "name.txt"` |

If this does not help, close the panel and run the program again.

## Errors while a program runs

**Subscript out of range** - the array has no such element. Declare the size, and use `UBOUND` in loops:

```basic
DIM scores(1 TO 10) AS INTEGER
FOR i = LBOUND(scores) TO UBOUND(scores)
    PRINT scores(i)
NEXT i
```

**Type mismatch** - text is used as a number, or a number as text. Convert it:

```basic
count = VAL("123")
label$ = STR$(123)
```

**Division by zero** - check the divisor first:

```basic
IF players <> 0 THEN average = total / players
```

**Illegal function call** - a value is not allowed there, such as `SQR(-1)`. Put the cursor on the keyword and press `F1` to see what it accepts.

**Out of memory** - make arrays smaller, and free them with `ERASE bigArray` when you are done.

## Typing is slow

1. Set `qbasic-nexus.lintDelay` to `1500`.
2. Turn off `qbasic-nexus.analysis.duplicateCode`.
3. If that is not enough, turn off `qbasic-nexus.enableLinting`. Compiling still shows errors.

## Report a bug

1. Look for it in the [list of issues](https://github.com/thirawat27/QBasic-Nexus/issues).
2. If it is not there, open a new issue with:
   - what you did, what you expected and what happened
   - the shortest program that shows the problem
   - your versions of VS Code, QBasic Nexus and QB64, and your system
   - the text from **View > Output > QBasic Nexus**
