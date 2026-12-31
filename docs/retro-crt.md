# Retro CRT

The Retro CRT runs a BASIC program inside VS Code, on a screen that looks like an old monitor. It needs no compiler.

## Run a program

1. Open a `.bas` file.
2. Click the screen button at the top right of the editor, or run **QBasic Run in Retro CRT 📺** from the Command Palette (`Ctrl+Shift+P`).
3. Click inside the screen before you type. This also turns the sound on.

**You should see:** the output of your program next to the code. If it stops with an error, the editor shows the line.

## Keep loops responsive

A loop without a pause uses all the processor time. Add `_LIMIT` to every endless loop:

```basic
DO
    ' draw and move here
    _LIMIT 60                    ' 60 rounds per second
LOOP UNTIL INKEY$ = CHR$(27)     ' ESC ends the program
```

## Files

Programs write to a virtual disk inside VS Code. Your real files are never changed.

```basic
OPEN "score.txt" FOR OUTPUT AS #1
PRINT #1, 1200
CLOSE #1

OPEN "score.txt" FOR INPUT AS #1
INPUT #1, best
CLOSE #1
PRINT "Best score:"; best
```

- The files stay for the next run.
- The disk holds 10 MB in total.
- A program can also read the files in its own folder and the folders below it, up to 64 MB each.
- `FILES` lists what is there, and `KILL "score.txt"` deletes a file.
- The files cannot be opened outside the Retro CRT. Print their contents to see them.

## What works

| Area | Examples |
| --- | --- |
| Text and input | `PRINT`, `PRINT USING`, `INPUT`, `LOCATE`, `COLOR`, `WIDTH`, `INKEY$`, `_KEYHIT`, `_KEYDOWN`, `_MOUSEINPUT` |
| Program flow | `IF`, `SELECT CASE`, `FOR`, `DO`, `GOTO`, `GOSUB`, `ON ERROR`, `RESUME`, `RUN`, `CHAIN` |
| Procedures and data | `SUB`, `FUNCTION`, `STATIC`, `COMMON SHARED`, `TYPE`, `REDIM PRESERVE`, `STRING * N` |
| Math and strings | `SIN`, `SQR`, `RND`, `MOD`, `EQV`, `IMP`, `MID$`, `INSTR`, `UCASE$` |
| Graphics | All `SCREEN` modes, `_NEWIMAGE`, `LINE`, `CIRCLE`, `PAINT`, `DRAW`, `GET`, `PUT`, pages and palettes |
| Sound | `PLAY`, `SOUND`, `_SNDOPEN`, `_SNDPLAY`, `_SNDRAW`, `_WAVE` |
| Files | `OPEN`, `INPUT #`, `PRINT #`, `GET #`, `PUT #`, `LOCK`, `MKDIR`, `FILES`, `NAME`, `KILL` |
| Memory | `PEEK`, `POKE`, `DEF SEG`, `_MEMNEW`, `_MEMGET`, `_MEMPUT`, `_MEMCOPY`, `MKI$`, `CVI` |

The results are compared with the real QB64 2.1 and QB64-PE 4.8.1 before every release. The programs used for this are in [`test/fixtures`](../test/fixtures).

## What needs QB64

Use `F5` with [QB64](getting-started.md#step-3---install-qb64) for these.

| Area | Not available in the Retro CRT |
| --- | --- |
| Graphics | OpenGL (`_GL` commands and `SUB _GL`), and pictures of the desktop with `_SCREENIMAGE` |
| Files | Changing files on your disk, and reaching files outside the folder of the program |
| Network | `_OPENCLIENT`, `_OPENHOST` and `_OPENCONNECTION` open no real connection |
| Hardware | `CALL ABSOLUTE`, serial ports, printers and `IOCTL`. `INP`, `OUT` and `WAIT` know the keyboard, the palette and the vertical retrace only |
| Libraries | `DECLARE LIBRARY` cannot call C code |

Small differences:

- `RUN "file"` and `CHAIN "file"` start `.bas` programs from the folder of your program or below it. `CHAIN` keeps the screen and the `COMMON` variables.
- After an error with `RESUME NEXT`, the statement that failed is left out as a whole. QB64 finishes it with 0 or an empty text.
- `_FLOAT` is as precise as `DOUBLE`.
- A letter such as `ก` counts as one character, not as its UTF-8 bytes.
- Which sound files can be played depends on VS Code.
