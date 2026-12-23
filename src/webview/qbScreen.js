'use strict';

/**
 * The screen of a QBasic program: its pages, its images, and everything that
 * draws on them. Each surface keeps its own pixels, so POINT, GET, PCOPY and
 * _PUTIMAGE read back exactly what was drawn, as in QB64.
 *
 * The CRT shows one of the surfaces on its canvas. A program in the terminal
 * carries this module along: the compiler writes `createQbScreen.toString()`
 * into it, so the function must not use anything from outside.
 */
;(function initQbScreen(globalScope, createQbScreen) {
  if (typeof module === 'object' && module.exports) module.exports = { createQbScreen };
  if (globalScope && typeof globalScope === 'object') globalScope.QBasicScreen = { createQbScreen };
})(
  typeof globalThis !== 'undefined' ? globalThis : this,
  /**
   * @param {object} host
   * @param {(code: number) => Error} host.fail makes the error to throw
   * @param {(x: number, y: number, width: number, height: number, value: number) => void} [host.fill]
   *   a run of pixels on the visible surface got the colour `value`
   * @param {(isNow?: boolean) => void} [host.redraw] the visible surface changed as a whole
   * @param {() => void} [host.resized] another surface, or another size, is visible now
   * @param {() => void} [host.beep] the text had CHR$(7)
   * @param {() => boolean} [host.usesLatinText] characters 128 to 255 are Latin letters
   * @param {boolean} [host.hasConsole] _CONSOLE is an image of its own
   * @param {(text: string, height: number) => number[] | null} [host.glyph]
   *   the rows of a character that the fonts of the PC do not have
   */
  function createQbScreen(host) {
    // ---------------------------------------------------------------------
    // Fonts and colours of the PC
    // ---------------------------------------------------------------------
    const FONT_8 = 'AAAAAAAAAAB+gaWBvZmBfn7/2//D5/9+bP7+/nw4EAAQOHz+fDgQADh8OP7+fDh8EBA4fP58OHwAABg8PBgAAP//58PD5///' +
      'ADxmQkJmPAD/w5m9vZnD/w8HD33MzMx4PGZmZjwYfhg/Mz8wMHDw4H9jf2NjZ+bAmVo85+c8WpmA4Pj++OCAAAIOPv4+DgIA' +
      'GDx+GBh+PBhmZmZmZgBmAH/b23sbGxsAPmM4bGw4zHgAAAAAfn5+ABg8fhh+PBj/GDx+GBgYGAAYGBgYfjwYAAAYDP4MGAAA' +
      'ADBg/mAwAAAAAMDAwP4AAAAkZv9mJAAAABg8fv//AAAA//9+PBgAAAAAAAAAAAAAMHh4MDAAMABsbGwAAAAAAGxs/mz+bGwA' +
      'MHzAeAz4MAAAxswYMGbGADhsOHbczHYAYGDAAAAAAAAYMGBgYDAYAGAwGBgYMGAAAGY8/zxmAAAAMDD8MDAAAAAAAAAAMDBg' +
      'AAAA/AAAAAAAAAAAADAwAAYMGDBgwIAAfMbO3vbmfAAwcDAwMDD8AHjMDDhgzPwAeMwMOAzMeAAcPGzM/gweAPzA+AwMzHgA' +
      'OGDA+MzMeAD8zAwYMDAwAHjMzHjMzHgAeMzMfAwYcAAAMDAAADAwAAAwMAAAMDBgGDBgwGAwGAAAAPwAAPwAAGAwGAwYMGAA' +
      'eMwMGDAAMAB8xt7e3sB4ADB4zMz8zMwA/GZmfGZm/AA8ZsDAwGY8APhsZmZmbPgA/mJoeGhi/gD+Ymh4aGDwADxmwMDOZj4A' +
      'zMzM/MzMzAB4MDAwMDB4AB4MDAzMzHgA5mZseGxm5gDwYGBgYmb+AMbu/v7WxsYAxub23s7GxgA4bMbGxmw4APxmZnxgYPAA' +
      'eMzMzNx4HAD8ZmZ8bGbmAHjM4HAczHgA/LQwMDAweADMzMzMzMz8AMzMzMzMeDAAxsbG1v7uxgDGxmw4OGzGAMzMzHgwMHgA' +
      '/saMGDJm/gB4YGBgYGB4AMBgMBgMBgIAeBgYGBgYeAAQOGzGAAAAAAAAAAAAAAD/MDAYAAAAAAAAAHgMfMx2AOBgYHxmZtwA' +
      'AAB4zMDMeAAcDAx8zMx2AAAAeMz8wHgAOGxg8GBg8AAAAHbMzHwM+OBgbHZmZuYAMABwMDAweAAMAAwMDMzMeOBgZmx4bOYA' +
      'cDAwMDAweAAAAMz+/tbGAAAA+MzMzMwAAAB4zMzMeAAAANxmZnxg8AAAdszMfAweAADcdmZg8AAAAHzAeAz4ABAwfDAwNBgA' +
      'AADMzMzMdgAAAMzMzHgwAAAAxtb+/mwAAADGbDhsxgAAAMzMzHwM+AAA/JgwZPwAHDAw4DAwHAAYGBgAGBgYAOAwMBwwMOAA' +
      'dtwAAAAAAAAAEDhsxsb+AHjMwMx4GAx4AMwAzMzMfgAcAHjM/MB4AH7DPAY+Zj8AzAB4DHzMfgDgAHgMfMx+ADAweAx8zH4A' +
      'AAB4wMB4DDh+wzxmfmA8AMwAeMz8wHgA4AB4zPzAeADMAHAwMDB4AHzGOBgYGDwA4ABwMDAweADGOGzG/sbGADAwAHjM/MwA' +
      'HAD8YHhg/AAAAH8Mf8x/AD5szP7MzM4AeMwAeMzMeAAAzAB4zMx4AADgAHjMzHgAeMwAzMzMfgAA4ADMzMx+AADMAMzMfAz4' +
      'wxg8ZmY8GADMAMzMzMx4ABgYfsDAfhgYOGxk8GDm/ADMzHj8MPwwMPjMzPrGz8bHDhsYPBgY2HAcAHgMfMx+ADgAcDAwMHgA' +
      'ABwAeMzMeAAAHADMzMx+AAD4APjMzMwA/ADM7PzczAA8bGw+AH4AADhsbDgAfAAAMAAwYMDMeAAAAAD8wMAAAAAAAPwMDAAA' +
      'w8bM3jNmzA/DxszbN2/PAxgYABgYGBgAADNmzGYzAAAAzGYzZswAACKIIogiiCKIVapVqlWqVarbd9vu23fb7hgYGBgYGBgY' +
      'GBgYGPgYGBgYGPgY+BgYGDY2Njb2NjY2AAAAAP42NjYAAPgY+BgYGDY29gb2NjY2NjY2NjY2NjYAAP4G9jY2NjY29gb+AAAA' +
      'NjY2Nv4AAAAYGPgY+AAAAAAAAAD4GBgYGBgYGB8AAAAYGBgY/wAAAAAAAAD/GBgYGBgYGB8YGBgAAAAA/wAAABgYGBj/GBgY' +
      'GBgfGB8YGBg2NjY2NzY2NjY2NzA/AAAAAAA/MDc2NjY2NvcA/wAAAAAA/wD3NjY2NjY3MDc2NjYAAP8A/wAAADY29wD3NjY2' +
      'GBj/AP8AAAA2NjY2/wAAAAAA/wD/GBgYAAAAAP82NjY2NjY2PwAAABgYHxgfAAAAAAAfGB8YGBgAAAAAPzY2NjY2Njb/NjY2' +
      'GBj/GP8YGBgYGBgY+AAAAAAAAAAfGBgY//////////8AAAAA//////Dw8PDw8PDwDw8PDw8PDw//////AAAAAAAAdtzI3HYA' +
      'AHjM+Mz4wMAA/MzAwMDAAAD+bGxsbGwA/MxgMGDM/AAAAH7Y2NhwAABmZmZmfGDAAHbcGBgYGAD8MHjMzHgw/Dhsxv7GbDgA' +
      'OGzGxmxs7gAcMBh8zMx4AAAAftvbfgAABgx+29t+YMA4YMD4wGA4AHjMzMzMzMwAAPwA/AD8AAAwMPwwMAD8AGAwGDBgAPwA' +
      'GDBgMBgA/AAOGxsYGBgYGBgYGBgY2NhwMDAA/AAwMAAAdtwAdtwAADhsbDgAAAAAAAAAGBgAAAAAAAAAGAAAAA8MDAzsbDwc' +
      'eGxsbGwAAABwGDBgeAAAAAAAPDw8PAAAAAAAAAAAAAA=';
    const FONT_16 = 'AAAAAAAAAAAAAAAAAAAAAAAAfoGlgYG9mYGBfgAAAAAAAH7/2///w+f//34AAAAAAAAAAGz+/v7+fDgQAAAAAAAAAAAQOHz+' +
      'fDgQAAAAAAAAAAAYPDzn5+cYGDwAAAAAAAAAGDx+//9+GBg8AAAAAAAAAAAAABg8PBgAAAAAAAD////////nw8Pn////////' +
      'AAAAAAA8ZkJCZjwAAAAAAP//////w5m9vZnD//////8AAB4OGjJ4zMzMzHgAAAAAAAA8ZmZmZjwYfhgYAAAAAAAAPzM/MDAw' +
      'MHDw4AAAAAAAAH9jf2NjY2Nn5+bAAAAAAAAAGBjbPOc82xgYAAAAAACAwODw+P748ODAgAAAAAAAAgYOHj7+Ph4OBgIAAAAA' +
      'AAAYPH4YGBh+PBgAAAAAAAAAZmZmZmZmZgBmZgAAAAAAAH/b29t7GxsbGxsAAAAAAHzGYDhsxsZsOAzGfAAAAAAAAAAAAAAA' +
      '/v7+/gAAAAAAABg8fhgYGH48GH4AAAAAAAAYPH4YGBgYGBgYAAAAAAAAGBgYGBgYGH48GAAAAAAAAAAAABgM/gwYAAAAAAAA' +
      'AAAAAAAwYP5gMAAAAAAAAAAAAAAAAMDAwP4AAAAAAAAAAAAAAChs/mwoAAAAAAAAAAAAABA4OHx8/v4AAAAAAAAAAAD+/nx8' +
      'ODgQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAYPDw8GBgYABgYAAAAAABmZmYkAAAAAAAAAAAAAAAAAABsbP5sbGz+bGwAAAAA' +
      'GBh8xsLAfAYGhsZ8GBgAAAAAAADCxgwYMGDGhgAAAAAAADhsbDh23MzMzHYAAAAAADAwMGAAAAAAAAAAAAAAAAAADBgwMDAw' +
      'MDAYDAAAAAAAADAYDAwMDAwMGDAAAAAAAAAAAABmPP88ZgAAAAAAAAAAAAAAGBh+GBgAAAAAAAAAAAAAAAAAAAAYGBgwAAAA' +
      'AAAAAAAAAP4AAAAAAAAAAAAAAAAAAAAAAAAYGAAAAAAAAAAAAgYMGDBgwIAAAAAAAAA4bMbG1tbGxmw4AAAAAAAAGDh4GBgY' +
      'GBgYfgAAAAAAAHzGBgwYMGDAxv4AAAAAAAB8xgYGPAYGBsZ8AAAAAAAADBw8bMz+DAwMHgAAAAAAAP7AwMD8BgYGxnwAAAAA' +
      'AAA4YMDA/MbGxsZ8AAAAAAAA/sYGBgwYMDAwMAAAAAAAAHzGxsZ8xsbGxnwAAAAAAAB8xsbGfgYGBgx4AAAAAAAAAAAYGAAA' +
      'ABgYAAAAAAAAAAAAGBgAAAAYGDAAAAAAAAAABgwYMGAwGAwGAAAAAAAAAAAAfgAAfgAAAAAAAAAAAABgMBgMBgwYMGAAAAAA' +
      'AAB8xsYMGBgYABgYAAAAAAAAAHzGxt7e3tzAfAAAAAAAABA4bMbG/sbGxsYAAAAAAAD8ZmZmfGZmZmb8AAAAAAAAPGbCwMDA' +
      'wMJmPAAAAAAAAPhsZmZmZmZmbPgAAAAAAAD+ZmJoeGhgYmb+AAAAAAAA/mZiaHhoYGBg8AAAAAAAADxmwsDA3sbGZjoAAAAA' +
      'AADGxsbG/sbGxsbGAAAAAAAAPBgYGBgYGBgYPAAAAAAAAB4MDAwMDMzMzHgAAAAAAADmZmZseHhsZmbmAAAAAAAA8GBgYGBg' +
      'YGJm/gAAAAAAAMbu/v7WxsbGxsYAAAAAAADG5vb+3s7GxsbGAAAAAAAAfMbGxsbGxsbGfAAAAAAAAPxmZmZ8YGBgYPAAAAAA' +
      'AAB8xsbGxsbG1t58DA4AAAAA/GZmZnxsZmZm5gAAAAAAAHzGxmA4DAbGxnwAAAAAAAB+floYGBgYGBg8AAAAAAAAxsbGxsbG' +
      'xsbGfAAAAAAAAMbGxsbGxsZsOBAAAAAAAADGxsbG1tbW/u5sAAAAAAAAxsZsfDg4fGzGxgAAAAAAAGZmZmY8GBgYGDwAAAAA' +
      'AAD+xoYMGDBgwsb+AAAAAAAAPDAwMDAwMDAwPAAAAAAAAACAwOBwOBwOBgIAAAAAAAA8DAwMDAwMDAw8AAAAABA4bMYAAAAA' +
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAMDAYAAAAAAAAAAAAAAAAAAAAAAAAeAx8zMzMdgAAAAAAAOBgYHhsZmZmZnwAAAAA' +
      'AAAAAAB8xsDAwMZ8AAAAAAAAHAwMPGzMzMzMdgAAAAAAAAAAAHzG/sDAxnwAAAAAAAA4bGRg8GBgYGDwAAAAAAAAAAAAdszM' +
      'zMzMfAzMeAAAAOBgYGx2ZmZmZuYAAAAAAAAYGAA4GBgYGBg8AAAAAAAABgYADgYGBgYGBmZmPAAAAOBgYGZseHhsZuYAAAAA' +
      'AAA4GBgYGBgYGBg8AAAAAAAAAAAA7P7W1tbWxgAAAAAAAAAAANxmZmZmZmYAAAAAAAAAAAB8xsbGxsZ8AAAAAAAAAAAA3GZm' +
      'ZmZmfGBg8AAAAAAAAHbMzMzMzHwMDB4AAAAAAADcdmZgYGDwAAAAAAAAAAAAfMZgOAzGfAAAAAAAABAwMPwwMDAwNhwAAAAA' +
      'AAAAAADMzMzMzMx2AAAAAAAAAAAAZmZmZmY8GAAAAAAAAAAAAMbG1tbW/mwAAAAAAAAAAADGbDg4OGzGAAAAAAAAAAAAxsbG' +
      'xsbGfgYM+AAAAAAAAP7MGDBgxv4AAAAAAAAOGBgYcBgYGBgOAAAAAAAAGBgYGAAYGBgYGAAAAAAAAHAYGBgOGBgYGHAAAAAA' +
      'AAB23AAAAAAAAAAAAAAAAAAAAAAQOGzGxsb+AAAAAAAAADxmwsDAwMJmPAwGfAAAAADMAADMzMzMzMx2AAAAAAAMGDAAfMb+' +
      'wMDGfAAAAAAAEDhsAHgMfMzMzHYAAAAAAADMAAB4DHzMzMx2AAAAAABgMBgAeAx8zMzMdgAAAAAAOGw4AHgMfMzMzHYAAAAA' +
      'AAAAADxmYGBmPAwGPAAAAAAQOGwAfMb+wMDGfAAAAAAAAMYAAHzG/sDAxnwAAAAAAGAwGAB8xv7AwMZ8AAAAAAAAZgAAOBgY' +
      'GBgYPAAAAAAAGDxmADgYGBgYGDwAAAAAAGAwGAA4GBgYGBg8AAAAAADGABA4bMbG/sbGxgAAAAA4bDgAOGzGxv7GxsYAAAAA' +
      'GDBgAP5mYHxgYGb+AAAAAAAAAAAAzHY2ftjYbgAAAAAAAD5szMz+zMzMzM4AAAAAABA4bAB8xsbGxsZ8AAAAAAAAxgAAfMbG' +
      'xsbGfAAAAAAAYDAYAHzGxsbGxnwAAAAAADB4zADMzMzMzMx2AAAAAABgMBgAzMzMzMzMdgAAAAAAAMYAAMbGxsbGxn4GDHgA' +
      'AMYAfMbGxsbGxsZ8AAAAAADGAMbGxsbGxsbGfAAAAAAAGBg8ZmBgYGY8GBgAAAAAADhsZGDwYGBgYOb8AAAAAAAAZmY8GH4Y' +
      'fhgYGAAAAAAA+MzM+MTM3szMzMYAAAAAAA4bGBgYfhgYGBgY2HAAAAAYMGAAeAx8zMzMdgAAAAAADBgwADgYGBgYGDwAAAAA' +
      'ABgwYAB8xsbGxsZ8AAAAAAAYMGAAzMzMzMzMdgAAAAAAAHbcANxmZmZmZmYAAAAAdtwAxub2/t7OxsbGAAAAAAA8bGw+AH4A' +
      'AAAAAAAAAAAAOGxsOAB8AAAAAAAAAAAAAAAwMAAwMGDAxsZ8AAAAAAAAAAAAAP7AwMDAAAAAAAAAAAAAAAD+BgYGBgAAAAAA' +
      'AMDAwsbMGDBg3IYMGD4AAADAwMLGzBgwZs6ePgYGAAAAABgYABgYGDw8PBgAAAAAAAAAAAA2bNhsNgAAAAAAAAAAAAAA2Gw2' +
      'bNgAAAAAAAARRBFEEUQRRBFEEUQRRBFEVapVqlWqVapVqlWqVapVqt133Xfdd9133Xfdd9133XcYGBgYGBgYGBgYGBgYGBgY' +
      'GBgYGBgYGPgYGBgYGBgYGBgYGBgY+Bj4GBgYGBgYGBg2NjY2NjY29jY2NjY2NjY2AAAAAAAAAP42NjY2NjY2NgAAAAAA+Bj4' +
      'GBgYGBgYGBg2NjY2NvYG9jY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NgAAAAAA/gb2NjY2NjY2NjY2NjY2NvYG/gAAAAAAAAAA' +
      'NjY2NjY2Nv4AAAAAAAAAABgYGBgY+Bj4AAAAAAAAAAAAAAAAAAAA+BgYGBgYGBgYGBgYGBgYGB8AAAAAAAAAABgYGBgYGBj/' +
      'AAAAAAAAAAAAAAAAAAAA/xgYGBgYGBgYGBgYGBgYGB8YGBgYGBgYGAAAAAAAAAD/AAAAAAAAAAAYGBgYGBgY/xgYGBgYGBgY' +
      'GBgYGBgfGB8YGBgYGBgYGDY2NjY2NjY3NjY2NjY2NjY2NjY2NjcwPwAAAAAAAAAAAAAAAAA/MDc2NjY2NjY2NjY2NjY29wD/' +
      'AAAAAAAAAAAAAAAAAP8A9zY2NjY2NjY2NjY2NjY3MDc2NjY2NjY2NgAAAAAA/wD/AAAAAAAAAAA2NjY2NvcA9zY2NjY2NjY2' +
      'GBgYGBj/AP8AAAAAAAAAADY2NjY2Njb/AAAAAAAAAAAAAAAAAP8A/xgYGBgYGBgYAAAAAAAAAP82NjY2NjY2NjY2NjY2NjY/' +
      'AAAAAAAAAAAYGBgYGB8YHwAAAAAAAAAAAAAAAAAfGB8YGBgYGBgYGAAAAAAAAAA/NjY2NjY2NjY2NjY2NjY2/zY2NjY2NjY2' +
      'GBgYGBj/GP8YGBgYGBgYGBgYGBgYGBj4AAAAAAAAAAAAAAAAAAAAHxgYGBgYGBgY/////////////////////wAAAAAAAAD/' +
      '///////////w8PDw8PDw8PDw8PDw8PDwDw8PDw8PDw8PDw8PDw8PD/////////8AAAAAAAAAAAAAAAAAAHbc2NjY3HYAAAAA' +
      'AAB4zMzM2MzGxsbMAAAAAAAA/sbGwMDAwMDAwAAAAAAAAAAA/mxsbGxsbGwAAAAAAAAA/sZgMBgwYMb+AAAAAAAAAAAAftjY' +
      '2NjYcAAAAAAAAAAAZmZmZmZ8YGDAAAAAAAAAAHbcGBgYGBgYAAAAAAAAAH4YPGZmZjwYfgAAAAAAAAA4bMbG/sbGbDgAAAAA' +
      'AAA4bMbGxmxsbGzuAAAAAAAAHjAYDD5mZmZmPAAAAAAAAAAAAH7b29t+AAAAAAAAAAAAAwZ+29vzfmDAAAAAAAAAHDBgYHxg' +
      'YGAwHAAAAAAAAAB8xsbGxsbGxsYAAAAAAAAAAP4AAP4AAP4AAAAAAAAAAAAYGH4YGAAA/wAAAAAAAAAwGAwGDBgwAH4AAAAA' +
      'AAAADBgwYDAYDAB+AAAAAAAADhsbGBgYGBgYGBgYGBgYGBgYGBgYGNjY2HAAAAAAAAAAABgYAH4AGBgAAAAAAAAAAAAAdtwA' +
      'dtwAAAAAAAAAOGxsOAAAAAAAAAAAAAAAAAAAAAAAABgYAAAAAAAAAAAAAAAAAAAAGAAAAAAAAAAADwwMDAwM7GxsPBwAAAAA' +
      'ANhsbGxsbAAAAAAAAAAAAABw2DBgyPgAAAAAAAAAAAAAAAAAfHx8fHx8fAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
    const VGA_COLORS = 'AAAAAACqAKoAAKqqqgAAqgCqqlUAqqqqVVVVVVX/Vf9VVf///1VV/1X///9V////AAAAFBQUICAgLS0tOTk5RUVFUVFRYWFh' +
      'cXFxgoKCkpKSoqKitra2ysrK4+Pj////AAD/QQD/fQD/vgD//wD//wC+/wB9/wBB/wAA/0EA/30A/74A//8Avv8Aff8AQf8A' +
      'AP8AAP9BAP99AP++AP//AL7/AH3/AEH/fX3/nn3/vn3/333//33//33f/32+/32e/319/559/759/999//993/99vv99nv99' +
      'ff99ff+eff++ff/fff//fd//fb7/fZ7/trb/xrb/27b/67b//7b//7br/7bb/7bG/7a2/8a2/9u2/+u2//+26/+22/+2xv+2' +
      'tv+2tv/Gtv/btv/rtv//tuv/ttv/tsb/AABxHABxOQBxVQBxcQBxcQBVcQA5cQAccQAAcRwAcTkAcVUAcXEAVXEAOXEAHHEA' +
      'AHEAAHEcAHE5AHFVAHFxAFVxADlxABxxOTlxRTlxVTlxYTlxcTlxcTlhcTlVcTlFcTk5cUU5cVU5cWE5cXE5YXE5VXE5RXE5' +
      'OXE5OXFFOXFVOXFhOXFxOWFxOVVxOUVxUVFxWVFxYVFxaVFxcVFxcVFpcVFhcVFZcVFRcVlRcWFRcWlRcXFRaXFRYXFRWXFR' +
      'UXFRUXFZUXFhUXFpUXFxUWlxUWFxUVlxAABBEABBIABBMQBBQQBBQQAxQQAgQQAQQQAAQRAAQSAAQTEAQUEAMUEAIEEAEEEA' +
      'AEEAAEEQAEEgAEExAEFBADFBACBBABBBICBBKCBBMSBBOSBBQSBBQSA5QSAxQSAoQSAgQSggQTEgQTkgQUEgOUEgMUEgKEEg' +
      'IEEgIEEoIEExIEE5IEFBIDlBIDFBIChBLS1BMS1BNS1BPS1BQS1BQS09QS01QS0xQS0tQTEtQTUtQT0tQUEtPUEtNUEtMUEt' +
      'LUEtLUExLUE1LUE9LUFBLT1BLTVBLTFBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    /** What colours 0 to 63 of PALETTE look like in SCREEN 9. */
    const EGA_COLORS = Array.from({ length: 64 }, (_, code) => {
      const level = (high, low) => ((code >> high) & 1) * 0xaa + ((code >> low) & 1) * 0x55;
      return (level(2, 5) << 16) | (level(1, 4) << 8) | level(0, 3);
    });

    function decodeBase64(text) {
      const binary = atob(text);
      return Uint8Array.from(binary, (char) => char.charCodeAt(0));
    }
    const font8 = decodeBase64(FONT_8);
    const font16 = decodeBase64(FONT_16);
    const vgaBytes = decodeBase64(VGA_COLORS);
    const vgaColors = Uint32Array.from(
      { length: 256 },
      (_, i) => (vgaBytes[i * 3] << 16) | (vgaBytes[i * 3 + 1] << 8) | vgaBytes[i * 3 + 2],
    );

    // ---------------------------------------------------------------------
    // Surfaces
    // ---------------------------------------------------------------------
    /** mode: [width, height, bits per pixel, font, colour, shape of a pixel] */
    const MODES = {
      1: [320, 200, 2, 8, 3, 5 / 6],
      2: [640, 200, 1, 8, 1, 5 / 12],
      7: [320, 200, 4, 8, 15, 5 / 6],
      8: [640, 200, 4, 8, 15, 5 / 12],
      9: [640, 350, 4, 14, 15, 35 / 48],
      10: [640, 350, 2, 14, 3, 35 / 48],
      11: [640, 480, 1, 16, 1, 1],
      12: [640, 480, 4, 16, 15, 1],
      13: [320, 200, 8, 8, 15, 5 / 6],
      256: [0, 0, 8, 16, 15, 1],
      32: [0, 0, 32, 16, 0xffffffff, 1],
    };
    const MAX_PIXELS = 1 << 28;
    const NO_COLOR = -1;

    const images = new Map();
    let nextHandle = -11;
    let pages = [];
    let target; // _DEST
    let origin; // _SOURCE
    let shown; // the surface on the monitor
    let keepScreenImage = false;
    let autoDisplay = true;
    let controlChars = true;
    const fonts = new Map();
    let nextFont = 32;
    const unicodeOf = new Map(); // _MAPUNICODE

    // The handle of _CONSOLE where the console is a window of its own.
    const CONSOLE = -10;
    const fail = (code = 5) => {
      throw host.fail(code);
    };

    function fontSize(font) {
      const custom = fonts.get(font);
      if (custom) return { width: custom.width, height: custom.height };
      const height = font & ~1;
      return { width: font & 1 ? 16 : 8, height };
    }

    function defaultPalette(mode) {
      const palette = Uint32Array.from(vgaColors);
      if (mode === 1) palette.set([0, vgaColors[3], vgaColors[5], vgaColors[7]]);
      if (mode === 2 || mode === 11) palette[1] = vgaColors[15];
      if (mode === 10) palette.set([0, 0xaaaaaa, 0xffffff, 0xffffff]);
      return palette;
    }

    function createSurface(width, height, mode) {
      const isText = mode === 0;
      const [, , bits, font, color] = isText ? [0, 0, 4, 16, 7] : MODES[mode];
      const is32 = bits === 32;
      const surface = {
        width,
        height,
        mode,
        isText,
        is32,
        mask: is32 ? 0xffffffff : 2 ** bits - 1,
        bits,
        // One number per pixel: a palette index, or a 32-bit colour.
        pixels: isText ? null : new Uint32Array(width * height),
        chars: isText ? new Uint32Array(width * height).fill(32) : null,
        attributes: isText ? new Uint8Array(width * height).fill(7) : null,
        palette: is32 ? null : defaultPalette(mode),
        font,
        fg: color,
        bg: is32 ? 0xff000000 : 0,
        drawColor: color,
        col: 1,
        row: 1,
        top: 1,
        bottom: 1,
        isHolding: false,
        printMode: 3,
        isBlending: true,
        clearColor: NO_COLOR,
        angle: 0,
        scale: 1,
        x: width / 2,
        y: height / 2,
        // 0: whole surface, 1: VIEW, 2: WINDOW
        clip: 0,
        view: { x1: 0, y1: 0, x2: width - 1, y2: height - 1, dx: 0, dy: 0 },
        window: { x1: 0, y1: 0, x2: width - 1, y2: height - 1 },
        scaling: { x: 1, y: 1, dx: 0, dy: 0 },
        // How COLOR looks for a text surface with colours that are no index.
        directColors: null,
      };
      resetTextRows(surface);
      return surface;
    }

    const textRows = (surface) =>
      surface.isText ? surface.height : Math.floor(surface.height / fontSize(surface.font).height);
    const textColumns = (surface) =>
      surface.isText ? surface.width : Math.floor(surface.width / (fontSize(surface.font).width || 1));

    /** The last row stays out of what scrolls until VIEW PRINT says otherwise. */
    function resetTextRows(surface) {
      surface.top = 1;
      surface.bottom = Math.max(1, textRows(surface) - 1);
    }

    function defaultColors(surface) {
      const color = surface.isText ? 7 : MODES[surface.mode][4];
      surface.fg = color;
      surface.drawColor = color;
      surface.bg = surface.is32 ? 0xff000000 : 0;
      surface.directColors = null;
    }

    const toInt = (value) => {
      const number = Number(value);
      if (!Number.isFinite(number)) return 0;
      const rounded = Math.round(number);
      return Math.abs(number % 1) === 0.5 && rounded % 2 !== 0 ? rounded - 1 : rounded;
    };

    function pageSurface(number) {
      if (number >= 256) fail();
      if (!pages[number]) {
        const { width, height, mode, font } = pages[0];
        pages[number] = createSurface(width, height, mode);
        pages[number].font = font;
        resetTextRows(pages[number]);
      }
      return pages[number];
    }

    /** The surface of a handle; pages are 0 and up. */
    function surfaceOf(handle, fallback = target) {
      if (handle === undefined) return fallback;
      const number = toInt(handle);
      if (number >= 0) return pageSurface(number);
      return images.get(number) || fail(258);
    }

    function handleOf(surface) {
      for (const [handle, image] of images) if (image === surface) return handle;
      return Math.max(0, pages.indexOf(surface));
    }

    // ---------------------------------------------------------------------
    // Telling the host what changed
    // ---------------------------------------------------------------------
    const isVisible = (surface) => surface === shown && autoDisplay;

    function touch(surface) {
      if (isVisible(surface)) host.redraw?.();
    }

    function show(surface) {
      if (surface === shown) return;
      shown = surface;
      host.resized?.();
    }

    // ---------------------------------------------------------------------
    // Pixels
    // ---------------------------------------------------------------------
    /** Lays a see-through colour over another one, with the rounding of QB64. */
    function blend(under, color) {
      const alpha = color >>> 24;
      if (alpha === 255) return color;
      if (alpha === 0) return under;
      const underAlpha = under >>> 24;
      const resultAlpha = Math.round(255 - ((255 - alpha) * (255 - underAlpha)) / 255);
      if (alpha === 128 || alpha === 127) {
        return ((resultAlpha << 24) | (((under & 0xfefefe) + (color & 0xfefefe)) >>> 1)) >>> 0;
      }
      const mix = (shift) =>
        Math.round((((color >>> shift) & 255) * alpha + ((under >>> shift) & 255) * (255 - alpha)) / 255);
      return ((resultAlpha << 24) | (mix(16) << 16) | (mix(8) << 8) | mix(0)) >>> 0;
    }

    /**
     * A colour argument for this surface. The CRT also takes the colours of _RGB32
     * on a surface with a palette; they are kept as they are.
     */
    function inkFor(surface, color) {
      const number = Number(color);
      if (!Number.isFinite(number)) return 0;
      const ink = toInt(number) >>> 0;
      return surface.is32 || ink > 0xffffff ? ink : ink & surface.mask;
    }

    /** Colours a run of pixels that lies inside the surface. */
    function fillRun(surface, x, y, length, ink) {
      const { pixels, width } = surface;
      let start = y * width + x;
      const end = start + length;
      if (!surface.is32 || !surface.isBlending || ink >>> 24 === 255) {
        pixels.fill(ink, start, end);
        if (isVisible(surface)) host.fill?.(x, y, length, 1, ink);
        return;
      }
      if (ink >>> 24 === 0) return;
      let under = pixels[start];
      let mixed = blend(under, ink);
      let runStart = start;
      const report = () => {
        if (isVisible(surface)) host.fill?.(runStart - y * width, y, start - runStart, 1, mixed);
      };
      for (; start < end; start++) {
        if (pixels[start] !== under) {
          report();
          runStart = start;
          under = pixels[start];
          mixed = blend(under, ink);
        }
        pixels[start] = mixed;
      }
      report();
    }

    /** Fills a box, cut to `area`. */
    function fillBox(surface, x1, y1, x2, y2, ink, area = surface.view) {
      const left = Math.max(Math.min(x1, x2), area.x1);
      const right = Math.min(Math.max(x1, x2), area.x2);
      const top = Math.max(Math.min(y1, y2), area.y1);
      const bottom = Math.min(Math.max(y1, y2), area.y2);
      if (left > right) return;
      const isSolid = !surface.is32 || !surface.isBlending || ink >>> 24 === 255;
      if (!isSolid) {
        for (let y = top; y <= bottom; y++) fillRun(surface, left, y, right - left + 1, ink);
        return;
      }
      for (let y = top; y <= bottom; y++) {
        surface.pixels.fill(ink, y * surface.width + left, y * surface.width + right + 1);
      }
      if (top <= bottom && isVisible(surface)) {
        host.fill?.(left, top, right - left + 1, bottom - top + 1, ink);
      }
    }

    function plot(surface, x, y, ink) {
      const { view } = surface;
      if (x < view.x1 || x > view.x2 || y < view.y1 || y > view.y2) return;
      fillRun(surface, x, y, 1, ink);
    }

    const single = Math.fround;

    /**
     * The pixel, not rounded, that a point of the program lies on.
     * @returns {[number, number]}
     */
    function toPixel(surface, x, y) {
      const { clip, scaling, view } = surface;
      if (clip === 2) {
        return [
          single(single(x) * scaling.x + scaling.dx) + view.dx,
          single(single(y) * scaling.y + scaling.dy) + view.dy,
        ];
      }
      return [single(x) + view.dx, single(y) + view.dy];
    }

    /** @returns {[number, number]} */
    function toWholePixel(surface, x, y) {
      const { view } = surface;
      const [left, top] = toPixel(surface, x, y);
      return [toInt(left - view.dx) + view.dx, toInt(top - view.dy) + view.dy];
    }

    function moveTo(surface, x, y, isStep) {
      surface.x = single(isStep ? surface.x + single(x) : x);
      surface.y = single(isStep ? surface.y + single(y) : y);
    }

    function needGraphics(surface = target) {
      if (surface.isText) fail();
      return surface;
    }

    function takeDrawColor(surface, color) {
      const ink = color === undefined ? surface.fg : inkFor(surface, color);
      surface.drawColor = ink;
      return ink;
    }

    /** A line between two pixels. `style` tells which of 16 pixels are drawn. */
    function drawLine(surface, x1, y1, x2, y2, ink, style = 0xffff) {
      const { view } = surface;
      const isWide = Math.abs(x2 - x1) > Math.abs(y2 - y1);
      const length = isWide ? Math.abs(x2 - x1) : Math.abs(y2 - y1);
      const slope = length === 0 ? 0 : single((isWide ? y2 - y1 : x2 - x1) / length);
      const [major, minor, majorEnd] = isWide ? [x1, y1, x2] : [y1, x1, y2];
      const direction = majorEnd >= major ? 1 : -1;
      const [low, high] = isWide ? [view.x1, view.x2] : [view.y1, view.y2];
      // Only the steps on which the line is on the surface.
      const first = Math.max(0, direction > 0 ? low - major : major - high);
      const last = Math.min(length, direction > 0 ? high - major : major - low);
      if (first > last) return;

      let position = first === 0 ? minor : single(minor + slope * first);
      let runStart = 0;
      let runLength = 0;
      let runY = 0;
      const flush = () => {
        if (runLength > 0) fillRun(surface, runStart, runY, runLength, ink);
        runLength = 0;
      };
      for (let step = first; step <= last; step++) {
        const other = position < 0 ? Math.trunc(position - 0.5) : Math.trunc(position + 0.5);
        position = single(position + slope);
        if (((style >> (15 - (step & 15))) & 1) === 0) continue;
        const x = isWide ? major + direction * step : other;
        const y = isWide ? other : major + direction * step;
        if (x < view.x1 || x > view.x2 || y < view.y1 || y > view.y2) continue;
        if (runLength > 0 && y === runY && (x === runStart + runLength || x === runStart - 1)) {
          runStart = Math.min(runStart, x);
          runLength++;
        } else {
          flush();
          runStart = x;
          runY = y;
          runLength = 1;
        }
      }
      flush();
    }

    // ---------------------------------------------------------------------
    // PSET, LINE, CIRCLE, PAINT, DRAW
    // ---------------------------------------------------------------------
    function pset(x, y, color, isStep) {
      const surface = needGraphics();
      moveTo(surface, x, y, isStep);
      const ink = takeDrawColor(surface, color);
      plot(surface, ...toWholePixel(surface, surface.x, surface.y), ink);
    }

    function preset(x, y, color, isStep) {
      pset(x, y, color === undefined ? target.bg : color, isStep);
    }

    function point(x, y) {
      if (y === undefined) {
        const surface = needGraphics();
        const { clip, scaling } = surface;
        const which = toInt(x);
        if (which < 0 || which > 3) fail();
        if (which === 2) return single(surface.x);
        if (which === 3) return single(surface.y);
        if (clip !== 2) return toInt(which === 0 ? surface.x : surface.y);
        return which === 0
          ? toInt(surface.x * scaling.x + scaling.dx)
          : toInt(surface.y * scaling.y + scaling.dy);
      }
      const surface = needGraphics(origin);
      const [left, top] = toWholePixel(surface, x, y);
      const { view } = surface;
      if (left < view.x1 || left > view.x2 || top < view.y1 || top > view.y2) return -1;
      return surface.pixels[top * surface.width + left];
    }

    function line(x1, y1, x2, y2, color, isBox, isFilled, isStep1, isStep2, style) {
      const surface = needGraphics();
      if (x1 === null || x1 === undefined) {
        x1 = surface.x;
        y1 = surface.y;
      } else {
        moveTo(surface, x1, y1, isStep1);
        x1 = surface.x;
        y1 = surface.y;
      }
      moveTo(surface, x2, y2, isStep2);
      const ink = takeDrawColor(surface, color);
      const [left, top] = toWholePixel(surface, x1, y1);
      const [right, bottom] = toWholePixel(surface, surface.x, surface.y);
      if (isFilled) {
        fillBox(surface, left, top, right, bottom, ink);
        return;
      }
      const pattern = style === undefined ? 0xffff : toInt(style) & 0xffff;
      if (!isBox) {
        drawLine(surface, left, top, right, bottom, ink, pattern);
        return;
      }
      drawLine(surface, left, top, right, top, ink, pattern);
      drawLine(surface, right, top, right, bottom, ink, pattern);
      drawLine(surface, right, bottom, left, bottom, ink, pattern);
      drawLine(surface, left, bottom, left, top, ink, pattern);
    }

    function circle(x, y, radius, color, isStep, start, end, aspect) {
      const surface = needGraphics();
      const FULL = 2 * Math.PI;
      let from = start === undefined ? 0 : Number(start);
      let to = end === undefined ? FULL : Number(end);
      // A negative angle also draws the line to the centre.
      let isFromJoined = from < 0;
      let isToJoined = to < 0;
      from = Math.abs(from);
      to = Math.abs(to);
      if (from > FULL || to > FULL) fail();
      const isInverted = to < from;
      if (isInverted) {
        [from, to] = [to, from];
        [isFromJoined, isToJoined] = [isToJoined, isFromJoined];
      }

      moveTo(surface, x, y, isStep);
      const { clip, scaling, view } = surface;
      const isScaled = clip === 2;
      const centerX = (isScaled ? surface.x * scaling.x + scaling.dx : surface.x) + view.dx;
      const centerY = (isScaled ? surface.y * scaling.y + scaling.dy : surface.y) + view.dy;
      const size = Math.abs(Number(radius) * (isScaled ? scaling.x : 1));
      const left = Math.trunc(centerX < 0 ? centerX - 0.5 : centerX + 0.5);
      const top = Math.trunc(centerY < 0 ? centerY - 0.5 : centerY + 0.5);

      const ratio = aspect === undefined ? MODES[surface.mode][5] : Number(aspect);
      let spanX = size;
      let spanY = size;
      if (ratio >= 0 && ratio < 1) spanY *= ratio;
      if (ratio > 1) spanX /= ratio;
      if (ratio < 0 && ratio > -1) spanY *= 1 + ratio;
      if (
        centerX + spanX + 0.5 < view.x1 ||
        centerY + spanY + 0.5 < view.y1 ||
        centerX - spanX - 0.5 > view.x2 ||
        centerY - spanY - 0.5 > view.y2
      ) {
        return;
      }

      const ink = takeDrawColor(surface, color);
      /** @returns {[number, number]} */
      const offset = (cos, sin) => [Math.trunc(cos * spanX + 0.5), Math.trunc(sin * spanY - 0.5)];
      const joinCenter = (angle) => {
        const [dx, dy] = offset(Math.cos(angle), Math.sin(angle));
        drawLine(surface, left, top, left + dx, top - dy, ink);
      };
      const isDrawn = (angle) =>
        isInverted ? angle <= from || angle >= to : angle >= from && angle <= to;
      const plotQuarters = ([dx, dy], angle) => {
        if (isDrawn(angle)) plot(surface, left + dx, top + dy, ink);
        if (isDrawn(Math.PI - angle)) plot(surface, left - dx, top + dy, ink);
        if (isDrawn(Math.PI + angle)) plot(surface, left - dx, top - dy, ink);
        if (isDrawn(FULL - angle)) plot(surface, left + dx, top - dy, ink);
      };

      if (isFromJoined) joinCenter(from);
      // One quarter of the circle; the others are its mirror images.
      const steps = Math.trunc((FULL * size) / 4 + 0.5);
      const turn = Math.PI / 2 / steps;
      const sin = Math.sin(turn);
      const cos = Math.cos(turn);
      let px = 1;
      let py = 0;
      let checked = offset(px, py);
      let plotted = checked;
      plotQuarters(checked, 0);
      for (let step = 1; step <= steps; step++) {
        [px, py] = [px * cos + py * sin, py * cos - px * sin];
        const next = offset(px, py);
        if (Math.abs(next[0] - plotted[0]) >= 2 || Math.abs(next[1] - plotted[1]) >= 2) {
          plotQuarters(checked, turn * step);
          plotted = checked;
        }
        checked = next;
      }
      plotQuarters(checked, turn * steps);
      if (isToJoined) joinCenter(to);
    }

    /** The colour of each pixel of a PAINT tile, given as text. */
    function readTile(surface, text) {
      const bytes = Array.from(String(text), (char) => char.charCodeAt(0) & 255);
      if (bytes.length === 0) fail();
      const planes = surface.mode === 13 || surface.mode === 256 ? 8 : surface.bits;
      if (planes === 8) return { width: 8, height: Math.max(1, bytes.length >> 3), at: (x, y) => bytes[y * 8 + x] ?? 0 };
      if (planes === 2) {
        return { width: 4, height: bytes.length, at: (x, y) => (bytes[y] >> (6 - x * 2)) & 3 };
      }
      if (planes === 1) return { width: 8, height: bytes.length, at: (x, y) => (bytes[y] >> (7 - x)) & 1 };
      return {
        width: 8,
        height: Math.max(1, Math.ceil(bytes.length / 4)),
        at(x, y) {
          let color = 0;
          for (let plane = 0; plane < 4; plane++) {
            color |= (((bytes[y * 4 + plane] ?? 0) >> (7 - x)) & 1) << plane;
          }
          return color;
        },
      };
    }

    function paint(x, y, fill, border, isStep) {
      const surface = needGraphics();
      const tile = typeof fill === 'string' ? readTile(surface, fill) : null;
      const ink = tile || fill === undefined ? surface.fg : inkFor(surface, fill);
      const edge = border === undefined ? ink : inkFor(surface, border);
      moveTo(surface, x, y, isStep);
      const { pixels, width, view } = surface;
      const [startX, startY] = toWholePixel(surface, surface.x, surface.y);
      if (startX < view.x1 || startX > view.x2 || startY < view.y1 || startY > view.y2) return;
      if (pixels[startY * width + startX] === edge) return;

      const done = new Uint8Array(pixels.length);
      const isOpen = (index) => done[index] === 0 && pixels[index] !== edge;
      const runs = [];
      const waiting = [startX, startY];
      while (waiting.length > 0) {
        const row = waiting.pop();
        const seed = waiting.pop();
        const base = row * width;
        if (!isOpen(base + seed)) continue;
        let left = seed;
        let right = seed;
        while (left > view.x1 && isOpen(base + left - 1)) left--;
        while (right < view.x2 && isOpen(base + right + 1)) right++;
        done.fill(1, base + left, base + right + 1);
        runs.push([left, right, row]);
        for (const next of [row - 1, row + 1]) {
          if (next < view.y1 || next > view.y2) continue;
          let isInside = false;
          for (let column = left; column <= right; column++) {
            const isNew = isOpen(next * width + column);
            if (isNew && !isInside) waiting.push(column, next);
            isInside = isNew;
          }
        }
      }
      for (const [left, right, row] of runs) {
        if (!tile) {
          fillRun(surface, left, row, right - left + 1, ink);
          continue;
        }
        const tileRow = row % tile.height;
        for (let column = left; column <= right; column++) {
          fillRun(surface, column, row, 1, tile.at(column % tile.width, tileRow));
        }
      }
    }

    function draw(commands) {
      const surface = needGraphics();
      const text = String(commands).toUpperCase();
      const { clip, scaling, view } = surface;
      const wide = surface.mode <= 13 ? 1 / MODES[surface.mode][5] : 1;
      const isScaled = clip === 2;
      let x = (isScaled ? surface.x * scaling.x + scaling.dx : surface.x) + view.dx;
      let y = (isScaled ? surface.y * scaling.y + scaling.dy : surface.y) + view.dy;
      /** @returns {[number, number]} */
      const toProgram = () => [
        isScaled ? (x - view.dx - scaling.dx) / scaling.x : x - view.dx,
        isScaled ? (y - view.dy - scaling.dy) / scaling.y : y - view.dy,
      ];
      let index = 0;
      let isMoveOnly = false;
      let isReturning = false;

      const skipSpaces = () => {
        while (text[index] === ' ' || text[index] === '\t') index++;
      };
      /** The number at this place, or undefined. */
      const readNumber = () => {
        const [match, signs, digits] = /^([\s+-]*)([\d\s]*(?:\.[\d\s]*)?)/.exec(text.slice(index));
        const number = digits.replace(/\s/g, '');
        if (number === '' || number === '.') {
          if (signs.trim() !== '') fail();
          skipSpaces();
          return undefined;
        }
        index += match.length;
        const minus = signs.replace(/[^-]/g, '').length % 2 === 1;
        return minus ? -Number(number) : Number(number);
      };
      const needNumber = () => readNumber() ?? fail();
      const needComma = () => {
        if (text[index] !== ',') fail();
        index++;
      };
      /** Turns a step on the screen by the angle of A and TA. */
      /** @returns {[number, number]} */
      const rotate = (dx, dy) => {
        const angle = (surface.angle * Math.PI) / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        return [dx * cos + dy * sin, dy * cos - dx * sin];
      };
      // Across the screen a unit is as long as down the screen.
      const across = 1 / wide;
      const move = (toX, toY) => {
        if (!isMoveOnly) {
          drawLine(surface, toInt(x), toInt(y), toInt(toX), toInt(toY), surface.drawColor);
        }
        if (!isReturning) [x, y] = [toX, toY];
        isMoveOnly = false;
        isReturning = false;
      };
      const DIRECTIONS = {
        U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0], E: [1, -1], F: [1, 1], G: [-1, 1], H: [-1, -1],
      };

      while (index < text.length) {
        const command = text[index++];
        if (command === ' ' || command === '\t' || command === ';') continue;
        if (DIRECTIONS[command]) {
          const [right, down] = DIRECTIONS[command];
          const length = (readNumber() ?? 1) * surface.scale;
          const [dx, dy] = rotate(right * across, down);
          move(x + dx * length * wide, y + dy * length);
        } else if (command === 'B') {
          isMoveOnly = true;
        } else if (command === 'N') {
          isReturning = true;
        } else if (command === 'M') {
          skipSpaces();
          const isRelative = text[index] === '+' || text[index] === '-';
          let toX = needNumber();
          needComma();
          let toY = needNumber();
          if (isRelative) {
            const [hx, hy] = rotate(across, 0);
            const [vx, vy] = rotate(0, -1);
            const dx = toX * wide * hx - toY * wide * vx;
            const dy = toX * hy - toY * vy;
            toX = x + dx * surface.scale;
            toY = y + dy * surface.scale;
          }
          move(toX, toY);
        } else if (command === 'C') {
          surface.drawColor = inkFor(surface, needNumber());
        } else if (command === 'S') {
          const scale = needNumber();
          if (scale < 0) fail();
          surface.scale = scale / 4;
        } else if (command === 'A') {
          const turns = needNumber();
          if (![0, 1, 2, 3].includes(turns)) fail();
          surface.angle = turns * 90;
        } else if (command === 'T') {
          skipSpaces();
          if (text[index++] !== 'A') fail();
          surface.angle = needNumber();
        } else if (command === 'P') {
          const fill = needNumber();
          needComma();
          const border = needNumber();
          paint(...toProgram(), fill, border);
          surface.drawColor = inkFor(surface, fill);
        } else {
          fail();
        }
      }
      [surface.x, surface.y] = toProgram();
    }

    // ---------------------------------------------------------------------
    // VIEW, WINDOW, CLS
    // ---------------------------------------------------------------------
    const isWholeView = ({ view, width, height }) =>
      view.x1 === 0 && view.y1 === 0 && view.x2 === width - 1 && view.y2 === height - 1 &&
      view.dx === 0 && view.dy === 0;

    /** Works out how points of the program are laid over the viewport. */
    function updateScaling(surface) {
      const { window, view, scaling } = surface;
      scaling.x = single((view.x2 - view.x1) / (window.x2 - window.x1));
      scaling.y = single((view.y2 - view.y1) / (window.y2 - window.y1));
      scaling.dx = single(-window.x1 * scaling.x);
      scaling.dy = single(-window.y1 * scaling.y);
    }

    function view(x1, y1, x2, y2, fill, border, isScreen) {
      const surface = needGraphics();
      const { width, height } = surface;
      surface.angle = 0;
      surface.scale = 1;
      if (x1 === undefined) {
        surface.view = { x1: 0, y1: 0, x2: width - 1, y2: height - 1, dx: 0, dy: 0 };
        if (surface.clip === 1) surface.clip = 0;
      } else {
        const [left, top, right, bottom] = [x1, y1, x2, y2].map(toInt);
        for (const column of [left, right]) if (column < 0 || column >= width) fail();
        for (const row of [top, bottom]) if (row < 0 || row >= height) fail();
        const area = {
          x1: Math.min(left, right),
          y1: Math.min(top, bottom),
          x2: Math.max(left, right),
          y2: Math.max(top, bottom),
        };
        surface.view = { ...area, dx: isScreen ? 0 : area.x1, dy: isScreen ? 0 : area.y1 };
        surface.clip ||= 1;
      }
      if (surface.clip === 2) updateScaling(surface);
      if (fill !== undefined) {
        const area = surface.view;
        fillBox(surface, area.x1, area.y1, area.x2, area.y2, inkFor(surface, fill));
      }
      if (border !== undefined) {
        // The border lies around the viewport, not in it.
        const { x1: left, y1: top, x2: right, y2: bottom } = surface.view;
        const ink = inkFor(surface, border);
        const all = { x1: 0, y1: 0, x2: width - 1, y2: height - 1 };
        fillBox(surface, left - 1, top - 1, right, top - 1, ink, all);
        fillBox(surface, left - 1, bottom + 1, right, bottom + 1, ink, all);
        fillBox(surface, left - 1, top - 1, left - 1, bottom, ink, all);
        fillBox(surface, right + 1, top - 1, right + 1, bottom + 1, ink, all);
      }
    }

    function setWindow(x1, y1, x2, y2, isScreen) {
      const surface = needGraphics();
      const { scaling } = surface;
      const wasScaled = surface.clip === 2;
      const oldX = single(wasScaled ? surface.x * scaling.x + scaling.dx : surface.x);
      const oldY = single(wasScaled ? surface.y * scaling.y + scaling.dy : surface.y);
      if (x1 === undefined) {
        surface.clip = isWholeView(surface) ? 0 : 1;
        surface.scaling = { x: 1, y: 1, dx: 0, dy: 0 };
        surface.window = { x1: 0, y1: 0, x2: surface.width - 1, y2: surface.height - 1 };
        surface.x = oldX;
        surface.y = oldY;
        return;
      }
      const [left, top, right, bottom] = [x1, y1, x2, y2].map(single);
      if (left === right || top === bottom) fail();
      const low = Math.min(top, bottom);
      const high = Math.max(top, bottom);
      surface.window = {
        x1: Math.min(left, right),
        x2: Math.max(left, right),
        y1: isScreen ? low : high,
        y2: isScreen ? high : low,
      };
      surface.clip = 2;
      updateScaling(surface);
      surface.x = single((oldX - surface.scaling.dx) / surface.scaling.x);
      surface.y = single((oldY - surface.scaling.dy) / surface.scaling.y);
    }

    /** PMAP: between the coordinates of WINDOW and those of VIEW. */
    function pmap(value, option) {
      const number = single(value);
      const { scaling } = needGraphics();
      const which = toInt(option);
      if (which < 0 || which > 3) fail();
      if (which === 0) return toInt(number * scaling.x + scaling.dx);
      if (which === 1) return toInt(number * scaling.y + scaling.dy);
      if (which === 2) return single((toInt(number) - scaling.dx) / scaling.x);
      return single((toInt(number) - scaling.dy) / scaling.y);
    }

    function cls(method, color) {
      const surface = target;
      const kind = method === undefined ? undefined : toInt(method);
      if (kind !== undefined && (kind < 0 || kind > 2)) fail();
      const ink = color === undefined ? surface.bg : inkFor(surface, color);
      surface.row = surface.top;
      surface.col = 1;
      surface.isHolding = false;
      surface.angle = 0;
      surface.scale = 1;

      if (surface.isText) {
        if (kind === 1) return;
        const clearRows = (first, last) => {
          surface.chars.fill(32, (first - 1) * surface.width, last * surface.width);
          surface.attributes.fill(attributeOf(surface, ink), (first - 1) * surface.width, last * surface.width);
          surface.directColors?.fill(null, (first - 1) * surface.width, last * surface.width);
        };
        if (kind === 0) {
          clearRows(1, surface.height);
        } else {
          clearRows(surface.top, surface.bottom);
          if (kind === undefined) clearRows(surface.height, surface.height);
        }
        touch(surface);
        return;
      }
      const all = { x1: 0, y1: 0, x2: surface.width - 1, y2: surface.height - 1 };
      const wasBlending = surface.isBlending;
      surface.isBlending = false;
      if (kind === 2) {
        const { height } = fontSize(surface.font);
        fillBox(surface, 0, (surface.top - 1) * height, all.x2, surface.bottom * height - 1, ink, all);
      } else {
        const area = kind === 0 ? all : surface.view;
        fillBox(surface, area.x1, area.y1, area.x2, area.y2, ink, all);
      }
      surface.isBlending = wasBlending;
      if (kind === 2) return;
      const { view: area, scaling } = surface;
      const middleX = single((area.x2 - area.x1 + 1) / 2);
      const middleY = single((area.y2 - area.y1 + 1) / 2);
      surface.x = surface.clip === 2 ? middleX / scaling.x + scaling.dx : middleX;
      surface.y = surface.clip === 2 ? middleY / scaling.y + scaling.dy : middleY;
    }

    // ---------------------------------------------------------------------
    // Colours
    // ---------------------------------------------------------------------
    function color(foreground, background) {
      const surface = target;
      const { mode, palette } = surface;
      const read = (value, limit) => {
        if (value === undefined || !Number.isFinite(Number(value))) return undefined;
        const number = toInt(value) >>> 0;
        // The CRT takes 32-bit colours everywhere.
        if (!surface.is32 && number > limit && number <= 255) fail();
        return number;
      };
      if (mode === 1) {
        const back = read(foreground, 15);
        if (back !== undefined) palette[0] = vgaColors[back & 15];
        const set = read(background, 255);
        if (set !== undefined) for (let i = 1; i < 4; i++) palette[i] = vgaColors[i * 2 + (set & 1)];
        touch(surface);
        return;
      }
      const ink = read(foreground, surface.isText ? 31 : surface.mask);
      const isPaletteEntry = [2, 7, 8, 9].includes(mode);
      const back = read(background, mode === 9 ? 63 : surface.isText || isPaletteEntry ? 15 : surface.mask);
      if (ink !== undefined) surface.fg = ink;
      if (back === undefined) return;
      if (isPaletteEntry && back <= 255) {
        palette[0] = mode === 9 ? EGA_COLORS[back] : vgaColors[back];
        touch(surface);
      } else {
        surface.bg = surface.isText && back <= 255 ? back & 7 : back;
      }
    }

    function setPalette(attribute, value) {
      const surface = target;
      if (attribute === undefined) {
        if (surface.palette) surface.palette.set(defaultPalette(surface.mode));
        touch(surface);
        return;
      }
      if (surface.is32) fail();
      const index = toInt(attribute) & 255;
      const code = toInt(value);
      const { mode } = surface;
      if (mode === 256 || mode >= 11) {
        if (index > surface.mask || (code & 0xffc0c0c0) !== 0) fail();
        const level = (shift) => toInt(((code >> shift) & 63) * 4.063492 - 0.4999999);
        surface.palette[index] = (level(0) << 16) | (level(8) << 8) | level(16);
      } else {
        const usesEga = mode === 9 || mode === 0;
        if (index > (surface.isText ? 15 : surface.mask) || code < 0 || code > (usesEga ? 63 : 15)) fail();
        surface.palette[index] = usesEga ? EGA_COLORS[code] : vgaColors[code];
      }
      touch(surface);
    }

    /** PALETTE USING: an entry of -1 leaves its colour alone. */
    function paletteUsing(values, first = 0) {
      const surface = target;
      const count = (surface.isText ? 15 : surface.mask) + 1;
      for (let i = 0; i < count; i++) {
        const value = values[first + i];
        if (value === undefined) fail();
        if (toInt(value) !== -1) setPalette(i, value);
      }
    }

    function setPaletteColor(index, value, handle) {
      const surface = surfaceOf(handle);
      const entry = toInt(index);
      if (!surface.palette || entry < 0 || entry > 255) fail();
      surface.palette[entry] = toInt(value) & 0xffffff;
      touch(surface);
    }

    function getPaletteColor(index, handle) {
      const surface = surfaceOf(handle);
      const entry = toInt(index);
      if (!surface.palette || entry < 0 || entry > 255) fail();
      return (0xff000000 | surface.palette[entry]) >>> 0;
    }

    function copypalette(from, to) {
      const source = surfaceOf(from, origin);
      const destination = surfaceOf(to);
      if (!source.palette || !destination.palette) fail();
      destination.palette.set(source.palette);
      touch(destination);
    }

    function nearestColor(surface, red, green, blue) {
      const count = surface.isText ? 16 : surface.mask + 1;
      let best = 0;
      let bestDistance = 1000;
      for (let i = 0; i < count; i++) {
        const entry = surface.palette[i];
        const distance =
          Math.abs(blue - (entry & 255)) +
          Math.abs(green - ((entry >> 8) & 255)) +
          Math.abs(red - ((entry >> 16) & 255));
        if (distance < bestDistance) {
          best = i;
          bestDistance = distance;
        }
      }
      return best;
    }

    const toLevel = (value) => Math.max(0, Math.min(255, toInt(value)));

    function rgba(red, green, blue, alpha, handle) {
      const surface = surfaceOf(handle);
      const [r, g, b] = [red, green, blue].map(toLevel);
      if (surface.is32) return ((toLevel(alpha) << 24) | (r << 16) | (g << 8) | b) >>> 0;
      if (toLevel(alpha) === 0 && surface.clearColor !== NO_COLOR) return surface.clearColor;
      return nearestColor(surface, r, g, b);
    }
    const rgb = (red, green, blue, handle) => rgba(red, green, blue, 255, handle);

    /** Reads one part of a colour: 24 alpha, 16 red, 8 green, 0 blue. */
    function colorPart(value, handle, shift) {
      const surface = surfaceOf(handle);
      const number = toInt(value);
      if (surface.is32) return (number >>> shift) & 255;
      if (number < 0 || number > (surface.isText ? 0xffff : surface.mask)) fail();
      if (shift === 24) return number === surface.clearColor ? 0 : 255;
      return ((surface.palette[number] ?? 0) >>> shift) & 255;
    }

    function clearColor(value, handle) {
      const surface = surfaceOf(handle);
      const isNone = value === '_NONE';
      if (surface.isText) {
        if (!isNone) fail();
        return;
      }
      if (surface.palette) {
        const index = isNone ? NO_COLOR : toInt(value);
        if (index > 255 || index < NO_COLOR) fail();
        surface.clearColor = index;
        return;
      }
      if (isNone) return;
      const hidden = toInt(value) & 0xffffff;
      const { pixels } = surface;
      for (let i = 0; i < pixels.length; i++) if ((pixels[i] & 0xffffff) === hidden) pixels[i] = hidden;
      touch(surface);
    }

    function getClearColor(handle) {
      const surface = surfaceOf(handle);
      if (surface.isText) return -1;
      return surface.is32 ? 0 : surface.clearColor;
    }

    /** _SETALPHA for all pixels, those of one colour, or a range of colours. */
    function setAlpha(alpha, only, first, last, handle) {
      const surface = surfaceOf(handle);
      if (!surface.is32) fail();
      const level = toInt(alpha);
      if (level < 0 || level > 255) fail();
      const top = (level << 24) >>> 0;
      const { pixels } = surface;
      /** @type {(pixel: number) => boolean} */
      let matches = () => true;
      if (only !== undefined) {
        const color32 = toInt(only) >>> 0;
        matches = (pixel) => pixel === color32;
      } else if (first !== undefined) {
        const parts = (value) => [24, 16, 8, 0].map((shift) => (toInt(value) >>> shift) & 255);
        const from = parts(first);
        const to = parts(last);
        matches = (pixel) =>
          parts(pixel).every((part, i) => part >= Math.min(from[i], to[i]) && part <= Math.max(from[i], to[i]));
      }
      for (let i = 0; i < pixels.length; i++) {
        if (matches(pixels[i])) pixels[i] = (top | (pixels[i] & 0xffffff)) >>> 0;
      }
      touch(surface);
    }

    // ---------------------------------------------------------------------
    // Text
    // ---------------------------------------------------------------------
    const attributeOf = (surface, background) =>
      (surface.fg & 15) | ((background & 7) << 4) | ((surface.fg & 16) << 3);

    const noGlyph = new Array(16).fill(0);
    const glyphCache = new Map();
    // A letter with the marks above and below it, as in Thai, shares one cell. It
    // has a number of its own behind all characters.
    const FIRST_CLUSTER = 0x20000;
    const clusters = [];
    const isMark = (code) =>
      (code >= 0x300 && code <= 0x36f) ||
      code === 0xe31 ||
      (code >= 0xe34 && code <= 0xe3a) ||
      (code >= 0xe47 && code <= 0xe4e);

    function clusterOf(code, mark) {
      const base = code >= FIRST_CLUSTER ? clusters[code - FIRST_CLUSTER] : String.fromCharCode(code);
      const text = base + String.fromCharCode(mark);
      const index = clusters.indexOf(text);
      return FIRST_CLUSTER + (index < 0 ? clusters.push(text) - 1 : index);
    }

    /** The rows of an 8 pixels wide character, the leftmost pixel in bit 7. */
    function glyphRows(code, height) {
      const unicode = unicodeOf.get(code) ?? code;
      if (unicode > 255 || (unicode > 127 && host.usesLatinText?.())) {
        const key = unicode * 32 + height;
        if (!glyphCache.has(key)) {
          const text = unicode >= FIRST_CLUSTER ? clusters[unicode - FIRST_CLUSTER] : String.fromCharCode(unicode);
          glyphCache.set(key, host.glyph?.(text, height) || noGlyph);
        }
        return glyphCache.get(key);
      }
      if (height === 8) return font8.subarray(code * 8, code * 8 + 8);
      // The 14 rows high font is the middle of the other one.
      const skip = height === 14 ? 1 : 0;
      return font16.subarray(code * 16 + skip, code * 16 + skip + height);
    }

    function eachFontPixel(surface, x, y, code, action) {
      const { width, height } = fontSize(surface.font);
      const rows = glyphRows(code, height);
      const wide = width / 8;
      for (let row = 0; row < height; row++) {
        const bits = rows[row];
        let start = 0;
        while (start < 8) {
          const isSet = (bits >> (7 - start)) & 1;
          let end = start + 1;
          while (end < 8 && ((bits >> (7 - end)) & 1) === isSet) end++;
          action(x + start * wide, y + row, (end - start) * wide, isSet === 1);
          start = end;
        }
      }
    }

    /** Draws text on pixels. `area` is what it may cover. */
    function drawText(surface, x, y, text, area) {
      const { fg, bg, printMode, font } = surface;
      const clipRun = (left, row, length, ink) => {
        const start = Math.max(left, area.x1);
        const end = Math.min(left + length - 1, area.x2);
        if (row >= area.y1 && row <= area.y2 && start <= end) fillRun(surface, start, row, end - start + 1, ink);
      };
      const custom = fonts.get(font);
      if (custom) {
        const { width, height, alpha } = custom.render(text);
        const isSmooth = surface.is32 && surface.isBlending && !custom.isSharp;
        for (let row = 0; row < height; row++) {
          for (let column = 0; column < width; column++) {
            const cover = alpha[row * width + column];
            const isInk = cover > 127;
            if (isSmooth && cover > 0 && cover < 255) {
              const under = printMode === 1 ? null : bg;
              const share = (color, level) => ((Math.round(((color >>> 24) * level) / 255) << 24) | (color & 0xffffff)) >>> 0;
              if (under !== null) clipRun(x + column, y + row, 1, printMode === 2 ? share(bg, 255 - cover) : bg);
              if (printMode !== 2) clipRun(x + column, y + row, 1, share(fg, cover));
            } else if (isInk ? printMode !== 2 : printMode !== 1) {
              clipRun(x + column, y + row, 1, isInk ? fg : bg);
            }
          }
        }
        return width;
      }
      const { width } = fontSize(font);
      for (let i = 0; i < text.length; i++) {
        eachFontPixel(surface, x + i * width, y, text.charCodeAt(i), (left, row, length, isInk) => {
          if (isInk ? printMode !== 2 : printMode !== 1) clipRun(left, row, length, isInk ? fg : bg);
        });
      }
      return width * text.length;
    }

    function textWidth(surface, text) {
      const string = String(text);
      if (surface.isText) return string.length;
      const { width } = fontSize(surface.font);
      return width ? width * string.length : fonts.get(surface.font).measure(string);
    }

    function putChar(surface, code) {
      if (surface.isText) {
        const index = (surface.row - 1) * surface.width + surface.col - 1;
        surface.chars[index] = code;
        surface.attributes[index] = attributeOf(surface, surface.bg);
        if (surface.fg > 255 || surface.bg > 255) {
          surface.directColors ||= new Array(surface.chars.length).fill(null);
          surface.directColors[index] = [surface.fg, surface.bg];
        } else if (surface.directColors) {
          surface.directColors[index] = null;
        }
        return 1;
      }
      const { width, height } = fontSize(surface.font);
      const all = { x1: 0, y1: 0, x2: surface.width - 1, y2: surface.height - 1 };
      const left = width ? (surface.col - 1) * width : surface.col - 1;
      const drawn = drawText(surface, left, (surface.row - 1) * height, String.fromCharCode(code), all);
      return width ? 1 : drawn;
    }

    function newLine(surface) {
      surface.isHolding = false;
      surface.row++;
      surface.col = 1;
      if (surface.row <= surface.bottom) return;
      surface.row = surface.bottom;
      const rowSize = surface.width * (surface.isText ? 1 : fontSize(surface.font).height);
      const start = (surface.top - 1) * rowSize;
      const last = (surface.bottom - 1) * rowSize;
      const end = last + rowSize;
      if (surface.isText) {
        surface.chars.copyWithin(start, start + rowSize, end);
        surface.chars.fill(32, last, end);
        surface.attributes.copyWithin(start, start + rowSize, end);
        surface.attributes.fill(attributeOf(surface, surface.bg), last, end);
        surface.directColors?.copyWithin(start, start + rowSize, end);
        surface.directColors?.fill(null, last, end);
      } else {
        surface.pixels.copyWithin(start, start + rowSize, end);
        surface.pixels.fill(surface.bg, last, end);
      }
      touch(surface);
    }

    /** CHR$(28) to CHR$(31) move the cursor. */
    function moveCursor(surface, code) {
      const columns = textColumns(surface);
      if (code === 28) {
        if (surface.row >= surface.bottom && surface.col >= columns) return;
        surface.col++;
        if (surface.col > columns) {
          surface.row++;
          surface.col = 1;
        }
      } else if (code === 29) {
        if ((surface.row === surface.top || surface.row > surface.bottom) && surface.col === 1) return;
        surface.col--;
        if (surface.col < 1) {
          surface.row--;
          surface.col = columns;
        }
      } else if (code === 30) {
        if (surface.row > surface.top && surface.row <= surface.bottom) surface.row--;
      } else if (surface.row >= surface.top && surface.row < surface.bottom) {
        surface.row++;
      }
    }

    function putText(surface, text, hasNewLine) {
      let isNewLine = false;
      if (surface.isHolding) {
        if (text.length > 0) newLine(surface);
        else if (hasNewLine) surface.isHolding = false;
      }
      const { width } = surface.isText ? { width: 1 } : fontSize(surface.font);
      const columns = textColumns(surface);
      for (let i = 0; i < text.length; i++) {
        let code = text.charCodeAt(i);
        isNewLine = false;
        if (code < 32 && controlChars) {
          if (code >= 28) {
            moveCursor(surface, code);
            continue;
          }
          if (code === 7) {
            host.beep?.();
            continue;
          }
          if (code === 10 || code === 13) {
            // One line end, although it is written with two characters.
            if (code === 13 && text.charCodeAt(i + 1) === 10) i++;
            newLine(surface);
            continue;
          }
          if (code === 11) {
            surface.row = surface.top;
            surface.col = 1;
            continue;
          }
          if (code === 12) {
            cls();
            continue;
          }
          if (code === 9) {
            if (surface.col % 8 !== 0) i--;
            code = 32;
          }
        }
        if (isMark(code) && surface.isText && surface.col > 1) {
          const index = (surface.row - 1) * surface.width + surface.col - (surface.isHolding ? 1 : 2);
          surface.chars[index] = clusterOf(surface.chars[index], code);
          continue;
        }
        if (!width && surface.col + textWidth(surface, String.fromCharCode(code)) > surface.width) newLine(surface);
        surface.col += putChar(surface, code);
        if (surface.col > columns) {
          if (!hasNewLine && i === text.length - 1) {
            surface.col = columns;
            surface.isHolding = true;
          } else {
            newLine(surface);
            isNewLine = true;
          }
        }
      }
      if (hasNewLine && !isNewLine) newLine(surface);
      if (surface.isText) touch(surface);
    }

    /** An item that does not fit behind what is there starts a new line. */
    function makeFit(surface, text) {
      if (surface.isHolding || surface.col === 1) return;
      const { width } = surface.isText ? { width: 1 } : fontSize(surface.font);
      const left = (surface.col - 1) * (width || 1);
      if (left + textWidth(surface, text) > surface.width) newLine(surface);
    }

    /** The comma of PRINT: on to the next zone of 14 columns. */
    function nextZone(surface) {
      if (surface.isHolding) {
        newLine(surface);
        return;
      }
      const columns = textColumns(surface);
      do {
        putText(surface, ' ', false);
      } while (
        surface.col !== 1 &&
        ((surface.col - 1) % 14 !== 0 || surface.col > columns - 13) &&
        surface.col < columns
      );
    }

    function tabTo(surface, column) {
      const columns = textColumns(surface);
      let to = column > columns ? column % columns : column;
      if (to < 1) to = 1;
      if (surface.col > to) {
        newLine(surface);
        putText(surface, ' '.repeat(to - 1), false);
      } else {
        putText(surface, ' '.repeat(to - surface.col), false);
      }
    }

    function skipColumns(surface, count) {
      const columns = textColumns(surface);
      const left = columns - surface.col + 1;
      const spaces = Math.max(0, count) % columns;
      if (left >= spaces) {
        putText(surface, ' '.repeat(spaces), false);
      } else {
        newLine(surface);
        putText(surface, ' '.repeat(spaces - left), false);
      }
    }

    /**
     * PRINT. The marks \x01S5\x01, \x01T9\x01 and \x01Z\x01 in the text stand
     * for SPC(5), TAB(9) and a comma; \x01M\x01 lies between two items.
     */
    const MARK = '\x01';
    const PRINT_MARKS = new RegExp(`${MARK}([STZM]-?\\d*)${MARK}`);
    function print(text, hasNewLine = true, surface = target) {
      const parts = String(text).split(PRINT_MARKS);
      parts.forEach((part, i) => {
        if (i % 2 === 0) {
          if (part === '') return;
          makeFit(surface, part);
          putText(surface, part, false);
          return;
        }
        const count = Number(part.slice(1));
        if (part[0] === 'S') skipColumns(surface, count);
        else if (part[0] === 'T') tabTo(surface, count);
        else if (part[0] === 'Z') nextZone(surface);
      });
      if (hasNewLine) putText(surface, '', true);
    }

    function locate(row, column) {
      if (canGrow && target === pages[0] && toInt(row) > 25 && toInt(row) <= 50) growText();
      const surface = target;
      const isGiven = (value) => value !== undefined && value !== null;
      const newRow = isGiven(row) ? toInt(row) : surface.row;
      const newColumn = isGiven(column) ? toInt(column) : surface.col;
      if (isGiven(row) && (newRow < surface.top || (newRow > surface.bottom && newRow !== textRows(surface)))) fail();
      if (isGiven(column) && (newColumn < 1 || newColumn > textColumns(surface))) fail();
      if (!isGiven(row) && !isGiven(column)) return;
      surface.row = newRow;
      surface.col = newColumn;
      surface.isHolding = false;
    }

    /** LOCATE below row 25 gives a program that set no size a screen of 50 rows. */
    function growText() {
      const { chars, attributes, fg, bg, directColors } = pages[0];
      startText(80, 50);
      pages[0].chars.set(chars);
      pages[0].attributes.set(attributes);
      Object.assign(pages[0], { fg, bg, directColors });
    }

    function viewPrint(top, bottom) {
      const surface = target;
      const rows = textRows(surface);
      const first = top === undefined ? 1 : toInt(top);
      const last = bottom === undefined ? rows : toInt(bottom);
      if (first < 1 || last < first || last > rows) fail();
      surface.top = first;
      surface.bottom = last;
      surface.row = first;
      surface.col = 1;
      surface.isHolding = false;
    }

    /** SCREEN(row, column [, 1]): the character, or its colour. */
    function screenChar(row, column, wantsColor) {
      const surface = origin;
      const y = toInt(row);
      const x = toInt(column);
      if (y < 1 || y > textRows(surface) || x < 1 || x > textColumns(surface)) fail();
      const isColor = toInt(wantsColor || 0) !== 0;
      if (surface.isText) {
        const index = (y - 1) * surface.width + x - 1;
        return isColor ? surface.attributes[index] : surface.chars[index];
      }
      if (![8, 14, 16].includes(surface.font)) fail();
      const { height } = fontSize(surface.font);
      let ink;
      const rows = [];
      for (let line = 0; line < height; line++) {
        const start = ((y - 1) * height + line) * surface.width + (x - 1) * 8;
        let bits = 0;
        for (let i = 0; i < 8; i++) {
          const pixel = surface.pixels[start + i];
          if (pixel === 0) continue;
          ink ??= pixel;
          bits |= 128 >> i;
        }
        rows.push(bits);
      }
      if (ink === undefined) return isColor ? 1 : 32;
      if (isColor) return ink;
      for (let code = 0; code < 256; code++) {
        const glyph = glyphRows(code, height);
        if (rows.every((bits, i) => bits === glyph[i])) return code;
      }
      return 32;
    }

    function printstring(x, y, text, handle, isStep) {
      const surface = surfaceOf(handle);
      const string = String(text);
      if (string === '') return;
      if (surface.isText) {
        const { row, col, isHolding } = surface;
        const previous = target;
        target = surface;
        locate(y, x);
        putText(surface, string, false);
        target = previous;
        Object.assign(surface, { row, col, isHolding });
        return;
      }
      moveTo(surface, x, y, isStep);
      const [left, top] = toWholePixel(surface, surface.x, surface.y);
      drawText(surface, left, top, string, surface.view);
    }

    function setFont(font, handle) {
      const surface = surfaceOf(handle);
      const number = toInt(font);
      const custom = fonts.get(number);
      if (!custom && ![8, 9, 14, 15, 16, 17].includes(number)) fail(258);
      if (surface.isText) {
        if (custom && !custom.width) fail();
        const all = pages.includes(surface) ? pages : [surface];
        for (const page of all) if (page) page.font = number;
        if (all.includes(shown)) host.resized?.();
        return;
      }
      surface.font = number;
      surface.row = 1;
      surface.col = 1;
      surface.isHolding = false;
      resetTextRows(surface);
    }

    /** Do something in another font. Unlike _FONT, this leaves the cursor where it is. */
    function withFont(font, handle, action) {
      if (font === undefined) return action();
      fontOf(font, handle);
      const surface = surfaceOf(handle);
      const oldFont = surface.font;
      surface.font = toInt(font);
      try {
        return action();
      } finally {
        surface.font = oldFont;
      }
    }

    const fontOf = (font, handle) => {
      const number = font === undefined ? surfaceOf(handle).font : toInt(font);
      if (!fonts.has(number) && ![8, 9, 14, 15, 16, 17].includes(number)) fail(258);
      return fontSize(number);
    };

    /** Adds a font of the host: { width, height, isSharp, render, measure }. */
    function addFont(font) {
      fonts.set(nextFont, font);
      return nextFont++;
    }

    function freefont(font) {
      const number = toInt(font);
      if ([8, 9, 14, 15, 16, 17].includes(number)) return;
      if (!fonts.has(number)) fail(258);
      const isUsed = [...pages, ...images.values()].some((surface) => surface?.font === number);
      if (isUsed) fail();
      fonts.delete(number);
    }

    function printmode(mode, handle) {
      const surface = surfaceOf(handle);
      const modes = { _KEEPBACKGROUND: 1, _ONLYBACKGROUND: 2, _FILLBACKGROUND: 3 };
      const number = modes[mode] ?? toInt(mode);
      if (surface.isText || number < 1 || number > 3) fail();
      surface.printMode = number;
    }

    // ---------------------------------------------------------------------
    // GET and PUT
    // ---------------------------------------------------------------------
    /** Bytes in a row of an image in an array; 4-bit colours use 4 planes. */
    function rowBytes(surface, width) {
      if (surface.is32) return width * 4;
      if (surface.bits === 8) return width;
      if (surface.bits === 4) return ((width + 7) >> 3) * 4;
      return (width * surface.bits + 7) >> 3;
    }

    function getImage(x1, y1, x2, y2, block, isStep1, isStep2, outside) {
      const surface = needGraphics(origin);
      moveTo(surface, x1, y1, isStep1);
      const first = toWholePixel(surface, surface.x, surface.y);
      moveTo(surface, x2, y2, isStep2);
      const second = toWholePixel(surface, surface.x, surface.y);
      const left = Math.min(first[0], second[0]);
      const top = Math.min(first[1], second[1]);
      const width = Math.abs(first[0] - second[0]) + 1;
      const height = Math.abs(first[1] - second[1]) + 1;
      const isInside =
        left >= 0 && top >= 0 && left + width <= surface.width && top + height <= surface.height;
      if (!isInside && outside === undefined) fail();
      const stride = rowBytes(surface, width);
      const size = stride * height + 4;
      if (size > block.view.length) fail();

      const { bits, pixels } = surface;
      const other = outside === undefined ? 0 : inkFor(surface, outside);
      const at = (x, y) =>
        isInside || (x >= 0 && y >= 0 && x < surface.width && y < surface.height)
          ? pixels[y * surface.width + x]
          : other;
      const bytes = block.view;
      const unit = bits === 2 ? 2 : bits === 8 ? 8 : 1;
      bytes.set([(width * unit) & 255, ((width * unit) >> 8) & 255, height & 255, (height >> 8) & 255]);
      for (let row = 0; row < height; row++) {
        const start = 4 + row * stride;
        bytes.fill(0, start, start + stride);
        for (let column = 0; column < width; column++) {
          const pixel = at(left + column, top + row);
          if (bits === 32) {
            const index = start + column * 4;
            bytes[index] = pixel;
            bytes[index + 1] = pixel >>> 8;
            bytes[index + 2] = pixel >>> 16;
            bytes[index + 3] = pixel >>> 24;
          } else if (bits === 8) {
            bytes[start + column] = pixel;
          } else if (bits === 4) {
            const plane = stride / 4;
            const index = start + (column >> 3);
            const bit = 7 - (column & 7);
            for (let i = 0; i < 4; i++) bytes[index + plane * i] |= ((pixel >> i) & 1) << bit;
          } else {
            const perByte = 8 / bits;
            const place = perByte - 1 - (column % perByte);
            bytes[start + Math.floor(column / perByte)] |= (pixel & surface.mask) << (place * bits);
          }
        }
      }
      block.store?.(0, size);
    }

    function putImageData(x, y, block, action, isStep, isClipped, hidden) {
      const surface = needGraphics();
      let toX = Number(x);
      let toY = Number(y);
      if (isStep) {
        moveTo(surface, x, y, true);
        toX = surface.x;
        toY = surface.y;
      }
      const [left, top] = toWholePixel(surface, toX, toY);
      const bytes = block.view;
      block.load?.(0, 4);
      if (bytes.length < 4) fail();
      const { bits, mask, pixels } = surface;
      let width = bytes[0] | (bytes[1] << 8);
      const height = bytes[2] | (bytes[3] << 8);
      const unit = bits === 2 ? 2 : bits === 8 ? 8 : 1;
      if (width % unit !== 0) fail();
      width /= unit;
      const isInside =
        left >= 0 && top >= 0 && left + width <= surface.width && top + height <= surface.height;
      if (!isInside && !isClipped) fail();
      const stride = rowBytes(surface, width);
      const size = stride * height + 4;
      if (size > bytes.length) fail();
      block.load?.(0, size);

      const skipped = hidden === undefined ? -1 : inkFor(surface, hidden);
      const wasBlending = surface.isBlending;
      surface.isBlending = false;
      for (let row = 0; row < height; row++) {
        const start = 4 + row * stride;
        const screenY = top + row;
        if (screenY < 0 || screenY >= surface.height) continue;
        for (let column = 0; column < width; column++) {
          const screenX = left + column;
          if (screenX < 0 || screenX >= surface.width) continue;
          let pixel;
          if (bits === 32) {
            const index = start + column * 4;
            pixel = (bytes[index] | (bytes[index + 1] << 8) | (bytes[index + 2] << 16) | (bytes[index + 3] << 24)) >>> 0;
          } else if (bits === 8) {
            pixel = bytes[start + column];
          } else if (bits === 4) {
            const plane = stride / 4;
            const index = start + (column >> 3);
            const bit = 7 - (column & 7);
            pixel = 0;
            for (let i = 0; i < 4; i++) pixel |= ((bytes[index + plane * i] >> bit) & 1) << i;
          } else {
            const perByte = 8 / bits;
            const place = perByte - 1 - (column % perByte);
            pixel = (bytes[start + Math.floor(column / perByte)] >> (place * bits)) & mask;
          }
          if (pixel === skipped) continue;
          const under = pixels[screenY * surface.width + screenX];
          if (action === 'PRESET') pixel = ~pixel & mask;
          else if (action === 'AND') pixel &= under;
          else if (action === 'OR') pixel |= under;
          else if (action !== 'PSET') pixel ^= under;
          pixel >>>= 0;
          if (pixel !== under) fillRun(surface, screenX, screenY, 1, pixel);
        }
      }
      surface.isBlending = wasBlending;
    }

    // ---------------------------------------------------------------------
    // _PUTIMAGE and _MAPTRIANGLE
    // ---------------------------------------------------------------------
    /** Makes the function that turns a pixel of one surface into one of the other. */
    function pixelWriter(source, destination) {
      const hidden = source.clearColor;
      if (source.is32) {
        const isPlain = !source.isBlending || !destination.isBlending;
        return (index, pixel) => {
          destination.pixels[index] = isPlain ? pixel : blend(destination.pixels[index], pixel);
        };
      }
      if (!destination.is32) {
        return (index, pixel) => {
          if (pixel !== hidden) destination.pixels[index] = pixel > 255 ? pixel : pixel & destination.mask;
        };
      }
      return (index, pixel) => {
        if (pixel === hidden) return;
        destination.pixels[index] = pixel > 255 ? pixel : 0xff000000 | source.palette[pixel];
      };
    }

    function checkPair(source, destination) {
      if (source.isText || destination.isText || (source.is32 && !destination.is32)) fail();
    }

    /** One axis of _PUTIMAGE: which source pixel each destination pixel gets. */
    function mapAxis(d1, d2, s1, s2, destinationSize, sourceSize) {
      const isTurned = d2 < d1 ? s2 > s1 : d2 > d1 && s2 < s1;
      let start = Math.min(d1, d2);
      let end = Math.max(d1, d2);
      const from = Math.min(s1, s2);
      const to = Math.max(s1, s2);
      const result = [];
      if (end - start === to - from) {
        for (let i = 0; i <= end - start; i++) {
          const place = start + i;
          const taken = isTurned ? to - i : from + i;
          if (place >= 0 && place < destinationSize && taken >= 0 && taken < sourceSize) result.push([place, taken]);
        }
        return result;
      }
      // Pulled apart a little, so that every source pixel is shown as often.
      let low = from - 0.499999;
      let high = to + 0.499999;
      const step = end > start ? (high - low) / (end - start) : 0;
      if (start < 0) {
        if (isTurned) high += start * step;
        else low -= start * step;
        start = 0;
      }
      if (end >= destinationSize) {
        const cut = end - destinationSize + 1;
        if (isTurned) low += cut * step;
        else high -= cut * step;
        end = destinationSize - 1;
      }
      if (step !== 0) {
        if (low < -0.4999999) {
          const cut = Math.trunc((-low - 0.499999) / step + 1);
          if (isTurned) end -= cut;
          else start += cut;
          low += cut * step;
        }
        if (high > sourceSize - 0.5000001) {
          const cut = Math.trunc((high - (sourceSize - 0.500001)) / step + 1);
          if (isTurned) start += cut;
          else end -= cut;
        }
      }
      for (let i = 0; i <= end - start; i++) {
        const taken = toInt(low + step * i);
        if (taken >= 0 && taken < sourceSize) result.push([isTurned ? end - i : start + i, taken]);
      }
      return result;
    }

    /**
     * _PUTIMAGE. Each corner is [x, y, isStep] or undefined.
     */
    function putImage(d1, d2, from, to, s1, s2) {
      let source = surfaceOf(from, origin);
      const destination = surfaceOf(to);
      checkPair(source, destination);
      if (source === destination) source = { ...source, pixels: source.pixels.slice() };
      const place = (corner, x, y) =>
        corner && [Number(corner[0]) + (corner[2] ? x : 0), Number(corner[1]) + (corner[2] ? y : 0)];
      const dStart = place(d1, destination.x, destination.y);
      const dEnd = place(d2, dStart?.[0] ?? 0, dStart?.[1] ?? 0);
      const sStart = place(s1, source.x, source.y);
      const sEnd = place(s2, sStart?.[0] ?? 0, sStart?.[1] ?? 0);

      // The next STEP starts where this one ended.
      if (dEnd) {
        [destination.x, destination.y] = dEnd;
      } else if (dStart) {
        const [endX, endY] = sEnd || [source.width, source.height];
        const [startX, startY] = sStart || [0, 0];
        destination.x = dStart[0] + Math.abs(Math.trunc(endX - startX));
        destination.y = dStart[1] + Math.abs(Math.trunc(endY - startY));
      } else {
        destination.x = destination.width;
        destination.y = destination.height;
      }
      [source.x, source.y] = sEnd || [source.width, source.height];

      const pixelOf = (surface, corner) => corner && toWholePixel(surface, corner[0], corner[1]);
      let [dx1, dy1] = pixelOf(destination, dStart) || [0, 0];
      let [sx1, sy1] = pixelOf(source, sStart) || [0, 0];
      let dLast = pixelOf(destination, dEnd);
      let sLast = pixelOf(source, sEnd);
      if (sStart && !sEnd && !dEnd) fail();
      if (dLast && !sLast) {
        sLast = sStart
          ? [sx1 + Math.abs(dLast[0] - dx1), sy1 + Math.abs(dLast[1] - dy1)]
          : [source.width - 1, source.height - 1];
      } else if (!dLast) {
        const isPlaced = Boolean(dStart);
        if (!sLast) sLast = [source.width - 1, source.height - 1];
        dLast = isPlaced
          ? [dx1 + Math.abs(sLast[0] - sx1), dy1 + Math.abs(sLast[1] - sy1)]
          : [destination.width - 1, destination.height - 1];
      }

      const columns = mapAxis(dx1, dLast[0], sx1, sLast[0], destination.width, source.width);
      const rows = mapAxis(dy1, dLast[1], sy1, sLast[1], destination.height, source.height);
      const write = pixelWriter(source, destination);
      for (const [y, sourceY] of rows) {
        const row = y * destination.width;
        const sourceRow = sourceY * source.width;
        for (const [x, sourceX] of columns) write(row + x, source.pixels[sourceRow + sourceX]);
      }
      touch(destination);
    }

    /**
     * _MAPTRIANGLE. A corner is { x, y } on the destination and { u, v } on the
     * source. The gradients are 16.16 fixed-point numbers, as in QB64, because
     * their rounding decides which pixels are drawn.
     */
    function mapTriangle(sourceCorners, destinationCorners, from, to, isSeamless) {
      const source = surfaceOf(from, origin);
      const destination = surfaceOf(to);
      checkPair(source, destination);
      if (source.is32 !== destination.is32) fail();
      if (destinationCorners.some((corner) => corner.length > 2)) return mapTriangle3d(sourceCorners, destinationCorners, source, destination);
      const ONE = 65536;
      const HALF = 32768;
      const LIMIT = 16383;
      const points = destinationCorners.map(([x, y], i) => {
        const left = toInt(single(x));
        const top = toInt(single(y));
        const [u, v] = sourceCorners[i];
        const point = {
          x: left * ONE + HALF,
          y: top,
          u: Math.trunc(single(u) * ONE) + HALF,
          v: Math.trunc(single(v) * ONE) + HALF,
        };
        if (Math.abs(left) > LIMIT || Math.abs(top) > LIMIT) fail();
        if (Math.abs(point.u) > LIMIT * ONE + HALF || Math.abs(point.v) > LIMIT * ONE + HALF) fail();
        return point;
      });

      const edges = points.map((point, i) => {
        const next = points[(i + 1) % 3];
        const [a, b] = point.y > next.y ? [next, point] : [point, next];
        const height = b.y - a.y;
        const slope = (key) => (height === 0 ? 0 : Math.trunc((b[key] - a[key]) / height));
        return { a, b, height, x: slope('x'), u: slope('u'), v: slope('v') };
      });
      const write = pixelWriter(source, destination);
      const wrap = (value, size) => ((value % size) + size) % size;
      const plotTexel = (x, y, u, v) => {
        if (x < 0 || x >= destination.width || y < 0 || y >= destination.height) return;
        const column = wrap(Math.floor(u / ONE), source.width);
        const row = wrap(Math.floor(v / ONE), source.height);
        write(y * destination.width + x, source.pixels[row * source.width + column]);
      };
      const on = (edge, y) => {
        const down = y - edge.a.y;
        return { x: edge.a.x + edge.x * down, u: edge.a.u + edge.u * down, v: edge.a.v + edge.v * down };
      };
      const drawRow = (y, left, right) => {
        let x1 = Math.floor(left.x / ONE);
        let x2 = Math.floor(right.x / ONE);
        const width = right.x - left.x;
        const du = x1 === x2 ? 0 : Math.trunc(((right.u - left.u) * ONE) / width);
        const dv = x1 === x2 ? 0 : Math.trunc(((right.v - left.v) * ONE) / width);
        let { u, v } = left;
        let shift = (left.x & (ONE - 1)) - HALF;
        if ((right.x & (ONE - 1)) < HALF) {
          // Less than half of the last pixel is covered.
          if (!isSeamless) plotTexel(x2, y, right.u, right.v);
          x2--;
        } else if (isSeamless) {
          x2--;
        }
        if (x1 > x2) return;
        if (shift > 0) {
          plotTexel(x1, y, u, v);
          x1++;
          shift -= ONE;
        }
        u += Math.trunc((-shift * du) / ONE);
        v += Math.trunc((-shift * dv) / ONE);
        for (let x = x1; x <= x2; x++, u += du, v += dv) plotTexel(x, y, u, v);
      };

      const sloped = edges.filter((edge) => edge.height > 0).sort((a, b) => a.a.y - b.a.y || a.b.y - b.b.y);
      if (sloped.length === 0) {
        const sorted = [...points].sort((a, b) => a.x - b.x);
        if (!isSeamless) drawRow(points[0].y, sorted[0], sorted[2]);
        touch(destination);
        return;
      }
      const top = Math.min(...points.map((point) => point.y));
      const bottom = Math.max(...points.map((point) => point.y));
      const long = sloped.find((edge) => edge.a.y === top && edge.b.y === bottom);
      const others = sloped.filter((edge) => edge !== long);
      for (let y = Math.max(0, top); y <= Math.min(bottom, destination.height - 1); y++) {
        if (isSeamless && y === bottom) break;
        const short = others.find((edge) => y >= edge.a.y && y <= edge.b.y);
        const a = on(long, y);
        const b = on(short, y);
        // The middle of the edges tells which one is on the left.
        const middle = (short.a.y + short.b.y) / 2;
        const isFirst = on(long, middle).x <= on(short, middle).x;
        drawRow(y, isFirst ? a : b, isFirst ? b : a);
      }
      touch(destination);
    }

    /**
     * _MAPTRIANGLE with a depth, which QB64 draws with OpenGL: the origin is the
     * centre of the screen and the eye looks along -z at 90 degrees.
     */
    let depths = null;
    let depthSurface = null;
    let depthMode = 'ON';
    let canGrow = true;
    function mapTriangle3d(sourceCorners, destinationCorners, source, destination) {
      const { width, height } = destination;
      if (depthSurface !== destination || depths?.length !== width * height) {
        depths = new Float32Array(width * height).fill(Infinity);
        depthSurface = destination;
      }
      const corners = destinationCorners.map(([x, y, z], i) => {
        const distance = -Number(z || 0);
        return { x: Number(x), y: Number(y), z: distance, u: Number(sourceCorners[i][0]), v: Number(sourceCorners[i][1]) };
      });
      const NEAR = 0.1;
      if (corners.some((corner) => corner.z < NEAR)) return;
      const lens = height / 2;
      const seen = corners.map((corner) => ({
        x: width / 2 + (corner.x * lens) / corner.z,
        y: height / 2 - (corner.y * lens) / corner.z,
        w: 1 / corner.z,
        u: (corner.u + 0.5) / corner.z,
        v: (corner.v + 0.5) / corner.z,
      }));
      const [a, b, c] = seen;
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (area === 0) return;
      const write = pixelWriter(source, destination);
      const limit = (value, low, high) => Math.max(low, Math.min(high, value));
      const left = limit(Math.floor(Math.min(a.x, b.x, c.x)), 0, width);
      const right = limit(Math.ceil(Math.max(a.x, b.x, c.x)), 0, width);
      const top = limit(Math.floor(Math.min(a.y, b.y, c.y)), 0, height);
      const bottom = limit(Math.ceil(Math.max(a.y, b.y, c.y)), 0, height);
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          const wa = ((b.x - px) * (c.y - py) - (c.x - px) * (b.y - py)) / area;
          const wb = ((c.x - px) * (a.y - py) - (a.x - px) * (c.y - py)) / area;
          const wc = 1 - wa - wb;
          if (wa < 0 || wb < 0 || wc < 0) continue;
          const w = wa * a.w + wb * b.w + wc * c.w;
          const index = y * width + x;
          if (depthMode !== 'OFF') {
            if (1 / w > depths[index]) continue;
            if (depthMode !== 'LOCK') depths[index] = 1 / w;
          }
          const u = limit(Math.floor((wa * a.u + wb * b.u + wc * c.u) / w), 0, source.width - 1);
          const v = limit(Math.floor((wa * a.v + wb * b.v + wc * c.v) / w), 0, source.height - 1);
          write(index, source.pixels[v * source.width + u]);
        }
      }
      touch(destination);
    }

    /** PEEK and POKE: SCREEN 13 is at &HA000:0, the text of SCREEN 0 at &HB800:0. */
    function videoByte(address) {
      const surface = pages[0];
      if (surface.isText && !surface.directColors) {
        const index = address - 0xb8000;
        const { chars, attributes } = surface;
        return index >= 0 && index < chars.length * 2 ? [index % 2 ? attributes : chars, index >> 1] : null;
      }
      const index = address - 0xa0000;
      return surface.mode === 13 && index >= 0 && index < surface.pixels.length ? [surface.pixels, index] : null;
    }

    function peekScreen(address) {
      const place = videoByte(address);
      return place ? place[0][place[1]] & 255 : undefined;
    }

    function pokeScreen(address, value) {
      const place = videoByte(address);
      if (!place) return;
      place[0][place[1]] = value;
      touch(pages[0]);
    }

    // The colour registers of a VGA card: &H3C7, &H3C8 and &H3C9.
    const dac = { read: 0, write: 0, readPart: 0, writePart: 0 };
    function writePort(port, value) {
      if (port === 0x3c7) [dac.read, dac.readPart] = [value, 0];
      if (port === 0x3c8) [dac.write, dac.writePart] = [value, 0];
      if (port !== 0x3c9) return;
      const { palette } = target;
      const shift = 16 - dac.writePart * 8;
      if (palette) {
        const level = toInt((value & 63) * 4.063492 - 0.4999999);
        palette[dac.write] = (palette[dac.write] & ~(255 << shift)) | (level << shift);
        host.redraw?.();
      }
      dac.writePart = (dac.writePart + 1) % 3;
      if (dac.writePart === 0) dac.write = (dac.write + 1) & 255;
    }

    function readPort(port) {
      if (port !== 0x3c9) return undefined;
      if (!target.palette) return 0;
      const level = toInt(((target.palette[dac.read] >> (16 - dac.readPart * 8)) & 255) / 3.984376 - 0.4999999);
      dac.readPart = (dac.readPart + 1) % 3;
      if (dac.readPart === 0) dac.read = (dac.read + 1) & 255;
      return level;
    }

    function depthbuffer(mode, handle) {
      if (handle !== undefined) {
        const number = toInt(handle);
        if (number > 1) fail();
        if (number < 0 && !images.has(number)) fail(258);
      }
      if (mode === '_CLEAR') depths?.fill(Infinity);
      else depthMode = String(mode);
    }

    // ---------------------------------------------------------------------
    // SCREEN, WIDTH, pages and images
    // ---------------------------------------------------------------------
    function startPages(surface) {
      pages = [surface];
      target = surface;
      origin = surface;
      show(surface);
    }

    /** SCREEN 0 with a number of columns and rows. */
    function startText(columns, rows) {
      canGrow = false;
      const surface = createSurface(columns, rows, 0);
      surface.font = (rows <= 42 ? 16 : rows <= 49 ? 14 : 8) + (columns <= 40 ? 1 : 0);
      startPages(surface);
    }

    const isScreenMode = (mode) => mode === 0 || (mode <= 13 && MODES[mode] !== undefined);

    function setScreen(mode, _colorSwitch, activePage, visiblePage) {
      canGrow = false;
      if (mode !== undefined) {
        const number = toInt(mode);
        if (number < 0) {
          const surface = surfaceOf(number);
          if (surface !== pages[0]) {
            keepScreenImage = true;
            startPages(surface);
          }
        } else {
          if (!isScreenMode(number)) fail();
          if (pages[0]?.mode !== number || keepScreenImage) {
            const old = pages[0];
            const columns = old ? textColumns(old) : 80;
            const rows = old ? textRows(old) : 25;
            keepScreenImage = false;
            if (number === 0) {
              const isKnown = (columns === 80 || columns === 40) && [25, 43, 50].includes(rows);
              startText(isKnown ? columns : 80, isKnown ? rows : 25);
              // 43 rows use the smallest font here, but not after WIDTH.
              if (isKnown && rows === 43) pages[0].font = columns === 40 ? 9 : 8;
            } else {
              const [width, height] = MODES[number];
              const surface = createSurface(width, height, number);
              const isDense = columns === 80 && rows === (number >= 11 ? 60 : 43);
              if ([9, 10, 11, 12].includes(number) && isDense) {
                surface.font = 8;
                resetTextRows(surface);
              }
              startPages(surface);
            }
          }
        }
      }
      if (activePage === undefined && visiblePage === undefined) return;
      const use = (surface) => {
        defaultColors(surface);
        resetTextRows(surface);
        if (surface.row > surface.bottom + 1) surface.row = 1;
      };
      if (activePage !== undefined) {
        const number = toInt(activePage);
        if (number < 0) fail();
        const surface = pageSurface(number);
        if (surface !== target || surface !== origin) {
          const old = target;
          target = surface;
          origin = surface;
          use(surface);
          if (!surface.isText && old.mode === surface.mode) {
            // VIEW, WINDOW and the graphics cursor go along.
            surface.clip = old.clip;
            surface.view = { ...old.view };
            surface.window = { ...old.window };
            surface.scaling = { ...old.scaling };
            surface.x = old.x;
            surface.y = old.y;
          }
        }
      }
      const visible = toInt(visiblePage === undefined ? activePage : visiblePage);
      if (visible < 0) fail();
      const surface = pageSurface(visible);
      if (surface !== shown) {
        show(surface);
        use(surface);
      }
    }

    function setWidth(columns, rows) {
      canGrow = false;
      const surface = target;
      if (columns === undefined && rows === undefined) fail();
      const wide = columns === undefined ? undefined : toInt(columns);
      const high = rows === undefined ? undefined : toInt(rows);
      if ((wide ?? 1) <= 0 || (high ?? 1) <= 0) fail();
      const font = fontSize(surface.font);
      const { mode } = surface;

      const restart = (width, height, fontNumber) => {
        const { fg, bg, palette } = surface;
        const fresh = createSurface(width, height, mode);
        Object.assign(surface, fresh, { font: fontNumber, fg, bg, palette });
        resetTextRows(surface);
        if (pages[0] === surface) {
          pages = [surface];
          if (!isListed(target)) target = surface;
          if (!isListed(origin)) origin = surface;
          if (!isListed(shown)) shown = surface;
        }
        host.resized?.();
      };
      if (mode === 32 || mode === 256) {
        const width = wide === undefined ? surface.width : wide * (font.width || 1);
        const height = high === undefined ? surface.height : high * font.height;
        if (width !== surface.width || height !== surface.height) restart(width, height, surface.font);
        return;
      }
      if (surface.isText) {
        const newColumns = wide ?? surface.width;
        const newRows = high ?? surface.height;
        if (newColumns === surface.width && newRows === surface.height) return;
        if (pages.includes(surface)) startText(newColumns, newRows);
        else restart(newColumns, newRows, surface.font);
        return;
      }
      const newColumns = wide ?? textColumns(surface);
      const newRows = high ?? textRows(surface);
      let fitting = 0;
      if (newColumns * 8 === surface.width) {
        const heights = mode === 9 || mode === 10 ? [8, 14] : mode === 11 || mode === 12 ? [8, 16] : [8];
        fitting = heights.find((height) => height * newRows === surface.height) || 0;
        if (newRows === 43 && surface.height === 350) fitting = 8;
      }
      if (fitting) {
        if (fitting !== surface.font) restart(surface.width, surface.height, fitting);
        return;
      }
      if (![25, 43, 50].includes(newRows) || ![40, 80].includes(newColumns)) fail();
      startText(newColumns, newRows);
    }

    const isListed = (surface) => pages.includes(surface) || [...images.values()].includes(surface);

    function pcopy(from, to) {
      const source = surfaceOf(from);
      const destination = surfaceOf(to);
      if (source === destination) return;
      const isAlike =
        source.isText === destination.isText &&
        source.is32 === destination.is32 &&
        source.width === destination.width &&
        source.height === destination.height &&
        destination.bits >= source.bits;
      if (!isAlike) fail();
      if (source.isText) {
        destination.chars.set(source.chars);
        destination.attributes.set(source.attributes);
        destination.directColors = source.directColors && [...source.directColors];
      } else {
        destination.pixels.set(source.pixels);
      }
      touch(destination);
    }

    function addImage(surface) {
      const handle = nextHandle--;
      images.set(handle, surface);
      return handle;
    }

    function newimage(width, height, mode) {
      const kind = mode === undefined ? 32 : toInt(mode);
      const columns = toInt(width);
      const rows = toInt(height);
      // 33 is a picture on the graphics card; here it is one like any other.
      const real = kind === 33 ? 32 : kind;
      if (columns <= 0 || rows <= 0 || columns * rows > MAX_PIXELS) fail();
      if (real !== 0 && !MODES[real]) fail();
      return addImage(createSurface(columns, rows, real));
    }

    /** A 32-bit image from bytes in the order red, green, blue, alpha. */
    function imageFromBytes(width, height, bytes, mode) {
      const kind = mode === undefined ? 32 : toInt(mode);
      const surface = createSurface(width, height, kind === 256 ? 256 : 32);
      for (let i = 0; i < width * height; i++) {
        const at = i * 4;
        surface.pixels[i] = kind === 256
          ? nearestColor(surface, bytes[at], bytes[at + 1], bytes[at + 2])
          : ((bytes[at + 3] << 24) | (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2]) >>> 0;
      }
      return addImage(surface);
    }

    function copySurface(surface) {
      return {
        ...surface,
        pixels: surface.pixels?.slice() ?? null,
        chars: surface.chars?.slice() ?? null,
        attributes: surface.attributes?.slice() ?? null,
        directColors: surface.directColors && [...surface.directColors],
        palette: surface.palette?.slice() ?? null,
        view: { ...surface.view },
        window: { ...surface.window },
        scaling: { ...surface.scaling },
      };
    }

    function copyimage(handle, mode) {
      const surface = surfaceOf(handle);
      const kind = mode === undefined ? surface.mode : toInt(mode);
      if (kind !== surface.mode && !(kind === 33 && surface.is32)) fail();
      return addImage(copySurface(surface));
    }

    function freeimage(handle) {
      const number = handle === undefined ? handleOf(target) : toInt(handle);
      if (number >= 0) fail();
      if (number === CONSOLE) fail(258);
      const surface = surfaceOf(number);
      if (surface === pages[0]) fail();
      images.delete(number);
      if (target === surface) target = pages[0];
      if (origin === surface) origin = pages[0];
    }

    /** _MEMIMAGE: the pixels themselves, in the bytes that QB64 has. */
    function memimage(handle) {
      const surface = surfaceOf(handle);
      const { pixels, chars, attributes } = surface;
      const size = surface.is32 ? 4 : surface.isText ? 2 : 1;
      const count = surface.width * surface.height;
      const block = {
        _qbasicMem: true,
        view: surface.is32 ? new Uint8Array(pixels.buffer) : new Uint8Array(count * size),
        byteOffset: 0,
        byteLength: count * size,
        type: '_MEMIMAGE',
        TYPE: surface.is32 ? 1156 : surface.isText ? 1026 : 1025,
        imageHandle: handle ?? handleOf(surface),
        sync: null,
        freed: false,
        SIZE: count * size,
        ELEMENTSIZE: size,
        OFFSET: 0,
      };
      const cells = (offset, length) => [Math.floor(offset / size), Math.min(count, Math.ceil((offset + length) / size))];
      block.load = (offset, length) => {
        if (surface.is32) return;
        const [first, last] = cells(offset, length);
        for (let i = first; i < last; i++) {
          if (surface.isText) block.view.set([chars[i], attributes[i]], i * 2);
          else block.view[i] = pixels[i];
        }
      };
      block.store = (offset, length) => {
        const [first, last] = cells(offset, length);
        for (let i = first; i < last && !surface.is32; i++) {
          if (surface.isText) {
            chars[i] = block.view[i * 2];
            attributes[i] = block.view[i * 2 + 1];
          } else {
            pixels[i] = block.view[i] & surface.mask;
          }
        }
        touch(surface);
      };
      return block;
    }

    // ---------------------------------------------------------------------
    // What the monitor shows
    // ---------------------------------------------------------------------
    function sizeInPixels(surface = shown) {
      if (!surface.isText) return { width: surface.width, height: surface.height };
      const font = fontSize(surface.font);
      return { width: surface.width * font.width, height: surface.height * font.height };
    }

    /**
     * Paints a surface into `out`, a pixel per number.
     * @param {Uint32Array} out
     * @param {(value: number) => number} colorOf turns a palette index or a
     *   32-bit colour into the number to store
     * @param {boolean} [hidesBlinking] the half second in which text that blinks is gone
     */
    function render(out, colorOf, hidesBlinking = false, surface = shown) {
      if (!surface.isText) {
        const { pixels, is32 } = surface;
        const colors = Array.from({ length: 256 }, (_, i) => (is32 ? 0 : colorOf(i)));
        let last = -1;
        let lastColor = 0;
        for (let i = 0; i < pixels.length; i++) {
          const value = pixels[i];
          if (!is32 && value < 256) {
            out[i] = colors[value];
          } else {
            if (value !== last) {
              last = value;
              lastColor = colorOf((value | 0xff000000) >>> 0);
            }
            out[i] = lastColor;
          }
        }
        return;
      }
      const font = fontSize(surface.font);
      const stride = surface.width * font.width;
      const colors = Array.from({ length: 16 }, (_, i) => colorOf(i));
      for (let index = 0; index < surface.chars.length; index++) {
        const attribute = surface.attributes[index];
        const direct = surface.directColors?.[index];
        const back = direct ? colorOf(direct[1]) : colors[(attribute >> 4) & 7];
        const isGone = hidesBlinking && attribute > 127;
        const front = isGone ? back : direct ? colorOf(direct[0]) : colors[attribute & 15];
        const left = (index % surface.width) * font.width;
        const top = Math.floor(index / surface.width) * font.height;
        eachFontPixel(surface, left, top, surface.chars[index], (x, y, length, isInk) => {
          out.fill(isInk ? front : back, y * stride + x, y * stride + x + length);
        });
      }
    }

    const hasBlinkingText = () => shown.isText && shown.attributes.some((attribute) => attribute > 127);

    /** The picture as bytes in the order red, green, blue, alpha. */
    function toBytes(handle) {
      const surface = surfaceOf(handle);
      const { width, height } = sizeInPixels(surface);
      const out = new Uint32Array(width * height);
      const { palette, pixels, is32 } = surface;
      if (is32) out.set(pixels);
      else render(out, (value) => (value > 255 ? value : (0xff000000 | palette[value]) >>> 0), false, surface);
      const bytes = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < out.length; i++) {
        const value = out[i];
        bytes[i * 4] = (value >>> 16) & 255;
        bytes[i * 4 + 1] = (value >>> 8) & 255;
        bytes[i * 4 + 2] = value & 255;
        bytes[i * 4 + 3] = value >>> 24;
      }
      return { width, height, bytes };
    }

    /** The image as a BMP file of 32 bits, which keeps the alpha values. */
    function toBmp(handle) {
      const { width, height, bytes } = toBytes(handle);
      const start = 122;
      const out = new Uint8Array(start + width * height * 4);
      const view = new DataView(out.buffer);
      out.set([66, 77]);
      const head = [[2, out.length], [10, start], [14, 108], [18, width], [22, height], [30, 3]];
      const masks = [[54, 0xff0000], [58, 0xff00], [62, 0xff], [66, 0xff000000], [70, 0x73524742]];
      for (const [offset, value] of [...head, ...masks]) view.setUint32(offset, value, true);
      view.setUint16(26, 1, true);
      view.setUint16(28, 32, true);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const from = (y * width + x) * 4;
          const to = start + ((height - 1 - y) * width + x) * 4;
          out.set([bytes[from + 2], bytes[from + 1], bytes[from], bytes[from + 3]], to);
        }
      }
      return out;
    }

    /** A new program starts with an empty SCREEN 0. */
    function reset() {
      images.clear();
      if (host.hasConsole) images.set(CONSOLE, createSurface(80, 1000, 0));
      fonts.clear();
      glyphCache.clear();
      unicodeOf.clear();
      clusters.length = 0;
      nextHandle = -11;
      nextFont = 32;
      keepScreenImage = false;
      autoDisplay = true;
      controlChars = true;
      depths = null;
      depthMode = 'ON';
      shown = undefined;
      startText(80, 25);
      canGrow = true;
    }

    reset();

    /** The statements and functions, by the names that programs call. */
    const statements = {
      pset, preset, point, line, circle, paint, draw,
      view, viewPrint, window: setWindow, pmap,
      cls, color, locate, print, printstring,
      screen: setScreen, width: setWidth, pcopy,
      palette: setPalette, paletteUsing, setPaletteColor, getPaletteColor, copypalette,
      rgb, rgba,
      red: (value, handle) => colorPart(value, handle, 16),
      green: (value, handle) => colorPart(value, handle, 8),
      blue: (value, handle) => colorPart(value, handle, 0),
      alpha: (value, handle) => colorPart(value, handle, 24),
      clearColor, getClearColor, setAlpha,
      blend: (handle) => void (surfaceOf(handle).isBlending = true),
      dontblend: (handle) => void (surfaceOf(handle).isBlending = false),
      getBlend: (handle) => (surfaceOf(handle).is32 && surfaceOf(handle).isBlending ? -1 : 0),
      get: getImage,
      put: putImageData,
      putimage: putImage,
      maptriangle: mapTriangle,
      depthbuffer, readPort, writePort, peekScreen, pokeScreen,
      newimage, copyimage, freeimage, memimage,
      dest: (handle) => void (target = surfaceOf(handle, pages[0])),
      source: (handle) => void (origin = surfaceOf(handle, pages[0])),
      getDest: () => handleOf(target),
      getSource: () => handleOf(origin),
      getDisplay: () => handleOf(shown),
      display() {
        autoDisplay = false;
        depths?.fill(Infinity);
        host.redraw?.(true);
      },
      autodisplay() {
        autoDisplay = true;
        host.redraw?.();
      },
      getAutoDisplay: () => (autoDisplay ? -1 : 0),
      screenWidth: (handle) => surfaceOf(handle).width,
      screenHeight: (handle) => surfaceOf(handle).height,
      pixelsize: (handle) => {
        const surface = surfaceOf(handle);
        return surface.isText ? 0 : surface.is32 ? 4 : 1;
      },
      defaultcolor: (handle) => surfaceOf(handle).fg,
      backgroundcolor: (handle) => surfaceOf(handle).bg,
      printmode,
      getPrintMode: (handle) => surfaceOf(handle).printMode,
      printwidth: (text, handle) => textWidth(surfaceOf(handle), text),
      font: setFont,
      withFont,
      getFont: (handle) => surfaceOf(handle).font,
      freefont,
      fontwidth: (font, handle) => fontOf(font, handle).width,
      fontheight: (font, handle) => fontOf(font, handle).height,
      screenChar,
      controlchr: (isOn) => void (controlChars = isOn !== false && isOn !== 'OFF'),
      mapunicode(code, unicode) {
        unicodeOf.set(code, unicode);
        host.redraw?.();
      },
      getControlchr: () => (controlChars ? 0 : -1),
    };

    return {
      statements,
      addFont,
      addImage: imageFromBytes,
      hasBlinkingText,
      glyphRows,
      render,
      reset,
      sizeInPixels,
      toBytes,
      toBmp,
      /** The surface that the monitor shows. */
      get shown() {
        return shown;
      },
      get target() {
        return target;
      },
      get isAutoDisplay() {
        return autoDisplay;
      },
      get mainPage() {
        return pages[0];
      },
      /** True for the screen and its pages, false for an image. */
      isPage: (surface) => surface === shown || pages.includes(surface),
      cursor: () => ({ row: target.isHolding ? Math.min(target.row + 1, target.bottom) : target.row, column: target.isHolding ? 1 : target.col }),
      columns: () => textColumns(target),
    };
  },
);
