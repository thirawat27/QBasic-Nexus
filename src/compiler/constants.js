/**
 * QBasic Nexus - Compiler Constants
 * Token types, keywords, and built-in function mappings for the compiler
 * 
 * Comprehensive QBasic/QB64 support with enhanced function coverage
 */

'use strict';

// ============================================================================
// TOKEN TYPES
// ============================================================================

const TokenType = Object.freeze({
    KEYWORD: 'KEYWORD',
    IDENTIFIER: 'IDENTIFIER',
    NUMBER: 'NUMBER',
    STRING: 'STRING',
    OPERATOR: 'OPERATOR',
    PUNCTUATION: 'PUNCTUATION',
    NEWLINE: 'NEWLINE',
    EOF: 'EOF',
    LABEL: 'LABEL'
});

// Comment lines that the preprocessor puts around the text of an $INCLUDE file.
const INCLUDE_START = '\'\u0001+';
const INCLUDE_END = '\'\u0001-';

// ============================================================================
// QBASIC KEYWORDS - Complete list for QBasic and QB64
// ============================================================================

const KEYWORDS = new Set([
    // I/O
    'PRINT', 'INPUT', 'CLS', 'LOCATE', 'COLOR', 'SCREEN', 'WIDTH',
    'WRITE', 'INKEY$', 'CSRLIN', 'POS', 'SPC', 'TAB', 'USING',
    'LPRINT', 'LPOS',
    
    // Control Flow
    'IF', 'THEN', 'ELSE', 'ELSEIF', 'END', 'SELECT', 'CASE',
    'FOR', 'TO', 'STEP', 'NEXT', 'DO', 'LOOP', 'WHILE', 'WEND', 'UNTIL',
    'EXIT', 'GOTO', 'GOSUB', 'RETURN', 'ON', 'STOP', 'SYSTEM', 'RUN', 'IS',
    'CHAIN', 'COMMON', 'SLEEP', 'CONTINUE',
    
    // Procedures
    'SUB', 'FUNCTION', 'CALL', 'DECLARE', 'SHARED', 'STATIC', 'BYVAL', 'BYREF',
    
    // Variables & Data
    'DIM', 'REDIM', 'CONST', 'LET', 'AS', 'DATA', 'READ', 'RESTORE',
    'TYPE', 'SWAP', 'ERASE', 'OPTION', 'BASE', 'PRESERVE',
    'LSET', 'RSET', 'MID$', 'ASC', 'DEF', 'FN',
    
    // Data Types
    'INTEGER', 'LONG', 'SINGLE', 'DOUBLE', 'STRING', 'ANY',
    '_BIT', '_BYTE', '_INTEGER64', '_FLOAT', '_UNSIGNED', '_OFFSET', '_MEM',
    
    // Logical
    'AND', 'OR', 'NOT', 'XOR', 'EQV', 'IMP', 'MOD',
    
    // Misc
    'REM', 'BEEP', 'SOUND', 'PLAY', 'WAIT', 'OUT', 'INP', 'RANDOMIZE',
    'DEF', 'SEG', 'USR',
    
    // File I/O
    'OPEN', 'CLOSE', 'GET', 'PUT', 'SEEK', 'LOF', 'LOC', 'EOF', 'FREEFILE',
    'LOCK', 'UNLOCK', 'NAME', 'KILL', 'MKDIR', 'RMDIR', 'CHDIR', 'FILES',
    'FIELD', 'RESET', 'BINARY', 'RANDOM', 'APPEND', 'OUTPUT', 'ACCESS',
    'SHARED', 'LEN', 'LINE',
    
    // Graphics
    'PSET', 'PRESET', 'CIRCLE', 'PAINT', 'DRAW', 'POINT', 'VIEW', 'WINDOW',
    'PALETTE', 'PCOPY', 'BLOAD', 'BSAVE', 'STEP',
    
    // Error Handling
    'ERROR', 'RESUME', 'ERR', 'ERL',
    
    // Memory
    'PEEK', 'POKE', 'VARPTR', 'VARSEG', 'SADD', 'VARPTR$',
    
    // DEF functions
    'DEFINT', 'DEFLNG', 'DEFSNG', 'DEFDBL', 'DEFSTR',
    
    // QB64 Specific - Screen & Window
    '_TITLE', '_TITLE$', '_FULLSCREEN', '_NEWIMAGE', '_LOADIMAGE', '_FREEIMAGE',
    '_COPYIMAGE', '_PUTIMAGE', '_DEST', '_SOURCE', '_DISPLAY', '_AUTODISPLAY',
    '_LIMIT', '_DELAY', '_SCREENEXISTS', '_WIDTH', '_HEIGHT', '_RESIZE',
    '_RESIZEWIDTH', '_RESIZEHEIGHT', '_SCREENMOVE', '_SCREENPRINT',
    '_PRINTSTRING', '_PRINTWIDTH', '_FONT', '_LOADFONT', '_FREEFONT',
    '_FONTWIDTH', '_FONTHEIGHT', '_SCREENICON', '_SCREENHIDE', '_SCREENSHOW',
    
    // QB64 Specific - Color
    '_RGB', '_RGBA', '_RGB32', '_RGBA32', '_RED', '_GREEN', '_BLUE', '_ALPHA',
    '_CLEARCOLOR', '_SETALPHA', '_DEFAULTCOLOR', '_BACKGROUNDCOLOR',
    '_PALETTECOLOR', '_COPYPALETTE',
    
    // QB64 Specific - Input
    '_KEYHIT', '_KEYDOWN', '_KEYBOARDTYPE', '_DEVICEINPUT', '_LASTWHEEL',
    '_MOUSEINPUT', '_MOUSEX', '_MOUSEY', '_MOUSEBUTTON', '_MOUSEWHEEL',
    '_MOUSEMOVE', '_MOUSESHOW', '_MOUSEHIDE', '_BUTTON', '_BUTTONCHANGE',
    '_AXIS', '_WHEEL', '_DEVICE$', '_DEVICES', '_LASTBUTTON', '_LASTAXIS',
    
    // QB64 Specific - Sound
    '_SNDOPEN', '_SNDPLAY', '_SNDSTOP', '_SNDCLOSE', '_SNDVOL', '_SNDPAUSE',
    '_SNDPLAYING', '_SNDPLAYFILE', '_SNDLOOP', '_SNDBAL', '_SNDRAW', '_SNDRAWLEN',
    '_SNDRATE', '_SNDRAWDONE', '_SNDOPENRAW', '_SNDLEN', '_SNDSETPOS', '_SNDGETPOS',
    
    // QB64 Specific - Memory
    '_MEM', '_MEMIMAGE', '_MEMNEW', '_MEMFREE', '_MEMGET', '_MEMPUT', '_MEMCOPY',
    '_MEMFILL', '_MEMSOUND', '_MEMEXISTS', '_OFFSET',
    
    // QB64 Specific - Network
    '_OPENHOST', '_OPENCLIENT', '_OPENCONNECTION', '_CONNECTED',
    '_CONNECTIONADDRESS$', '_DEVICE', '_DEVICEINPUT',
    
    // QB64 Specific - System
    '_CLIPBOARD', '_CLIPBOARD$', '_CONTROLCHR', '_CONSOLE', '_CONSOLETITLE', '_CONSOLEINPUT',
    '_EXIT', '_FILEEXISTS', '_DIREXISTS', '_ICON', '_CWD$', '_DIR$', '_STARTDIR$',
    '_OS$', 'SHELL', '_SHELL', '_SHELLHIDE', '_DONTWAIT', '_HIDE', '_ACCEPTFILEDROP',
    '_TOTALDROPPEDFILES', '_DROPPEDFILE$', '_FINISHDROP', '_EMBEDDED$',
    '_ENVIRONCOUNT', '_BIN$', '_INSTRREV', '_TRIM$', '_EXPLICIT', '_EXPLICITARRAY',
    '_CONTINUE',
    
    // QB64 Specific - Math
    '_PI', '_ROUND', '_D2R', '_D2G', '_R2D', '_R2G', '_G2D', '_G2R',
    '_ATAN2', '_ASIN', '_ACOS', '_COSH', '_SINH', '_TANH', '_SECH', '_CSCH', '_COTH',
    '_ARCSEC', '_ARCCSC', '_ARCCOT', '_SEC', '_CSC', '_COT', '_HYPOT', '_CEIL',
    
    // QB64 Specific - Data
    '_UNSIGNED', '_FLOAT', '_INTEGER64', '_BIT', '_BYTE', '_OFFSET',
    '_CV', '_CVD', '_CVI', '_CVL', '_CVS', '_MK$', '_MKD$', '_MKI$', '_MKL$', '_MKS$',
    
    // QB64 Specific - Date/Time
    '_DATE$', '_TIME$', '_TIMER', '_YEAR', '_MONTH', '_DAY', '_HOUR',
    '_MINUTE', '_SECOND', '_WEEKDAY',
    
    // Additional QBasic/QuickBASIC Keywords
    'CLEAR', 'IOCTL', 'IOCTL$', 'KEY', 'STRIG', 'TIMER', 'ON', 
    'FRE', 'DATE$', 'TIME$', 'VARPTR$', 'PRESERVE', 'ENVIRON',
    'USR', 'CALL', 'CALLS', 'INTERRUPT', 'INTERRUPTX', 'ABSOLUTE',
    '$STATIC', '$DYNAMIC', '$INCLUDE', '$IF', '$ELSE', '$ELSEIF', '$END IF',
    '$CONSOLE', '$DEBUG', '$CHECKING', '$ASSERTS', '$COLOR',
    
    // Additional QB64 Keywords
    '_BIT', '_BYTE', '_FLOAT', '_INTEGER64', '_UNSIGNED', '_OFFSET', '_MEM',
    '_WHEEL', '_LASTWHEEL', '_DEVICE', '_DEVICEINPUT', '_LASTBUTTON', '_LASTAXIS',
    '_AXIS', '_BUTTON', '_BUTTONCHANGE', '_WHEEL',
    '_NEWIMAGE', '_LOADIMAGE', '_COPYIMAGE', '_FREEIMAGE',
    '_PRINTWIDTH', '_LOADFONT', '_FREEFONT',
    '_MOUSEX', '_MOUSEY', '_MOUSEBUTTON', '_MOUSEWHEEL', '_MOUSEINPUT',
    '_SCREENEXISTS', '_RESIZE', '_RESIZEWIDTH', '_RESIZEHEIGHT',
    '_PRINTSTRING', '_FONT', '_LOADFONT', '_FREEFONT',
    '_RED', '_GREEN', '_BLUE', '_ALPHA', '_RGBA', '_RGB32', '_RGBA32',
    '_CLEARCOLOR', '_SETALPHA', '_COPYPALETTE',
    '_SNDOPEN', '_SNDPLAY', '_SNDSTOP', '_SNDCLOSE', '_SNDVOL', '_SNDPAUSE',
    '_SNDPLAYING', '_SNDPLAYFILE', '_SNDLOOP', '_SNDBAL', '_SNDRAW', '_SNDRAWLEN',
    '_SNDRATE', '_SNDRAWDONE', '_SNDOPENRAW', '_SNDSETPOS', '_SNDGETPOS', '_SNDLEN',
    '_OPENHOST', '_OPENCLIENT', '_OPENCONNECTION', '_CONNECTED',
    '_CONNECTIONADDRESS$', '_DEVICE$', '_DEVICES',
    '_CLIPBOARD$', '_CONTROLCHR', '_CONSOLE', '_CONSOLETITLE', '_CONSOLEINPUT',
    '_EXIT', '_FILEEXISTS', '_DIREXISTS', '_CWD$', '_DIR$', '_STARTDIR$',
    '_OS$', '_SHELL', '_SHELLHIDE', '_DONTWAIT', '_ACCEPTFILEDROP',
    '_TOTALDROPPEDFILES', '_DROPPEDFILE$', '_FINISHDROP', '_EMBEDDED$',
    '_ENVIRONCOUNT', '_INSTRREV', '_TRIM$', '_EXPLICIT', '_EXPLICITARRAY',
    '_CONTINUE', '_D2R', '_D2G', '_R2D', '_R2G', '_G2D', '_G2R',
    '_ATAN2', '_ASIN', '_ACOS', '_COSH', '_SINH', '_TANH', '_SECH', '_CSCH', '_COTH',
    '_ARCSEC', '_ARCCSC', '_ARCCOT', '_SEC', '_CSC', '_COT', '_HYPOT', '_CEIL',
    '_ROUND', '_PI', '_TAN', '_FLOOR', '_LOG10', '_EXP10',
    '_ACOSH', '_ASINH', '_ATANH',
    '_READBIT', '_SETBIT', '_RESETBIT', '_TOGGLEBIT', '_SHL', '_SHR',
    '_STRCMP', '_STRICMP', '_DESKTOPWIDTH', '_DESKTOPHEIGHT',
    '_CV', '_CVD', '_CVI', '_CVL', '_CVS', '_MK$', '_MKD$', '_MKI$', '_MKL$', '_MKS$',
    '_RGB', '_RGBA', '_RGB32', '_RGBA32',
    '_ERROR$', '_ERRORMESSAGE$', '_GETPTR', '_GETPTR$', '_SETPTR',
    '_MEM', '_MEMIMAGE', '_MEMNEW', '_MEMFREE', '_MEMGET', '_MEMPUT', '_MEMCOPY',
    '_MEMFILL', '_MEMSOUND', '_MEMEXISTS', '_OFFSET',
    '_CAPSLOCK', '_NUMLOCK', '_SCROLLLOCK',
    '_KEYCLEAR', '_KEYTOSTR$', '_INPOKE',
    // QB64 Phoenix Edition, and QB64 names that are not above
    '_ANDALSO', '_ORELSE', '_NEGATE', '_DEFINE', '_PRESERVE', '_ASSERT', '_LOGTRACE', '_LOGINFO', '_LOGWARN', '_LOGERROR', '_NOTIFYPOPUP', '_MESSAGEBOX', '_WRITEFILE', '_EMBEDDATA',
    '_BLINK', '_CONTROLCHR', '_MAPUNICODE', '_PRINTIMAGE', '_SCREENCLICK', '_ALLOWFULLSCREEN', '_CLIPBOARDIMAGE', '_FPS', '_ECHO', '_BLEND', '_DONTBLEND', '_MAPTRIANGLE', '_DEPTHBUFFER',
    '_DISPLAYORDER', '_GLRENDER', '_PRINTMODE', '_SNDPLAYCOPY', '_SNDLIMIT', '_SNDRAWBATCH', '_SNDCOPY', '_SNDPAUSED', '_SNDNEW', '_CONSOLEFONT', '_CONSOLECURSOR', '_WINDOWSIZELIMIT',
    '_SAVEIMAGE', '_UPRINTSTRING', '_MOUSECURSOR', '_WAVE', '_MIDISOUNDBANK', '_MEMELEMENT', '_CAST', '_IIF', '_ARRAYCOPY', '_TOSTR$', '_ROL', '_ROR', '_FREETIMER', '_SMOOTH', '_MIDDLE', 'STICK', 'LPOS',
]);

// ============================================================================
// BUILTIN FUNCTIONS - Enhanced mapping to JavaScript equivalents
// ============================================================================

const BUILTIN_FUNCS = Object.freeze({
    // ========== Math Functions ==========
    'ABS': 'Math.abs',
    'ATN': 'Math.atan',
    'COS': 'Math.cos',
    'EXP': '_xExp',
    'INT': '_int',
    'FIX': '_fix',
    'LOG': '_xLog',
    'RND': '_rnd',
    'SGN': '_xSgn',
    'SIN': 'Math.sin',
    'SQR': '_xSqr',
    'TAN': 'Math.tan',
    
    // ========== Type Conversion ==========
    'CINT': '_cint',
    'CLNG': '_clng',
    'CSNG': '_csng',
    'CDBL': '_cdbl',
    'CBOOL': '(v => v ? -1 : 0)',
    
    // ========== String Functions ==========
    'LEN': '(s => String(s).length)',
    'ASC': '_xAsc',
    'CHR$': '_xChr',
    'VAL': '_val',
    'STR$': '_qbStr',
    'HEX$': '((n, bits) => _qbDigits(n, 16, bits))',
    'OCT$': '((n, bits) => _qbDigits(n, 8, bits))',
    
    'LEFT$': '_xLeft',
    'RIGHT$': '_xRight',
    'MID$': '_xMid',
    
    'UCASE$': '_xUcase',
    'LCASE$': '_xLcase',
    'LTRIM$': '_xLtrim',
    'RTRIM$': '_xRtrim',
    '_TRIM$': '_xTrim',
    
    'INSTR': '_xInstr',
    '_INSTRREV': '_xInstrRev',
    
    'SPACE$': '_xSpace',
    'STRING$': '_xString',
    'SPC': '(n => "\\x01S" + Math.max(0, Math.floor(n)) + "\\x01")',
    'TAB': '(n => "\\x01T" + Math.max(1, Math.floor(n)) + "\\x01")',
    
    // ========== Date/Time ==========
    'TIMER': '_xTimer',
    'DATE$': '_xDate',
    'TIME$': '_xTime',
    
    // ========== QB64 Date/Time ==========
    '_YEAR': '((ts) => ts !== undefined ? new Date(ts * 86400000).getFullYear() : new Date().getFullYear())',
    '_MONTH': '((ts) => ts !== undefined ? new Date(ts * 86400000).getMonth() + 1 : new Date().getMonth() + 1)',
    '_DAY': '((ts) => ts !== undefined ? new Date(ts * 86400000).getDate() : new Date().getDate())',
    '_HOUR': '((ts) => ts !== undefined ? Math.floor((ts % 86400) / 3600) : new Date().getHours())',
    '_MINUTE': '((ts) => ts !== undefined ? Math.floor((ts % 3600) / 60) : new Date().getMinutes())',
    '_SECOND': '((ts) => ts !== undefined ? Math.floor(ts % 60) : new Date().getSeconds())',
    '_WEEKDAY': '((ts) => ts !== undefined ? new Date(ts * 86400000).getDay() + 1 : new Date().getDay() + 1)',
    
    // ========== QB64 Math ==========
    '_PI': '((factor = 1) => Math.PI * factor)',
    '_D2R': '(d => d * Math.PI / 180)',
    '_R2D': '(r => r * 180 / Math.PI)',
    '_D2G': '(d => d * 10 / 9)',
    '_G2D': '(g => g * 9 / 10)',
    '_R2G': '(r => r / 0.01570796326794896)',
    '_G2R': '(g => g * 0.01570796326794896)',
    '_ROUND': '_xRound',
    '_CEIL': 'Math.ceil',
    '_ATAN2': 'Math.atan2',
    '_ASIN': '(x => _xReal(Math.asin(x)))',
    '_ACOS': '(x => _xReal(Math.acos(x)))',
    '_ACOSH': '(x => _xReal(Math.acosh(x)))',
    '_COSH': 'Math.cosh',
    '_ASINH': 'Math.asinh',
    '_ATANH': '(x => _xReal(Math.atanh(x)))',
    '_SINH': 'Math.sinh',
    '_TANH': 'Math.tanh',
    '_HYPOT': 'Math.hypot',
    '_SEC': '(x => 1 / Math.cos(x))',
    '_CSC': '(x => 1 / Math.sin(x))',
    '_COT': '(x => 1 / Math.tan(x))',
    '_SECH': '(x => 1 / Math.cosh(x))',
    '_CSCH': '(x => 1 / _xNotZero(Math.sinh(x)))',
    '_COTH': '(x => 1 / _xNotZero(Math.tanh(x)))',
    '_ARCSEC': '(x => _xReal(Math.acos(1 / x)))',
    '_ARCCSC': '(x => _xReal(Math.asin(1 / x)))',
    '_ARCCOT': '(x => Math.PI / 2 - Math.atan(x))',
    '_READBIT': '_xReadBit',
    '_SETBIT': '_xSetBit',
    '_RESETBIT': '_xResetBit',
    '_TOGGLEBIT': '_xToggleBit',
    '_SHL': '_qbShift',
    '_SHR': '_qbShiftRight',
    '_STRCMP': '_xStrCmp',
    '_STRICMP': '_xStrICmp',
    '_KEYTOSTR$': '((code) => { const n = Math.trunc(Number(code) || 0); if (n >= 32 && n <= 126) return String.fromCharCode(n); const named = {8:"BACKSPACE",9:"TAB",13:"ENTER",27:"ESC",32:"SPACE"}; return named[n] || ""; })',
    
    // ========== Array Functions ==========
    'LBOUND': '_lbound',
    'UBOUND': '_ubound',
    
    // ========== System Functions ==========
    'ENVIRON$': '_environ$',
    'COMMAND$': '_command$',
    
    // ========== File Functions (stubs for web) ==========
    'FREEFILE': '_freefile',
    'EOF': '_eof',
    'LOF': '_lof',
    'LOC': '_loc',
    'SEEK': '_seekPosition',
    
    // ========== QB64 System ==========
    '_FILEEXISTS': '_fileexists',
    '_DIREXISTS': '_direxists',
    'DIR$': '_dir$',
    '_DIR$': '_xKnownFolder',
    '_CWD$': '_cwd$',
    '_STARTDIR$': '_startdir$',
    '_OS$': '(() => "[WINDOWS][64BIT]")',
    '_CLIPBOARD$': '_xClipboard',
    '_SNDOPENRAW': '_sndopenraw',
    '_SNDRAWLEN': '_sndrawlen',
    '_SNDRATE': '_sndrate',
    '_SNDRAWDONE': '_sndrawdone',
    
    // ========== Boolean Constants ==========
    'TRUE': '(() => -1)',
    'FALSE': '(() => 0)',
    
    // ========== Keyboard Input ==========
    'INKEY$': 'INKEY',
    
    // ========== Screen/Cursor Functions ==========
    'CSRLIN': '(() => _runtime.CSRLIN ?? _cursorRow)',
    'POS': '((n) => _runtime.POS ?? _cursorCol)',
    
    // ========== Binary Functions ==========
    'BIN$': '((n, bits) => _qbDigits(n, 2, bits))',
    '_BIN$': '((n, bits) => _qbDigits(n, 2, bits))',
    
    // ========== Color Functions (QB64) ==========
    '_RGB': '(_runtime.rgb || ((r, g, b) => ((255 << 24) | (r << 16) | (g << 8) | b) >>> 0))',
    '_RGBA': '(_runtime.rgba || ((r, g, b, a) => ((a << 24) | (r << 16) | (g << 8) | b) >>> 0))',
    // _RGB32(grey), _RGB32(grey, alpha), _RGB32(r, g, b) or _RGB32(r, g, b, alpha)
    '_RGB32': '((r, g, b, a) => { if (b === undefined) { a = g; g = b = r; } return (((a === undefined ? 255 : a) << 24) | (r << 16) | (g << 8) | b) >>> 0; })',
    '_RGBA32': '((r, g, b, a) => ((a << 24) | (r << 16) | (g << 8) | b) >>> 0)',
    '_RED': '(_runtime.red || (c => (c >> 16) & 0xFF))',
    '_GREEN': '(_runtime.green || (c => (c >> 8) & 0xFF))',
    '_BLUE': '(_runtime.blue || (c => c & 0xFF))',
    '_ALPHA': '(_runtime.alpha || (c => (c >> 24) & 0xFF))',
    '_RED32': '(c => (c >> 16) & 0xFF)',
    '_GREEN32': '(c => (c >> 8) & 0xFF)',
    '_BLUE32': '(c => c & 0xFF)',
    '_ALPHA32': '(c => (c >> 24) & 0xFF)',
    
    // ========== Screen Info (QB64) ==========
    '_WIDTH': '((img) => typeof _runtime.screenWidth === "function" ? _runtime.screenWidth(img) : 80)',
    '_HEIGHT': '((img) => typeof _runtime.screenHeight === "function" ? _runtime.screenHeight(img) : 25)',
    '_FONTHEIGHT': '_FONTHEIGHT',
    '_FONTWIDTH': '_FONTWIDTH',
    
    // ========== Additional String Functions ==========
    'INPUT$': '_input$',
    'LSET': '_lset',
    'RSET': '_rset',
    'CVI': '_cvi',
    'CVL': '_cvl',
    'CVS': '_cvs',
    'CVD': '_cvd',
    'MKI$': '_mki$',
    'MKL$': '_mkl$',
    'MKS$': '_mks$',
    'MKD$': '_mkd$',
    '_CVI': '_cvi',
    '_CVL': '_cvl',
    '_CVS': '_cvs',
    '_CVD': '_cvd',
    '_MKI$': '_mki$',
    '_MKL$': '_mkl$',
    '_MKS$': '_mks$',
    '_MKD$': '_mkd$',
    
    // ========== Memory Functions (stubs) ==========
    'PEEK': '_peek',
    'INP': '_inp',
    'POINT': '_point',
    '_MEMNEW': '_memnew',
    '_MEMEXISTS': '_memexists',
    '_MEMIMAGE': '_memimage',
    '_MEM': '_mem',
    '_OFFSET': '_offset',
    'VARPTR': '((v) => 0)',
    'VARSEG': '((v) => 0)',
    'SADD': '((s) => 0)',
    
    // ========== Timer Functions (QB64) ==========
    '_TIMER': '_xTimer',
    
    // ========== Sound ==========
    '_SNDLEN': '_sndlen',
    '_SNDGETPOS': '_sndgetpos',
    '_SNDPLAYING': '_sndplaying',
    
    // ========== Conversion Functions ==========
    '_CV': '_cv',
    '_MK$': '_mk$',
    
    // ========== Additional Math Functions ==========
    // FRE - memory available (implemented in runtime)
    // FREEFILE - (already defined above)
    // LOF - (already defined above)
    // LOC - (already defined above)
    // EOF - (already defined above)
    'ERR': '_err',
    'ERL': '_erl',
    'VARPTR$': '_varptr$',
    // VARSEG - (already defined above)
    // SADD - (already defined above)
    
    // ========== Additional QB64 Math ==========
    '_LOG10': '(n => Math.log10(n))',
    '_EXP10': '(n => Math.pow(10, n))',
    '_FLOOR': 'Math.floor',
    
    // ========== QB64 Keyboard/Mouse ==========
    '_KEYDOWN': '_keydown',
    '_KEYHIT': '_keyhit',
    '_MOUSEX': '_mousex',
    '_MOUSEY': '_mousey',
    '_MOUSEBUTTON': '_mousebutton',
    '_MOUSEWHEEL': '_mousewheel',
    '_MOUSEINPUT': '_mouseinput',
    '_AXIS': '_axis',
    '_BUTTON': '_button',
    '_BUTTONCHANGE': '_buttonchange',
    '_WHEEL': '(_runtime.wheel || (() => 0))',
    '_DEVICE$': '_device$',
    '_DEVICES': '_devices',
    '_LASTBUTTON': '_lastbutton',
    '_LASTAXIS': '_lastaxis',
    '_LASTWHEEL': '_lastwheel',
    
    // ========== QB64 Screen Functions ==========
    '_SCREENEXISTS': '_screenexists',
    '_RESIZE': '_resize',
    '_RESIZEWIDTH': '_resizewidth',
    '_RESIZEHEIGHT': '_resizeheight',
    '_DESKTOPWIDTH': '(() => typeof screen !== "undefined" ? screen.width * (globalThis.devicePixelRatio || 1) : 0)',
    '_DESKTOPHEIGHT': '(() => typeof screen !== "undefined" ? screen.height * (globalThis.devicePixelRatio || 1) : 0)',
    // _PRINTWIDTH - (already defined above)
    
    // ========== QB64 Font Functions ==========
    '_LOADFONT': '_LOADFONT',
    // _FONTWIDTH - (already defined above)
    // _FONTHEIGHT - (already defined above)
    
    // ========== QB64 Image Functions ==========
    '_NEWIMAGE': '_newimage',
    '_LOADIMAGE': '_loadimage',
    '_COPYIMAGE': '_copyimage',
    
    // ========== QB64 Console ==========
    '_CONSOLETITLE': '_consoletitle',
    '_CONSOLEINPUT': '_consoleinput',
    '_CONTROLCHR': '_controlchr',
    
    // ========== QB64 Network ==========
    '_OPENHOST': '_openhost',
    '_OPENCLIENT': '_openclient',
    '_OPENCONNECTION': '_openconnection',
    '_CONNECTED': '_connected',
    '_CONNECTIONADDRESS$': '_connectionaddress$',
    
    // ========== QB64 Environment ==========
    '_ENVIRONCOUNT': '_environcount',
    '_ENVIRON$': '_environ$',
    
    // ========== QB64 Error Handling ==========
    '_ERRORMESSAGE$': '_errormessage$',
    
    // ========== QB64 Keyboard State ==========
    '_CAPSLOCK': '_capslock',
    '_NUMLOCK': '_numlock',
    '_SCROLLLOCK': '_scrolllock',
    
    // ========== QB64 File System ==========
    '_FULLPATH$': '_fullpath$',
    '_FILES$': '_files$',
    '_SELECTFOLDERDIALOG$': '_xSelectFolderDialog',
    '_COLORCHOOSERDIALOG': '_xColorDialog',
    
    // ========== QB64 Additional String ==========
    // _INSTRREV - (already defined above)
    // _TRIM$ - (already defined above)
    '_LEFTOF$': '_leftof$',
    '_RIGHTOF$': '_rightof$',
    '_LEFTOFLAST$': '_leftoflast$',
    '_RIGHTOFLAST$': '_rightoflast$',
    // _LTRIM$ - (already defined above)
    // _RTRIM$ - (already defined above)
    
    // ========== QB64 Time ==========
    // _TIMER - (already defined above)
    // _DATE$ - (already defined above)
    // _TIME$ - (already defined above)
    // _YEAR - (already defined above)
    // _MONTH - (already defined above)
    // _DAY - (already defined above)
    // _HOUR - (already defined above)
    // _MINUTE - (already defined above)
    // _SECOND - (already defined above)
    // _WEEKDAY - (already defined above)
    
    // ========== QB64 Misc ==========
    // _OS$ - (already defined above)
    '_EXPLICIT': '_explicit',
    '_EXPLICITARRAY': '_explicitarray',
    // _STARTDIR$ - (already defined above)
    // _CWD$ - (already defined above)
    '_TOTALDROPPEDFILES': '_totaldroppedfiles',
    '_DROPPEDFILE$': '_droppedfile$',
    '_FINISHDROP': '_finishdrop',

    // ========== Hashes, encodings and other helpers ==========
    '_TOSTR$': '_xToStr',
    '_ROL': '_xRotate',
    '_ROR': '_xRotate',
    '_MIN': '_xMin',
    '_MAX': '_xMax',
    '_CLAMP': '_xClamp',
    '_ADLER32': '_xAdler32',
    '_CRC32': '_xCrc32',
    '_MD5$': '_xMd5',
    '_BASE64ENCODE$': '_xToBase64',
    '_BASE64DECODE$': '_xFromBase64',
    '_ENCODEURL$': '_xToUrl',
    '_DECODEURL$': '_xFromUrl',
    '_DEFLATE$': '_xDeflate',
    '_INFLATE$': '_xInflate',
    '_EMBEDDED$': '_xEmbedded',
    '_HSB32': '_xHsb',
    '_HSBA32': '_xHsb',
    '_HUE32': '_xHue',
    '_SATURATION32': '_xSaturation',
    '_BRIGHTNESS32': '_xBrightness',
    'MKSMBF$': '_xMksMbf',
    'MKDMBF$': '_xMkdMbf',
    'CVSMBF': '_xCvsMbf',
    'CVDMBF': '_xCvdMbf',
    '_UPTIME': '_xUptime',
    '_FREETIMER': '_xFreeTimer',
    '_FILELEN': '_xFileLength',
    '_GETATTR': '_xFileAttributes',
    '_FILEDATETIME$': '_xFileTime',
    '_READFILE$': '_xReadWholeFile',
    '_MAPUNICODE': '_xMapUnicode',
    'LPOS': '_xLpos',
    'SHELL': '_xShell',
    '_SHELLHIDE': '_xShell',
    '_COMMANDCOUNT': '_xCommandCount',
    '_ERRORLINE': '(() => _lastErrorLine)',
    '_INCLERRORLINE': '(() => 0)',
    '_INCLERRORFILE$': '(() => "")',
    '_COMPILERVERSION$': '(() => "QB64-PE v4.8.1")',
    '_COMPILEDATE$': '(() => _xCompileTime()[0])',
    '_COMPILETIME$': '(() => _xCompileTime()[1])',
    '_TITLE$': '_xTitle',
    '_LOGMINLEVEL': '(() => 2)',
    '_MESSAGEBOX': '_xMessageBox',
    '_INPUTBOX$': '_xInputBox',
    '_OPENFILEDIALOG$': '_xOpenFileDialog',
    '_SAVEFILEDIALOG$': '_xSaveFileDialog',

    // ========== Functions of the CRT ==========
    '_PIXELSIZE': '(_runtime.pixelsize || (() => 0))',
    '_DEST': '(_runtime.getDest || (() => 0))',
    '_SOURCE': '(_runtime.getSource || (() => 0))',
    '_DISPLAY': '(_runtime.getDisplay || (() => 0))',
    '_AUTODISPLAY': '(_runtime.getAutoDisplay || (() => -1))',
    '_DEFAULTCOLOR': '(_runtime.defaultcolor || (() => 7))',
    '_BACKGROUNDCOLOR': '(_runtime.backgroundcolor || (() => 0))',
    '_PALETTECOLOR': '(_runtime.getPaletteColor || (() => 0))',
    '_FONT': '(_runtime.getFont || (() => 16))',
    '_PRINTMODE': '(_runtime.getPrintMode || (() => 3))',
    '_BLEND': '(_runtime.getBlend || (() => 0))',
    '_CLEARCOLOR': '(_runtime.getClearColor || (() => -1))',
    '_FULLSCREEN': '(_runtime.getFullscreen || (() => 0))',
    '_SMOOTH': '(_runtime.getSmooth || (() => 0))',
    '_BLINK': '(_runtime.getBlink || (() => -1))',
    'SCREEN': '(_runtime.screenChar || (() => 32))',
    'PMAP': '(_runtime.pmap || ((value) => value))',
    '_SCREENX': '(_runtime.screenx || (() => 0))',
    '_SCREENY': '(_runtime.screeny || (() => 0))',
    '_WINDOWHANDLE': '(_runtime.windowhandle || (() => 1))',
    '_SCREENIMAGE': '(_runtime.screenimage || (() => -1))',
    '_SCREENICON': '(_runtime.isScreenIcon || (() => 0))',
    '_SCREENHIDE': '(_runtime.isScreenHidden || (() => 0))',
    '_WINDOWHASFOCUS': '(_runtime.windowhasfocus || (() => -1))',
    '_EXIT': '(_runtime.exitRequest || (() => 0))',
    '_CONSOLE': '(_runtime.getConsole || (() => -1))',
    '_CLIPBOARDIMAGE': '(_runtime.getClipboardImage || (() => -1))',
    '_ACCEPTFILEDROP': '(_runtime.getAcceptFileDrop || (() => 0))',
    'STICK': '(_runtime.stick || (() => 0))',
    'STRIG': '(_runtime.strig || (() => 0))',
    '_DEVICEINPUT': '(_runtime.deviceinput || (() => 0))',
    '_CINP': '(_runtime.cinp || (() => 0))',
    '_MOUSEMOVEMENTX': '(_runtime.mousemovementx || (() => 0))',
    '_MOUSEMOVEMENTY': '(_runtime.mousemovementy || (() => 0))',
    '_MOUSEHIDDEN': '(_runtime.getMouseHidden || (() => 0))',
    '_MOUSEDISABLED': '(_runtime.getMouseDisabled || (() => 0))',
    '_SNDPAUSED': '(_runtime.sndpaused || (() => 0))',
    '_SNDOPEN': '(_runtime.sndopen || (() => 0))',
    '_SNDCOPY': '(_runtime.sndcopy || (() => 0))',
    '_SNDNEW': '(_runtime.sndnew || (() => 0))',
    '_MEMSOUND': '(_runtime.memsound || (() => _memnew(0)))',
    'PLAY': '(_runtime.playCount || (() => 0))',
    '_UFONTHEIGHT': '(_runtime.ufontheight || _FONTHEIGHT)',
    '_ULINESPACING': '(_runtime.ulinespacing || _FONTHEIGHT)',
    '_UCHARPOS': '(_runtime.ucharpos || _xCharPositions)',
    '_STATUSCODE': '_xStatusCode',
    '_DESKTOPREFRESHRATE': '(_runtime.desktoprefreshrate || (() => 60))',
    '_SCALEDWIDTH': '(_runtime.scaledwidth || (() => 640))',
    '_SCALEDHEIGHT': '(_runtime.scaledheight || (() => 400))',
    '_PRINTWIDTH': '(_runtime.printwidth || ((text) => String(text).length * 8))',
    '_UPRINTWIDTH': '(_runtime.uprintwidth || ((text) => String(text).length * 8))'
});

// These wait for the person or the browser, so the program awaits them.
const ASYNC_FUNCS = new Set([
    '_CLIPBOARD$', '_DEFLATE$', '_INFLATE$', '_MESSAGEBOX', '_INPUTBOX$', '_OPENFILEDIALOG$',
    '_SAVEFILEDIALOG$', '_SELECTFOLDERDIALOG$', '_COLORCHOOSERDIALOG', 'SHELL', '_SHELLHIDE',
    '_LOADIMAGE', '_LOADFONT', '_SNDOPEN', '_FILEEXISTS', '_READFILE$', '_FILELEN', '_FILEDATETIME$', '_GETATTR', '_FULLPATH$'
]);

module.exports = {
    ASYNC_FUNCS,
    TokenType,
    INCLUDE_START,
    INCLUDE_END,
    KEYWORDS,
    BUILTIN_FUNCS
};
