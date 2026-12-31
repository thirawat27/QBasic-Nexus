# Getting started

From nothing to a running program. Do the steps in order.

| You want to | Do steps | Time |
| --- | --- | --- |
| Try BASIC inside VS Code, without a compiler | 1 and 2 | 2 minutes |
| Build real programs (`.exe`) with QB64 | 1 to 5 | 10 minutes |

## Step 1 - Install the extension

You need VS Code 1.125.0 or newer (check with **Help > About**).

1. Press `Ctrl+Shift+X` (macOS: `Cmd+Shift+X`).
2. Type `QBasic Nexus` in the search box.
3. Click **Install**.

**You should see:** the button changes from **Install** to a gear icon.

## Step 2 - Run a program in the Retro CRT

This needs no compiler.

1. Create a file named `hello.bas` with **File > New File...** and paste this into it:

   ```basic
   SCREEN 13
   COLOR 14
   PRINT "Hello from the Nexus!"
   CIRCLE (160, 100), 50, 4
   PLAY "T120 O4 L4 C D E F G A B >C"
   ```

2. Save it with `Ctrl+S`.
3. Press `Ctrl+Shift+P` (macOS: `Cmd+Shift+P`), type `Retro CRT` and choose **QBasic Run in Retro CRT 📺**.

**You should see:** a retro screen next to your code, with yellow text and a red circle.

**No sound?** Click once inside the retro screen. Browsers only play sound after a click.

You can stop here if you do not need `.exe` files. The [tutorial](tutorial.md) is a good next step.

## Step 3 - Install QB64

**Compile** and **Compile & Run** use a compiler that you install yourself. Pick one:

| Compiler | Download | Choose it when |
| --- | --- | --- |
| QB64 Phoenix Edition (QB64-PE) | [qb64phoenix.com](https://www.qb64phoenix.com/) | You want the newest features, or the debugger |
| QB64 | [qb64.com](https://qb64.com/) | Your programs were written for the original QB64 |

### Windows

1. Download the Windows archive and extract it to `C:\QB64` (QB64-PE: `C:\QB64pe`).
2. Open the folder. If there is no `qb64.exe` or `qb64pe.exe` in it, double-click `setup_win.cmd` and wait until it ends.

**You should see:** `C:\QB64\qb64.exe` or `C:\QB64pe\qb64pe.exe`.

### macOS

1. Open **Terminal** and install the Apple build tools:

   ```bash
   xcode-select --install
   ```

2. Download the macOS archive and extract it to `/Applications/QB64` (QB64-PE: `/Applications/QB64pe`).
3. Run the setup script once:

   ```bash
   cd /Applications/QB64
   sh ./setup_osx.command
   ```

**You should see:** a file named `qb64` or `qb64pe` in the folder. The compiler does not work before the script has finished.

### Linux

1. Install the build tools (Ubuntu and Debian; [other distributions](troubleshooting.md#linux-missing-libraries)):

   ```bash
   sudo apt-get update
   sudo apt-get install build-essential libx11-dev libxrandr-dev libgl1-mesa-dev
   ```

2. Download the Linux archive and extract it to `~/qb64` (QB64-PE: `~/qb64pe`).
3. Run the setup script once:

   ```bash
   cd ~/qb64
   sh ./setup_lnx.sh
   ```

**You should see:** a file named `qb64` or `qb64pe` in the folder. The compiler does not work before the script has finished.

> If the setup stops with an error, look it up in [Troubleshooting](troubleshooting.md#qb64-setup-fails).

## Step 4 - Connect the extension to QB64

With the folders from step 3 there is nothing to set. Open `hello.bas` and look at the left end of the status bar at the bottom:

| Status bar | Meaning | What to do |
| --- | --- | --- |
| **QB64 Ready (Auto)** | QB64 was found | Nothing |
| **Run ⚡** | A path is saved in the settings | Nothing |
| **QB64 Auto-Detect** (highlighted) | QB64 was not found | Set the path, see below |

### Set the path yourself

1. Press `Ctrl+Shift+P`, type `QB64 Path` and choose **QBasic Configure QB64 Path 🛤️**.
2. Pick the compiler file itself, not its folder:

   | System | Example |
   | --- | --- |
   | Windows | `C:\QB64\qb64.exe` |
   | macOS | `/Applications/QB64/qb64` |
   | Linux | `/home/yourname/qb64/qb64` |

**You should see:** the status bar shows **Run ⚡**.

## Step 5 - Compile and run

1. Open `hello.bas`.
2. Press `F5`.
3. If **Found QB64 at ... Save this path for future builds?** appears, click **Save Path**. The build does not wait for the answer.

**You should see:** `✅ BUILD SUCCESSFUL` in the Output panel, then your program in its own window. The program file is next to your source file: `hello.exe` on Windows, `hello` on macOS and Linux.

If the build fails, the errors are in the Problems panel (`Ctrl+Shift+M`). Click one to jump to its line.

## Retro CRT or QB64?

| | Retro CRT | QB64 |
| --- | --- | --- |
| Start it with | **QBasic Run in Retro CRT 📺** | `F5` |
| Needs a compiler | No | Yes |
| Creates a program file | No | Yes |
| Files on your disk | Reads those next to the program, changes none | Full access |
| Speed | Good | Fastest |
| Good for | Learning, demos, quick tests | Finished programs |

What the Retro CRT can and cannot do is in [Retro CRT](retro-crt.md).

## Next

- [Learn BASIC with 150 lessons](tutorial.md)
- [See what the editor can do](features.md)
- [Find a bug with the debugger](debugging-and-tasks.md)
- [Change the settings](configuration.md)
