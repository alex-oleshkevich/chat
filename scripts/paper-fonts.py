"""Makes resources/fonts, the fonts of PDF files, from the open fonts of Google.

The renderer of PDF cannot use one file for all weights, as browsers do with public/fonts, so every weight has its own.
Run: uv run --no-project --with fonttools --with brotli scripts/paper-fonts.py
"""

import io
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from urllib.request import urlopen

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FONTS = [
    "caveat/Caveat[wght]",
    "cormorant/Cormorant[wght]",
    "cormorant/Cormorant-Italic[wght]",
    "geist/Geist[wght]",
    "golostext/GolosText[wght]",
    "inter/Inter[opsz,wght]",
    "jetbrainsmono/JetBrainsMono[wght]",
    "literata/Literata[opsz,wght]",
    "lora/Lora[wght]",
    "lora/Lora-Italic[wght]",
    "manrope/Manrope[wght]",
    "montserrat/Montserrat[wght]",
    "notoemoji/NotoEmoji[wght]",
    "nunito/Nunito[wght]",
    "onest/Onest[wght]",
    "oswald/Oswald[wght]",
    "playfairdisplay/PlayfairDisplay[wght]",
    "playfairdisplay/PlayfairDisplay-Italic[wght]",
    "rubik/Rubik[wght]",
    "unbounded/Unbounded[wght]",
]
WEIGHTS = (400, 500, 600, 700, 800)
# Latin with Vietnamese, Greek, Cyrillic, punctuation, money, arrows, mathematics, shapes of list marks and a few marks.
LETTERS = [
    *range(0x20, 0x180), 0x1A0, 0x1A1, 0x1AF, 0x1B0, *range(0x218, 0x21C), 0x2BB, 0x2BC, 0x2C6, 0x2DA, 0x2DC,
    *range(0x300, 0x30A), 0x323, *range(0x370, 0x400), *range(0x400, 0x530), *range(0x1E9E, 0x1EFA),
    *range(0x2000, 0x2090), *range(0x20A0, 0x20C0), 0x2116, 0x2122, *range(0x2150, 0x215F), *range(0x2190, 0x219A),
    *range(0x2202, 0x2266), *range(0x25A0, 0x2600), 0x2605, 0x2713, 0x2717,
]  # fmt: skip
TARGET = Path(__file__).parent.parent / "resources/fonts"


def make(path: str) -> None:
    emoji = path.startswith("notoemoji")
    address = path.replace("[", "%5B").replace("]", "%5D")
    data = urlopen(f"https://raw.githubusercontent.com/google/fonts/main/ofl/{address}.ttf").read()
    file = path.split("/")[1].split("[")[0]
    italic = file.endswith("-Italic")

    for weight in WEIGHTS[: 1 if emoji else None]:
        font = TTFont(io.BytesIO(data))
        axes = {axis.axisTag: axis for axis in font["fvar"].axes}
        if weight > axes["wght"].maxValue:
            continue
        place = {"wght": weight} | ({"opsz": axes["opsz"].minValue} if "opsz" in axes else {})
        font = instancer.instantiateVariableFont(font, place)
        family = font["name"].getBestFamilyName()

        options = subset.Options(layout_features=["*"], name_IDs=["*"], drop_tables=["meta", "DSIG"])
        cut = subset.Subsetter(options)
        cut.populate(unicodes=[letter for letter in font.getBestCmap() if letter > 0x7F] if emoji else LETTERS)
        cut.subset(font)

        bold = weight == 700
        style = " ".join([*["Bold"] * bold, *["Italic"] * italic]) or "Regular"
        names = font["name"]
        names.names = [name for name in names.names if name.nameID in (0, 13, 14)]
        for number, text in {1: family, 2: style, 4: f"{family} {weight} {style}", 6: f"{file}-{weight}"}.items():
            names.setName(text, number, 3, 1, 0x409)
        font["OS/2"].usWeightClass = weight
        font["OS/2"].fsSelection = font["OS/2"].fsSelection & ~0x61 | bold << 5 | italic | (style == "Regular") << 6
        font["head"].macStyle = bold | italic << 1
        font.flavor = "woff2"
        font.save(TARGET / f"{file}-{weight}.woff2")


if __name__ == "__main__":
    TARGET.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(8) as pool:
        list(pool.map(make, FONTS))
