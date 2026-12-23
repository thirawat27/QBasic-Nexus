'use strict';

/** Colour constants of $COLOR:0 (attribute) and $COLOR:32 (RRGGBB, always opaque). */

const TEXT_COLORS = (
  'Black Blue Green Cyan Red Magenta Brown White Gray LightBlue LightGreen LightCyan ' +
  'LightRed LightMagenta Yellow BrightWhite Blink'
).split(' ');

const RGB_COLORS = (
  'AliceBlue:f0f8ff Almond:efdecd AntiqueBrass:cd9575 AntiqueWhite:faebd7 Apricot:fdd9b5 ' +
  'Aqua:00ffff Aquamarine:7fffd4 Asparagus:87a96b AtomicTangerine:ffa474 Azure:f0ffff ' +
  'BananaMania:fae7b5 Beaver:9f8170 Beige:f5f5dc Bisque:ffe4c4 Bittersweet:fd7c6e ' +
  'Black:000000 BlanchedAlmond:ffebcd BlizzardBlue:ace5ee Blue:0000ff BlueBell:a2a2d0 ' +
  'BlueGray:6699cc BlueGreen:0d98ba BlueViolet:8a2be2 Blush:de5d83 BrickRed:cb4154 ' +
  'Brown:a52a2a BurlyWood:deb887 BurntOrange:ff7f49 BurntSienna:ea7e5d CadetBlue:5f9ea0 ' +
  'Canary:ffff99 CaribbeanGreen:1cd3a2 CarnationPink:ffaacc Cerise:dd4492 Cerulean:1dacd6 ' +
  'ChartReuse:7fff00 Chestnut:bc5d58 Chocolate:d2691e Copper:dd9475 Coral:ff7f50 ' +
  'Cornflower:9aceeb CornflowerBlue:6495ed Cornsilk:fff8dc CottonCandy:ffbcd9 ' +
  'CrayolaAquamarine:78dbe2 CrayolaBlue:1f75fe CrayolaBlueViolet:7366bd CrayolaBrown:b4674d ' +
  'CrayolaCadetBlue:b0b7c6 CrayolaForestGreen:6dae81 CrayolaGold:e7c697 ' +
  'CrayolaGoldenrod:fcd975 CrayolaGray:95918c CrayolaGreen:1cac78 CrayolaGreenYellow:f0e891 ' +
  'CrayolaIndigo:5d76cb CrayolaLavender:fcb4d5 CrayolaMagenta:f664af CrayolaMaroon:c8385a ' +
  'CrayolaMidnightBlue:1a4876 CrayolaOrange:ff7538 CrayolaOrangeRed:ff2b2b ' +
  'CrayolaOrchid:e6a8d7 CrayolaPlum:8e4585 CrayolaRed:ee204d CrayolaSalmon:ff9baa ' +
  'CrayolaSeaGreen:9fe2bf CrayolaSilver:cdc5c2 CrayolaSkyBlue:80daeb ' +
  'CrayolaSpringGreen:eceabe CrayolaTann:faa76c CrayolaThistle:ebc7df CrayolaViolet:926eae ' +
  'CrayolaYellow:fce883 CrayolaYellowGreen:c5e384 Crimson:dc143c Cyan:00ffff ' +
  'Dandelion:fddb6d DarkBlue:00008b DarkCyan:008b8b DarkGoldenRod:b8860b DarkGray:a9a9a9 ' +
  'DarkGreen:006400 DarkKhaki:bdb76b DarkMagenta:8b008b DarkOliveGreen:556b2f ' +
  'DarkOrange:ff8c00 DarkOrchid:9932cc DarkRed:8b0000 DarkSalmon:e9967a DarkSeaGreen:8fbc8f ' +
  'DarkSlateBlue:483d8b DarkSlateGray:2f4f4f DarkTurquoise:00ced1 DarkViolet:9400d3 ' +
  'DeepPink:ff1493 DeepSkyBlue:00bfff Denim:2b6cc4 DesertSand:efcdb8 DimGray:696969 ' +
  'DodgerBlue:1e90ff Eggplant:6e5160 ElectricLime:ceff1d Fern:71bc78 FireBrick:b22222 ' +
  'Floralwhite:fffaf0 ForestGreen:228b22 Fuchsia:c364c5 FuzzyWuzzy:cc6666 Gainsboro:dcdcdc ' +
  'GhostWhite:f8f8ff Gold:ffd700 GoldenRod:daa520 GrannySmithApple:a8e4a0 Gray:808080 ' +
  'Green:008000 GreenBlue:1164b4 GreenYellow:adff2f HoneyDew:f0fff0 HotMagenta:ff1dce ' +
  'HotPink:ff69b4 Inchworm:b2ec5d IndianRed:cd5c5c Indigo:4b0082 Ivory:fffff0 ' +
  'JazzberryJam:ca3767 JungleGreen:3bb08f Khaki:f0e68c LaserLemon:fefe22 Lavender:e6e6fa ' +
  'LavenderBlush:fff0f5 LawnGreen:7cfc00 LemonChiffon:fffacd LemonYellow:fff44f ' +
  'LightBlue:add8e6 LightCoral:f08080 LightCyan:e0ffff LightGoldenRodYellow:fafad2 ' +
  'LightGray:d3d3d3 LightGreen:90ee90 LightPink:ffb6c1 LightSalmon:ffa07a ' +
  'LightSeaGreen:20b2aa LightSkyBlue:87cefa LightSlateGray:778899 LightSteelBlue:b0c4de ' +
  'LightYellow:ffffe0 Lime:00ff00 LimeGreen:32cd32 Linen:faf0e6 MacaroniAndCheese:ffbd88 ' +
  'Magenta:ff00ff MagicMint:aaf0d1 Mahogany:cd4a4c Maize:edd19c Manatee:979aaa ' +
  'MangoTango:ff8243 Maroon:800000 Mauvelous:ef98aa MediumAquamarine:66cdaa ' +
  'MediumBlue:0000cd MediumOrchid:ba55d3 MediumPurple:9370db MediumSeaGreen:3cb371 ' +
  'MediumSlateBlue:7b68ee MediumSpringGreen:00fa9a MediumTurquoise:48d1cc ' +
  'MediumVioletRed:c71585 Melon:fdbcb4 MidnightBlue:191970 MintCream:f5fffa ' +
  'MistyRose:ffe4e1 Moccasin:ffe4b5 MountainMeadow:30ba8f Mulberry:c54b8c ' +
  'NavajoWhite:ffdead Navy:000080 NavyBlue:1974d2 NeonCarrot:ffa343 OldLace:fdf5e6 ' +
  'Olive:808000 OliveDrab:6b8e23 OliveGreen:bab86c Orange:ffa500 OrangeRed:ff4500 ' +
  'OrangeYellow:f8d568 Orchid:da70d6 OuterSpace:414a4c OutrageousOrange:ff6e4a ' +
  'PacificBlue:1ca9c9 PaleGoldenRod:eee8aa PaleGreen:98fb98 PaleTurquoise:afeeee ' +
  'PaleVioletRed:db7093 PapayaWhip:ffefd5 Peach:ffcfab PeachPuff:ffdab9 Periwinkle:c5d0e6 ' +
  'Peru:cd853f PiggyPink:fddde6 PineGreen:158078 Pink:ffc0cb PinkFlamingo:fc74fd ' +
  'PinkSherbet:f78fa7 Plum:dda0dd PowderBlue:b0e0e6 Purple:800080 PurpleHeart:7442c8 ' +
  'PurpleMountainsMajesty:9d81ba PurplePizzazz:fe4eda RadicalRed:ff496c RawSienna:d68a59 ' +
  'RawUmber:714b23 RazzleDazzleRose:ff48d0 Razzmatazz:e3256b Red:ff0000 RedOrange:ff5349 ' +
  'RedViolet:c0448f RobinsEggBlue:1fcecb RosyBrown:bc8f8f RoyalBlue:4169e1 ' +
  'RoyalPurple:7851a9 SaddleBrown:8b4513 Salmon:fa8072 SandyBrown:f4a460 Scarlet:fc2847 ' +
  'ScreaminGreen:76ff7a SeaGreen:2e8b57 SeaShell:fff5ee Sepia:a5694f Shadow:8a795d ' +
  'Shamrock:45cea2 ShockingPink:fb7efd Sienna:a0522d Silver:c0c0c0 SkyBlue:87ceeb ' +
  'SlateBlue:6a5acd SlateGray:708090 Snow:fffafa SpringGreen:00ff7f SteelBlue:4682b4 ' +
  'Sunglow:ffcf48 SunsetOrange:fd5e53 Tann:d2b48c Teal:008080 TealBlue:18a7b5 ' +
  'Thistle:d8bfd8 TickleMePink:fc89ac Timberwolf:dbd7d2 Tomato:ff6347 ' +
  'TropicalRainForest:17806d Tumbleweed:deaa88 Turquoise:40e0d0 TurquoiseBlue:77dde7 ' +
  'UnmellowYellow:ffff66 Violet:ee82ee VioletBlue:324ab2 VioletRed:f75394 ' +
  'VividTangerine:ffa089 VividViolet:8f509d Wheat:f5deb3 White:ffffff Whitesmoke:f5f5f5 ' +
  'WildBlueYonder:a2add0 WildStrawberry:ff43a4 WildWatermelon:fc6c85 Wisteria:cda4de ' +
  'Yellow:ffff00 YellowGreen:9acd32 YellowOrange:ffae42'
).split(' ');

/** The CONST lines of a colour set, for the names that the source uses. */
function colorConstants(set, source) {
  const used = new Set(source.toUpperCase().match(/[A-Z][A-Z0-9]*/g));
  const lines =
    set === 32
      ? RGB_COLORS.map((entry) => entry.split(':')).map(([name, rgb]) => [name, `~& = ${parseInt('ff' + rgb, 16)}`])
      : TEXT_COLORS.map((name, index) => [name, `~%% = ${index}`]);
  return lines
    .filter(([name]) => used.has(name.toUpperCase()))
    .map(([name, value]) => `CONST ${name}${value}`)
    .join(': ');
}

module.exports = { colorConstants };
