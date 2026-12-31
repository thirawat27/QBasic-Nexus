# Security

## Supported versions

Security fixes go into the newest release only.

| Version | Supported |
| --- | --- |
| Newest 2.x | Yes |
| Older | No, please update |

To update, open the Extensions view (`Ctrl+Shift+X`), click **QBasic Nexus** and then **Update**.

## Report a vulnerability

Do not write the details in a public issue.

1. Open an [issue](https://github.com/thirawat27/QBasic-Nexus/issues/new) with the title `Security: please contact me`. Write only that you found a vulnerability and which version you use.
2. The maintainer replies there with a private way to send the details.
3. Then send the steps to reproduce it, what an attacker could do and, if you have one, an idea for a fix.

Please keep it private until a fixed version is out.

## What runs where

| Action | Access |
| --- | --- |
| Editing, checking, formatting | Reads the BASIC files of the workspace. Does not run them |
| **Run in Retro CRT** | Runs the program in a VS Code webview. It can read files in the folder of the program and below it, and cannot change files on your disk |
| **Compile & Run**, build tasks, debugger | Runs QB64 and then your program, with all the rights of your user account |

## Stay safe

- Compile and run only programs that you trust. Read an unknown program first, or try it in the Retro CRT.
- Leave folders that you do not know in Restricted Mode. The extension stays off there.
- Get QB64 from its official site. The path of the compiler is a setting of your computer, so a workspace cannot change it.

## Privacy

The extension collects no data and has no telemetry. The checks and the suggestions run on your computer. Help pages that your QB64 does not contain open in your browser. A help page can load pictures from the internet.
