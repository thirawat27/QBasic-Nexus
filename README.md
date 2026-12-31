<div align="center">
  <img src="./assets/QBasicNexus.png" alt="QBasicNexus Icon" width="180" height="180" />
  <h1>QBasic Nexus ⚙️</h1>
  <p><strong>Write, run and debug QBasic and QB64 programs in VS Code.</strong></p>
  <p>
    <img src="https://img.shields.io/open-vsx/v/thirawat27/qbasic-nexus" alt="Version" />
    <img src="https://img.shields.io/badge/VS%20Code-1.125.0+-green.svg" alt="VS Code" />
    <img src="https://img.shields.io/badge/license-MIT-orange.svg" alt="License" />
  </p>
  <p>
    <a href="https://github.com/thirawat27/QBasic-Nexus/blob/main/docs/getting-started.md">Getting started</a> •
    <a href="https://github.com/thirawat27/QBasic-Nexus/blob/main/docs/features.md">Features</a> •
    <a href="https://github.com/thirawat27/QBasic-Nexus/blob/main/docs/tutorial.md">Tutorial</a> •
    <a href="https://github.com/thirawat27/QBasic-Nexus/blob/main/docs/troubleshooting.md">Troubleshooting</a>
  </p>
</div>

- 📺 **Run at once.** The built-in Retro CRT runs your program inside VS Code, with graphics and sound. No compiler needed.
- 🔨 **Build real programs.** One key compiles with QB64 or QB64-PE on Windows, macOS and Linux.
- 🧠 **Make fewer mistakes.** Suggestions, help pages, error checks, quick fixes and safe renaming.
- 🐞 **Find bugs.** Breakpoints and stepping with QB64-PE.
- 🎮 **Learn BASIC.** 150 short lessons that check your answer.

## 🚀 Quick start

1. Press `Ctrl+Shift+X`, search for `QBasic Nexus` and click **Install**.
2. Create a file named `hello.bas`:

   ```basic
   SCREEN 13
   COLOR 14
   PRINT "Hello from the Nexus!"
   CIRCLE (160, 100), 50, 4
   ```

3. Press `Ctrl+Shift+P`, type `Retro CRT` and press `Enter`.

You should see yellow text and a red circle on a retro screen. To build an `.exe` with `F5`, [install QB64](./docs/getting-started.md#step-3---install-qb64) first.

## 🖼️ Showcase

<table align="center">
  <tr>
    <td width="50%" align="center"><img src="./assets/showcase/editor.png" width="100%" alt="A BASIC program in the editor with parameter names and references"><br><b>Editor</b><br>Colours, parameter names and references</td>
    <td width="50%" align="center"><img src="./assets/showcase/crt.png" width="100%" alt="A times table running in the retro CRT"><br><b>Retro CRT</b><br>The program runs inside VS Code</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="./assets/showcase/tutorial.png" width="100%" alt="The list of tutorial levels"><br><b>Interactive tutorial</b><br>Levels from Hello World up</td>
    <td width="50%" align="center"><img src="./assets/showcase/graphics.png" width="100%" alt="Twelve coloured rings drawn in the retro CRT"><br><b>Graphics</b><br><code>SCREEN</code>, <code>CIRCLE</code> and 32-bit colours in the Retro CRT</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="./assets/showcase/completion.png" width="100%" alt="The suggestion list with the help for MID$"><br><b>Suggestions</b><br>Keywords and functions with a short help text</td>
    <td width="50%" align="center"><img src="./assets/showcase/problems.png" width="100%" alt="A missing label, a missing END IF and unreachable code in the Problems panel"><br><b>Problems</b><br>Mistakes show up while you type</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="./assets/showcase/debugger.png" width="100%" alt="A QB64 program paused on a breakpoint in a function"><br><b>Debugger</b><br>Breakpoints, stepping and the call stack</td>
    <td width="50%" align="center"><img src="./assets/showcase/outline.png" width="100%" alt="The outline and the TODO list next to a program"><br><b>Outline and TODOs</b><br>Procedures, types and notes at a glance</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="./assets/showcase/call-hierarchy.png" width="100%" alt="The callers of a function shown inside the editor"><br><b>Call hierarchy</b><br>Who calls a procedure, and from where</td>
    <td width="50%" align="center"><img src="./assets/showcase/ascii-chart.png" width="100%" alt="The chart of all 256 characters of code page 437"><br><b>ASCII chart</b><br>Pick a character and copy its <code>CHR$()</code></td>
  </tr>
</table>

## 📖 Documentation

| I want to | Read |
| --- | --- |
| Install everything and run my first program | [Getting started](./docs/getting-started.md) |
| Learn BASIC step by step | [Tutorial](./docs/tutorial.md) |
| Know what the editor can do | [Features](./docs/features.md) |
| Look up a command or shortcut | [Commands](./docs/commands.md) |
| Type less | [Snippets](./docs/snippets.md) |
| Run programs without a compiler | [Retro CRT](./docs/retro-crt.md) |
| Use breakpoints or build tasks | [Debugging and build tasks](./docs/debugging-and-tasks.md) |
| Change a setting | [Configuration](./docs/configuration.md) |
| Solve a problem | [Troubleshooting](./docs/troubleshooting.md) |
| See what is new | [Changelog](./CHANGELOG.md) |

## ⌨️ Main shortcuts

| Key | Action |
| --- | --- |
| `F5` | Compile and run with QB64 |
| `Ctrl+Shift+B` | Compile only |
| `F1` | Help for the keyword at the cursor |
| `F12` / `F2` | Go to definition / rename |
| `Ctrl+.` | Quick fix |

## 🤝 Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](./CONTRIBUTING.md). For security problems, see [SECURITY.md](./SECURITY.md).

## 📄 License

MIT License © 2026 Thirawat Sinlapasomsak

---

<div align="center">
  <p>Developed with ❤️ by <a href="https://github.com/thirawat27">Thirawat27</a></p>
  <p>
    <a href="https://github.com/thirawat27/QBasic-Nexus">GitHub</a> •
    <a href="https://github.com/thirawat27/QBasic-Nexus/issues">Report Bug</a> •
    <a href="https://github.com/thirawat27/QBasic-Nexus/issues">Request Feature</a>
  </p>
  <p>
    <sub>If QBasic Nexus brought back incredible memories (or helped you learn something new), please consider leaving a ⭐ on GitHub!</sub>
  </p>
</div>
