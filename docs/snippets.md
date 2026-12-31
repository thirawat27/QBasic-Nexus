# Snippets

Type a short word, press `Tab`, and the whole block is there.

## Use a snippet

1. Type `for` in a `.bas` file.
2. Choose the `for` entry in the list and press `Tab`.
3. Type the first value and press `Tab` to go to the next one.

**You should see:**

```basic
FOR i = 1 TO 10

NEXT i
```

## Most used

| Group | Type |
| --- | --- |
| New program | `newqb64`, `newclassic` |
| Decisions | `if`, `ifelse`, `ifelseif`, `select`, `selectrange` |
| Loops | `for`, `forstep`, `forrev`, `while`, `dowhile`, `dountil`, `doloopw`, `doloopu` |
| Procedures and types | `sub`, `subnp`, `function`, `functiont`, `type`, `const` |
| Variables | `dim`, `dim2d`, `redim`, `swap` |
| Input and output | `input`, `lineinput`, `print`, `printusing`, `locate`, `color`, `cls` |
| Files | `openinput`, `openoutput`, `openappend`, `openbinary`, `readfile`, `writefile` |
| Graphics | `screen`, `line`, `box`, `boxf`, `circle`, `circlef`, `paint`, `pset`, `rgb`, `rgba`, `loadfont` |
| Games | `gameloop`, `keycheck`, `mousecheck`, `doublebuffer`, `limit` |
| Sound | `sound`, `play`, `beep`, `loadsound` |
| Ready-made code | `menu`, `yesno`, `waitkey`, `bubblesort`, `clamp`, `lerp`, `distance2d` |
| Directives | `$include`, `$if`, `$console`, `$dynamic` |

## Every keyword and function

There are more than 680 snippets in total. For the ones that are not in the table:

| Type | You get |
| --- | --- |
| `kw` and a keyword, such as `kw line input` | `LINE INPUT` |
| `fn` and a function, such as `fn _sndlen` | `_SNDLEN(soundHandle)` |

## Add your own

1. Press `Ctrl+Shift+P` and choose **Snippets: Configure Snippets**.
2. Choose **qbasic**.
3. Add an entry between the outer `{ }` and save:

   ```json
   "Wait for a key": {
     "prefix": "anykey",
     "body": ["PRINT \"Press any key\"", "SLEEP"],
     "description": "Wait for a key"
   }
   ```

Typing `anykey` now offers your snippet.
