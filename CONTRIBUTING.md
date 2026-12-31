# Contributing to QBasic Nexus

Thank you for helping. This page takes you from a fresh copy of the code to a pull request.

Be respectful, keep feedback constructive and help others learn.

## 1. Set up

You need Node.js 22 or newer, Git, and VS Code 1.125.0 or newer. QB64 is only needed for the tests that build real programs.

1. Fork the repository on GitHub.
2. Get your copy and install what it needs:

   ```bash
   git clone https://github.com/YOUR_USERNAME/QBasic-Nexus.git
   cd QBasic-Nexus
   npm install
   ```

3. Check that everything works:

   ```bash
   npm test
   ```

   **You should see:** every suite ends with 0 failed.

4. Open the folder in VS Code and press `F5`. A second window opens with your version of the extension. After a change, run `npm run compile` (or keep `npm run watch` running) and press `Ctrl+R` in that window.

## 2. Make a change

1. Create a branch from `main`:

   ```bash
   git switch -c fix/short-description
   ```

   Use `feature/`, `fix/` or `docs/` at the start.

2. For a bug, first write a test that fails because of it. Then fix the bug.
3. Follow the style of the code around your change.
4. If something changes for users, update the matching page in the table under [Documentation](#documentation).

### Where things are

| Folder | Contents |
| --- | --- |
| `extension.js` | Start of the extension; registers everything |
| `src/extension` | Commands, building, settings, status bar |
| `src/providers` | Editor features such as completion, hover and rename |
| `src/shared` | Logic without VS Code, shared by the rest |
| `src/compiler` | The BASIC to JavaScript compiler |
| `src/webview` | The Retro CRT and the ASCII chart |
| `src/debug` | The QB64-PE debugger |
| `src/managers`, `src/workers` | Background checks and builds, tutorial, Retro CRT panel |
| `src/tutorials` | The lessons |
| `snippets`, `syntaxes` | Snippets and highlighting |
| `test` | Tests. Programs with the output of the real QB64 are in `test/fixtures` |

### Code rules

- New code is TypeScript. Existing JavaScript files are type-checked too.
- `tsc` compiles everything to `out/`. The extension and the tests run from there, so compile before you test.
- Keep logic free of the `vscode` module where you can, so tests can run it directly.
- 2 spaces, single quotes, semicolons, about 100 characters per line.
- Files are `camelCase.ts`, classes `PascalCase`, functions `camelCase`, constants `UPPER_SNAKE_CASE`.
- Check input from outside, and never build a shell command from text.

## 3. Test

| Command | What it runs | When |
| --- | --- | --- |
| `npm run lint` | Style check | Always |
| `npm test` | Lint, compile and all suites, as in CI | Before every pull request |
| `npm run test:regressions` | One suite; the others are listed in `package.json` | While you work, after `npm run compile` |
| `npm run test:vscode` | Tests in a real VS Code window | For changes to editor features, building or debugging |
| `npm run benchmark` | Speed | For changes to the compiler or the checks |

`npm run test:vscode` opens a window with an empty profile; your own settings are not touched. To include the tests that build and debug, name your compiler:

```powershell
$env:QB64_PATH = 'C:\QB64\qb64.exe'
npm run test:vscode
```

New tests go into `test/test-*.js`. Do not weaken or skip a test to make it pass.

## 4. Open a pull request

1. Commit with a short message in this form:

   ```bash
   git commit -m "fix: keep line numbers that GOTO uses"
   ```

   Start with `feat:`, `fix:`, `docs:`, `test:` or `chore:`.

2. Push the branch and open a pull request to `main`:

   ```bash
   git push -u origin fix/short-description
   ```

3. In the description, say what was wrong or missing, what you changed and how you tested it. Add a picture if it can be seen.

CI then runs the tests on Windows, macOS and Linux. All of them have to pass before the review.

## Documentation

`README.md` is the short front page. Details go into one page in `docs`, and other pages link to it.

| Page | Contents |
| --- | --- |
| [getting-started.md](docs/getting-started.md) | Installation and the first program |
| [features.md](docs/features.md) | What the editor does |
| [commands.md](docs/commands.md) | Every command and shortcut |
| [configuration.md](docs/configuration.md) | Every setting |
| [retro-crt.md](docs/retro-crt.md) | Running without QB64, and its limits |
| [debugging-and-tasks.md](docs/debugging-and-tasks.md) | Debugger and build tasks |
| [snippets.md](docs/snippets.md) | Snippets |
| [tutorial.md](docs/tutorial.md) | The lessons |
| [troubleshooting.md](docs/troubleshooting.md) | Problems and solutions |

Write steps in the order the reader does them, and say what they should see.

## Release (maintainers)

1. Set the version, for example:

   ```bash
   npm version patch --no-git-tag-version
   ```

2. Add a `## [x.y.z] - YYYY-MM-DD` section to `CHANGELOG.md`. It becomes the release notes.
3. Run `npm test` and `npm run test:vscode`.
4. Commit, push to `main` and wait until CI has passed.
5. Push a tag that is `v` and the version:

   ```bash
   git tag v2.1.0
   git push origin v2.1.0
   ```

6. Watch the **Release** workflow in the Actions tab. It publishes one `.vsix` to the VS Code Marketplace and Open VSX, and attaches it to a GitHub release.

The workflow needs the repository secrets `VSCE_PAT` and `OVSX_PAT`. A registry without its secret is skipped with a warning. Running the workflow again for the same tag is safe.

If a release is broken, fix the problem and release the next patch version. Users can go back with **Install Specific Version...** in the menu of the extension.

## Questions

Search the [issues](https://github.com/thirawat27/QBasic-Nexus/issues) first, then open a new one.

By contributing, you agree that your work is licensed under the [MIT License](LICENSE).
