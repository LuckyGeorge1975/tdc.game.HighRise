"""Erzeugt den Pixel-Spritebogen und die Profile der HighRise-Figurengalerie (Pillow)."""
import json
from pathlib import Path
from PIL import Image, ImageDraw

GAME = Path(__file__).resolve().parents[1] / "game"
# Fiktive Profile. Kleidung, Hautfarbe und Frisur sind individuelle Gestaltungsmerkmale.
# Name, Alter, Geschlecht, Herkunft, Haut, Haare, Oberteil, Hose, Frisur, Accessoire
PROFILES = [
    ("Mina", 9, "Mädchen", "Japan", "#e7ae81", "#211e32", "#ee7e9d", "#424d79", "bob", "bag"),
    ("Amir", 10, "Junge", "Jordanien", "#c18460", "#252735", "#79bd64", "#43546d", "curl", ""),
    ("Robin", 12, "nichtbinär", "Kanada", "#deb590", "#8b452a", "#d9a95e", "#475581", "cap", ""),
    ("Lina", 15, "Mädchen", "Deutschland", "#f0bf99", "#9d563a", "#73c7c1", "#4b4d77", "long", "bag"),
    ("Mateo", 16, "Junge", "Kolumbien", "#a7654a", "#272337", "#db7869", "#2f5073", "short", ""),
    ("Noor", 17, "nichtbinär", "Niederlande", "#e9c2a0", "#5a445b", "#9c8ae5", "#4b527a", "crop", "glasses"),
    ("Sade", 19, "Frau", "Nigeria", "#81523d", "#211d30", "#efaf55", "#5d486f", "curl", "bag"),
    ("Hana", 21, "Frau", "Südkorea", "#dd9e75", "#252739", "#8cbdea", "#43567c", "bob", ""),
    ("Elif", 24, "Frau", "Türkei", "#ca9167", "#754e72", "#db925d", "#50446e", "scarf", "bag"),
    ("Ari", 25, "nichtbinär", "Neuseeland", "#9a6446", "#272132", "#71caa6", "#3b5671", "crop", "glasses"),
    ("Ilya", 26, "Mann", "Ukraine", "#f2bc99", "#8d694a", "#78aed9", "#4d5774", "short", "bag"),
    ("Diego", 27, "Mann", "Mexiko", "#c17c50", "#36263b", "#c782c9", "#555271", "cap", ""),
    ("Priya", 29, "Frau", "Indien", "#ad7051", "#221f2f", "#e58592", "#4c425f", "long", "glasses"),
    ("Jo", 30, "nichtbinär", "Australien", "#edbc91", "#a44d44", "#88b981", "#424d72", "bob", "bag"),
    ("Kenji", 33, "Mann", "Brasilien", "#c58d64", "#292433", "#d6bb6d", "#4d5575", "short", "glasses"),
    ("Amina", 35, "Frau", "Marokko", "#be8057", "#436680", "#9e87d6", "#424d71", "scarf", ""),
    ("Rafael", 37, "Mann", "Portugal", "#d09573", "#634031", "#6dbdc5", "#434867", "crop", "beard"),
    ("Mei", 40, "Frau", "Singapur", "#deb292", "#38314c", "#e2965f", "#3b526c", "bob", "bag"),
    ("Sam", 42, "nichtbinär", "Vereinigtes Königreich", "#8d583f", "#332537", "#dc827d", "#514b72", "curl", "glasses"),
    ("Kojo", 44, "Mann", "Ghana", "#744936", "#232131", "#89af66", "#404962", "short", "beard"),
    ("Inés", 46, "Frau", "Spanien", "#e7b086", "#745343", "#9e9fe4", "#654d67", "long", ""),
    ("Lea", 48, "Frau", "Schweiz", "#f0c49f", "#ba7048", "#66b6b0", "#475979", "crop", "glasses"),
    ("Sami", 52, "Mann", "Tunesien", "#bd7951", "#6c605f", "#73afdc", "#615270", "short", "beard"),
    ("Alex", 55, "nichtbinär", "USA", "#b68160", "#aca2a7", "#dfa768", "#52587c", "cap", "glasses"),
    ("Yara", 58, "Frau", "Libanon", "#cf9872", "#a090a0", "#85b379", "#494965", "long", "bag"),
    ("Omar", 62, "Mann", "Ägypten", "#aa6e4f", "#b9a2a3", "#aa8ccd", "#4b5675", "short", "beard"),
    ("Edda", 67, "Frau", "Island", "#f2c5a5", "#d6c6d2", "#da798d", "#52587f", "bob", "glasses"),
    ("Thanh", 70, "Mann", "Vietnam", "#c79167", "#c8bbc2", "#75b5ac", "#53516f", "cap", ""),
    ("Cris", 74, "nichtbinär", "Chile", "#ca8d64", "#e0cfd1", "#d6b471", "#555d80", "curl", "glasses"),
    ("Zola", 79, "Frau", "Südafrika", "#80513c", "#d4bbc7", "#8a9cd8", "#574761", "scarf", "bag"),
]
W, H, FRAMES = 16, 24, 6
INK = "#282535"


def sprite(profile, frame):
    _, age, _, _, skin, hair, shirt, trousers, cut, detail = profile
    img = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(img)
    child = 3 if age < 13 else int(age < 18)
    walking = 1 <= frame <= 4
    stride = (-2, -1, 2, 1)[frame - 1] if walking else 0
    y = 2 + child + int(walking and frame % 2 == 0)
    d.ellipse((2, 21, 13, 23), fill=(18, 19, 30, 95))
    if cut in ("long", "scarf"):
        d.rounded_rectangle((3, y, 12, y + 13), radius=3, fill=hair, outline=INK)
    for x, swing in ((6, stride), (9, -stride)):
        d.line((x, 17, x + swing, 21), fill=INK, width=3)
        d.line((x, 17, x + swing, 20), fill=trousers, width=2)
        d.rectangle((x + swing - 1, 21, x + swing + 1, 21), fill=INK)
    d.line((4, y + 8, 3 - stride // 2, 16), fill=INK, width=3)
    d.line((11, y + 8, 12 + stride // 2, 16), fill=INK, width=3)
    d.point((3 - stride // 2, 16), fill=skin)
    d.point((12 + stride // 2, 16), fill=skin)
    d.rounded_rectangle((4, y + 7, 11, 18), radius=2, fill=shirt, outline=INK)
    d.line((6, y + 9, 6, 16), fill=shirt)
    if detail == "bag":
        d.line((9, y + 8, 6, 16), fill="#594452")
        d.rectangle((3, 15, 5, 18), fill="#a16b52", outline=INK)
    d.rounded_rectangle((4, y, 11, y + 8), radius=2, fill=skin, outline=INK)
    d.rectangle((5, y + 1, 10, y + 2), fill=hair)
    d.line((5, y + 2, 5, y + (6 if cut in ("bob", "scarf") else 4)), fill=hair)
    if cut == "curl":
        for x in (4, 7, 10):
            d.rectangle((x, y - 1, x + 1, y + 2), fill=hair)
    if cut == "cap":
        d.rectangle((4, y - 1, 11, y + 1), fill=shirt, outline=INK)
        d.line((9, y + 2, 13, y + 2), fill=INK)
    if cut == "scarf":
        d.line((10, y + 2, 10, y + 7), fill=hair)
        d.line((5, y + 8, 11, y + 8), fill=hair)
    d.point((7, y + 4), fill=INK)
    d.point((10, y + 4), fill=INK)
    if detail == "glasses":
        d.line((6, y + 4, 10, y + 4), fill=INK)
        d.point((8, y + 5), fill=INK)
    if detail == "beard":
        d.line((7, y + 7, 10, y + 7), fill=hair)
    if frame == 5:
        d.line((5, y + 10, 10, y + 11), fill=INK)
    return img


atlas = Image.new("RGBA", (FRAMES * W, len(PROFILES) * H))
for row, profile in enumerate(PROFILES):
    for frame in range(FRAMES):
        atlas.paste(sprite(profile, frame), (frame * W, row * H))
atlas.save(GAME / "residents.png", optimize=True)
metadata = [{"name": n, "age": a, "gender": g, "origin": o} for n, a, g, o, *_ in PROFILES]
(GAME / "resident-profiles.js").write_text(
    "// Erzeugt von scripts/generate-residents.py.\nexport const residentProfiles = "
    + json.dumps(metadata, ensure_ascii=False, indent=2) + ";\n",
    encoding="utf-8",
)
