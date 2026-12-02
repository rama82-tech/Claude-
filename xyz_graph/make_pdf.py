"""Build xyz_report.pdf: the complete result as a printable PDF.

Pages: summary, 3D graph A (n = 1..100), 3D graph B (values <= 100),
side and top views, the numbers used, and the full 100-row table.
"""
import tempfile
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (Image, PageBreak, Paragraph, SimpleDocTemplate,
                                Spacer, Table, TableStyle)

OUT = Path(__file__).parent
TMP = Path(tempfile.mkdtemp())
RAMP = ["#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0",
        "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"]
INK, INK2, GRID, ORANGE = "#191919", "#666666", "#ececec", "#f47230"
cmap = LinearSegmentedColormap.from_list("blue", RAMP)


def is_prime(k):
    if k < 2:
        return False
    i = 2
    while i * i <= k:
        if k % i == 0:
            return False
        i += 1
    return True


primes, composites, k = [], [], 2
while len(primes) < 100 or len(composites) < 100:
    (primes if is_prime(k) else composites).append(k)
    k += 1
primes, composites = primes[:100], composites[:100]
X = list(range(1, 101))
P100 = [p for p in primes if p <= 100]
C100 = [c for c in composites if c <= 100]
nB = len(P100)
XB, YB, ZB = X[:nB], C100[:nB], P100[:nB]


# ---------- chart images ----------
def graph3d(xs, ys, zs, labels, path, dz):
    fig = plt.figure(figsize=(8, 6.4), dpi=220)
    ax = fig.add_subplot(projection="3d")
    ax.plot(xs, ys, zs, color="#84b9f3", lw=1.2)
    sc = ax.scatter(xs, ys, zs, c=xs, cmap=cmap, s=24 if len(xs) > 50 else 40,
                    depthshade=False, edgecolors="white", linewidths=0.6)
    for i in labels:
        ax.text(xs[i], ys[i], zs[i] + dz, f"({xs[i]}, {ys[i]}, {zs[i]})",
                fontsize=8, color=INK)
    ax.set_xlabel("x — natural number (n)", color=INK2, labelpad=8)
    ax.set_ylabel("y — n-th composite", color=INK2, labelpad=8)
    ax.set_zlabel("z — n-th prime", color=INK2, labelpad=8)
    for a in (ax.xaxis, ax.yaxis, ax.zaxis):
        a.pane.set_facecolor("white"); a.pane.set_edgecolor("#e0e0e0")
        a._axinfo["grid"]["color"] = GRID
    ax.tick_params(colors=INK2, labelsize=8)
    ax.view_init(elev=22, azim=-58)
    cb = fig.colorbar(sc, ax=ax, shrink=0.55, pad=0.1)
    cb.set_label("n", color=INK2); cb.ax.tick_params(colors=INK2, labelsize=8)
    fig.savefig(path, bbox_inches="tight", facecolor="white"); plt.close(fig)


def flat(ax):
    ax.grid(color=GRID); ax.set_axisbelow(True)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    for s in ("left", "bottom"):
        ax.spines[s].set_color("#bbbbbb")
    ax.tick_params(colors=INK2, labelsize=9)


graph3d(X, composites, primes, (0, 24, 49, 74, 99), TMP / "a.png", 20)
graph3d(XB, YB, ZB, (0, 12, 24), TMP / "b.png", 5)

fig, ax = plt.subplots(figsize=(8, 4.6), dpi=220)
ax.plot(X, primes, color=RAMP[4], lw=2, label="z — n-th prime")
ax.plot(X, composites, color=ORANGE, lw=2, label="y — n-th composite")
ax.plot(X, X, color="#9c9c9c", lw=1.5, ls="--", label="x — n")
ax.text(101, primes[-1], " 541", color=INK, va="center", fontsize=9)
ax.text(101, composites[-1], " 133", color=INK, va="center", fontsize=9)
ax.set_xlabel("x — natural number (n)", color=INK2); ax.set_ylabel("value", color=INK2)
ax.legend(frameon=False, labelcolor=INK2, loc="upper left"); flat(ax)
fig.savefig(TMP / "side.png", bbox_inches="tight", facecolor="white"); plt.close(fig)

fig, ax = plt.subplots(figsize=(8, 4.6), dpi=220)
sc = ax.scatter(composites, primes, c=X, cmap=cmap, s=22, edgecolors="white", linewidths=0.5)
ax.set_xlabel("y — n-th composite", color=INK2); ax.set_ylabel("z — n-th prime", color=INK2)
flat(ax); cb = fig.colorbar(sc, ax=ax); cb.set_label("n", color=INK2)
fig.savefig(TMP / "top.png", bbox_inches="tight", facecolor="white"); plt.close(fig)

# ---------- PDF ----------
ss = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=ss["Title"], fontSize=22, leading=27,
                    textColor=colors.HexColor(INK), spaceAfter=6)
H2 = ParagraphStyle("H2", parent=ss["Heading2"], fontSize=15, leading=19,
                    textColor=colors.HexColor(INK), spaceBefore=4, spaceAfter=8)
BODY = ParagraphStyle("B", parent=ss["Normal"], fontSize=10.5, leading=15,
                      textColor=colors.HexColor(INK))
NOTE = ParagraphStyle("N", parent=BODY, fontSize=9.5, leading=13,
                      textColor=colors.HexColor(INK2))
SUB = ParagraphStyle("S", parent=NOTE, alignment=TA_CENTER, fontSize=11)
MONO = ParagraphStyle("M", parent=NOTE, fontName="Courier", fontSize=9, leading=13)

W = A4[0] - 36 * mm


def img(path, width=W):
    from reportlab.lib.utils import ImageReader
    iw, ih = ImageReader(str(path)).getSize()
    return Image(str(path), width=width, height=width * ih / iw)


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8); canvas.setFillColor(colors.HexColor(INK2))
    canvas.drawString(18 * mm, 10 * mm, "3D graph: x = natural, y = composite, z = prime")
    canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
    canvas.restoreState()


story = [
    Paragraph("3D graph: x = natural, y = composite, z = prime", H1),
    Paragraph("Each point is (x, y, z) = (n, the n-th composite number, the n-th prime number).", SUB),
    Spacer(1, 10 * mm),
    Paragraph("Summary", H2),
]
stats = [["100", "25", "25", "74", "541", "133"],
         ["points in\ngraph A", "points in\ngraph B", "primes\n≤ 100",
          "composites\n≤ 100", "the 100th\nprime", "the 100th\ncomposite"]]
st = Table(stats, colWidths=[W / 6] * 6)
st.setStyle(TableStyle([
    ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 18),
    ("FONT", (0, 1), (-1, 1), "Helvetica", 8.5),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor(INK)),
    ("TEXTCOLOR", (0, 1), (-1, 1), colors.HexColor(INK2)),
    ("ALIGN", (0, 0), (-1, -1), "CENTER"),
    ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#e0e0e0")),
    ("LINEAFTER", (0, 0), (-2, -1), 0.6, colors.HexColor("#e0e0e0")),
    ("TOPPADDING", (0, 0), (-1, 0), 10), ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
]))
story += [st, Spacer(1, 8 * mm)]
for t in [
    "<b>x — natural numbers:</b> 1, 2, 3, …, 100",
    "<b>y — composite numbers</b> (more than two divisors): 4, 6, 8, 9, 10, 12, …",
    "<b>z — prime numbers</b> (exactly two divisors): 2, 3, 5, 7, 11, 13, …",
    "1 is neither prime nor composite, so it appears only on the x axis.",
]:
    story.append(Paragraph("• " + t, BODY))
story += [
    Spacer(1, 6 * mm),
    Paragraph("Two readings of “up to 100”", H2),
    Paragraph("<b>Graph A — n = 1 to 100.</b> Pairs the first 100 numbers of each sequence: "
              "100 points from (1, 4, 2) to (100, 133, 541).", BODY),
    Spacer(1, 3 * mm),
    Paragraph("<b>Graph B — every value 100 or less.</b> Only 25 primes are 100 or less, "
              "so the pairing stops at 25 points: from (1, 4, 2) to (25, 38, 97).", BODY),
    Spacer(1, 6 * mm),
    Paragraph("Key observation", H2),
    Paragraph("Primes grow much faster than composites. By n = 100 the prime (541) is about "
              "4 times the composite (133). Most numbers are composite, so the n-th composite "
              "stays close to n, while primes become rarer and spread further apart.", BODY),
    PageBreak(),

    Paragraph("Graph A — n = 1 to 100 (100 points)", H2), img(TMP / "a.png"),
    Paragraph("Shading runs from light blue (n = 1) to dark blue (n = 100).", NOTE),
    PageBreak(),

    Paragraph("Graph B — all values ≤ 100 (25 points)", H2), img(TMP / "b.png"),
    Paragraph("These are rows 1 to 25 of the table, where every x, y and z is 100 or less.", NOTE),
    PageBreak(),

    Paragraph("Side view: how y and z grow with n", H2), img(TMP / "side.png"),
    Spacer(1, 6 * mm),
    Paragraph("Top view: composite (y) against prime (z)", H2), img(TMP / "top.png"),
    PageBreak(),

    Paragraph("The numbers used", H2),
    Paragraph("<b>All 25 primes ≤ 100</b>", BODY),
    Paragraph(", ".join(map(str, P100)), MONO), Spacer(1, 5 * mm),
    Paragraph("<b>All 74 composites ≤ 100</b>", BODY),
    Paragraph(", ".join(map(str, C100)), MONO), Spacer(1, 5 * mm),
    Paragraph("<b>First 100 primes</b> (z values of graph A)", BODY),
    Paragraph(", ".join(map(str, primes)), MONO), Spacer(1, 5 * mm),
    Paragraph("<b>First 100 composites</b> (y values of graph A)", BODY),
    Paragraph(", ".join(map(str, composites)), MONO),
    PageBreak(),

    Paragraph("Full data table (100 points)", H2),
    Paragraph("Shaded rows (1 to 25) are the points of graph B.", NOTE),
    Spacer(1, 3 * mm),
]

# table: two side-by-side blocks of 50 rows -> fits on one page
hdr = ["n", "x", "y (comp.)", "z (prime)"]
data = [hdr + [""] + hdr]
for i in range(50):
    l, r = i, i + 50
    data.append([X[l], X[l], composites[l], primes[l], "",
                 X[r], X[r], composites[r], primes[r]])
cw = [(W - 6 * mm) / 8] * 4
tbl = Table(data, colWidths=cw + [6 * mm] + cw, repeatRows=1)
style = [
    ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8.5),
    ("FONT", (0, 1), (-1, -1), "Helvetica", 8.5),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor(INK2)),
    ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
    ("TOPPADDING", (0, 0), (-1, -1), 1.6), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.6),
    ("LINEBELOW", (0, 0), (3, 0), 0.8, colors.HexColor("#bbbbbb")),
    ("LINEBELOW", (5, 0), (8, 0), 0.8, colors.HexColor("#bbbbbb")),
]
for row in range(1, 51):
    if row % 2 == 0:
        style.append(("BACKGROUND", (5, row), (8, row), colors.HexColor("#f6f6f6")))
    style.append(("BACKGROUND", (0, row), (3, row),
                  colors.HexColor("#e3effc") if row <= nB else
                  (colors.HexColor("#f6f6f6") if row % 2 == 0 else colors.white)))
tbl.setStyle(TableStyle(style))
story.append(tbl)

doc = SimpleDocTemplate(str(OUT / "xyz_report.pdf"), pagesize=A4,
                        leftMargin=18 * mm, rightMargin=18 * mm,
                        topMargin=16 * mm, bottomMargin=18 * mm,
                        title="3D graph: x = natural, y = composite, z = prime",
                        author="")
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print("wrote", OUT / "xyz_report.pdf")
