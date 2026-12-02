"""Complete result: 3D graph of x = natural, y = composite, z = prime.

Two readings of "up to 100" are both shown:
  A. n = 1..100   -> 100 points (n, n-th composite, n-th prime)
  B. values <= 100 -> 25 points (only 25 primes are <= 100, so pairing stops at n = 25)

Outputs (next to this script):
  xyz_complete.png      - 2x2 panel: both 3D graphs + two side views
  xyz_report.html       - full report: interactive graphs, side views, full table
"""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
import plotly.graph_objects as go
from plotly.subplots import make_subplots
from plotly.offline import get_plotlyjs

OUT = Path(__file__).parent
RAMP = ["#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0",
        "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"]
INK, INK2, GRID = "#191919", "#666666", "#ececec"
ORANGE = "#f47230"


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

# Version B: only values <= 100
P100 = [p for p in primes if p <= 100]            # 25 primes
C100 = [c for c in composites if c <= 100]        # 74 composites
nB = min(len(P100), len(C100))                    # 25
XB, YB, ZB = X[:nB], C100[:nB], P100[:nB]

# ---------------- PNG: 2x2 panel ----------------
cmap = LinearSegmentedColormap.from_list("blue", RAMP)
fig = plt.figure(figsize=(16, 13), dpi=180)


def style3d(ax, title):
    ax.set_xlabel("x — natural (n)", color=INK2, labelpad=8)
    ax.set_ylabel("y — composite", color=INK2, labelpad=8)
    ax.set_zlabel("z — prime", color=INK2, labelpad=8)
    for a in (ax.xaxis, ax.yaxis, ax.zaxis):
        a.pane.set_facecolor("white"); a.pane.set_edgecolor("#e0e0e0")
        a._axinfo["grid"]["color"] = GRID
    ax.tick_params(colors=INK2, labelsize=8)
    ax.set_title(title, color=INK, fontsize=12)
    ax.view_init(elev=22, azim=-58)


ax = fig.add_subplot(2, 2, 1, projection="3d")
ax.plot(X, composites, primes, color="#84b9f3", lw=1.2)
ax.scatter(X, composites, primes, c=X, cmap=cmap, s=20, depthshade=False,
           edgecolors="white", linewidths=0.5)
for i in (0, 49, 99):
    ax.text(X[i], composites[i], primes[i] + 20,
            f"({X[i]}, {composites[i]}, {primes[i]})", fontsize=8, color=INK)
style3d(ax, "A. n = 1 … 100  (100 points)")

ax = fig.add_subplot(2, 2, 2, projection="3d")
ax.plot(XB, YB, ZB, color="#84b9f3", lw=1.2)
ax.scatter(XB, YB, ZB, c=XB, cmap=cmap, s=34, depthshade=False,
           edgecolors="white", linewidths=0.6)
for i in (0, 12, 24):
    ax.text(XB[i], YB[i], ZB[i] + 5, f"({XB[i]}, {YB[i]}, {ZB[i]})",
            fontsize=8, color=INK)
style3d(ax, "B. all values ≤ 100  (25 points)")


def style2d(ax, title, ylabel):
    ax.set_title(title, color=INK, fontsize=12)
    ax.set_xlabel("x — natural number (n)", color=INK2)
    ax.set_ylabel(ylabel, color=INK2)
    ax.grid(color=GRID); ax.set_axisbelow(True)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    for s in ("left", "bottom"):
        ax.spines[s].set_color("#bbbbbb")
    ax.tick_params(colors=INK2, labelsize=9)


ax = fig.add_subplot(2, 2, 3)
ax.plot(X, primes, color=RAMP[4], lw=2, label="z — n-th prime")
ax.plot(X, composites, color=ORANGE, lw=2, label="y — n-th composite")
ax.plot(X, X, color="#9c9c9c", lw=1.5, ls="--", label="x — n")
ax.text(101, primes[-1], " prime 541", color=INK, va="center", fontsize=9)
ax.text(101, composites[-1], " composite 133", color=INK, va="center", fontsize=9)
ax.legend(frameon=False, labelcolor=INK2, loc="upper left")
style2d(ax, "Side view: how y and z grow with n", "value")

ax = fig.add_subplot(2, 2, 4)
sc = ax.scatter(composites, primes, c=X, cmap=cmap, s=22,
                edgecolors="white", linewidths=0.5)
ax.set_title("Top view: composite (y) vs prime (z)", color=INK, fontsize=12)
ax.set_xlabel("y — n-th composite", color=INK2); ax.set_ylabel("z — n-th prime", color=INK2)
ax.grid(color=GRID); ax.set_axisbelow(True)
for s in ("top", "right"):
    ax.spines[s].set_visible(False)
ax.tick_params(colors=INK2, labelsize=9)
cb = fig.colorbar(sc, ax=ax, shrink=0.8); cb.set_label("n", color=INK2)

fig.suptitle("3D graph: x = natural numbers, y = composite numbers, z = prime numbers",
             color=INK, fontsize=16, y=0.98)
fig.tight_layout(rect=(0, 0, 1, 0.96))
fig.savefig(OUT / "xyz_complete.png", facecolor="white")

# ---------------- HTML report ----------------
colorscale = [[i / (len(RAMP) - 1), c] for i, c in enumerate(RAMP)]
axis_style = dict(gridcolor=GRID, backgroundcolor="white", color=INK2)


def fig3d(xs, ys, zs, title):
    f = go.Figure()
    f.add_trace(go.Scatter3d(x=xs, y=ys, z=zs, mode="lines",
                             line=dict(color="#84b9f3", width=2),
                             hoverinfo="skip", showlegend=False))
    f.add_trace(go.Scatter3d(
        x=xs, y=ys, z=zs, mode="markers",
        marker=dict(size=4.5, color=xs, colorscale=colorscale,
                    line=dict(color="white", width=1),
                    colorbar=dict(title="n", thickness=12, len=0.6)),
        hovertemplate="n = %{x}<br>x (natural) = %{x}<br>y (composite) = %{y}"
                      "<br>z (prime) = %{z}<extra></extra>", showlegend=False))
    f.update_layout(
        title=dict(text=title, font=dict(color=INK, size=15)),
        scene=dict(xaxis=dict(title="x — natural (n)", **axis_style),
                   yaxis=dict(title="y — composite", **axis_style),
                   zaxis=dict(title="z — prime", **axis_style),
                   camera=dict(eye=dict(x=1.6, y=-1.6, z=0.9)), aspectmode="cube"),
        height=620, margin=dict(l=0, r=0, t=50, b=0), paper_bgcolor="white",
        font=dict(family="system-ui, sans-serif"))
    return f


figA = fig3d(X, composites, primes, "A. n = 1 … 100 (100 points)")
figB = fig3d(XB, YB, ZB, "B. All values ≤ 100 (25 points)")

figS = make_subplots(rows=1, cols=2, horizontal_spacing=0.1,
                     subplot_titles=("Side view: y and z against n",
                                     "Top view: composite vs prime"))
for ys, name, color, dash in ((primes, "z — n-th prime", RAMP[4], None),
                              (composites, "y — n-th composite", ORANGE, None),
                              (X, "x — n", "#9c9c9c", "dash")):
    figS.add_trace(go.Scatter(x=X, y=ys, name=name, mode="lines",
                              line=dict(color=color, width=2, dash=dash),
                              hovertemplate="n = %{x}<br>%{y}<extra>" + name + "</extra>"),
                   row=1, col=1)
figS.add_trace(go.Scatter(x=composites, y=primes, mode="markers", showlegend=False,
                          marker=dict(size=7, color=X, colorscale=colorscale,
                                      line=dict(color="white", width=1)),
                          customdata=X,
                          hovertemplate="n = %{customdata}<br>composite = %{x}"
                                        "<br>prime = %{y}<extra></extra>"),
               row=1, col=2)
figS.update_xaxes(gridcolor=GRID, color=INK2, zeroline=False)
figS.update_yaxes(gridcolor=GRID, color=INK2, zeroline=False)
figS.update_xaxes(title_text="x — natural number (n)", row=1, col=1)
figS.update_yaxes(title_text="value", row=1, col=1)
figS.update_xaxes(title_text="y — n-th composite", row=1, col=2)
figS.update_yaxes(title_text="z — n-th prime", row=1, col=2)
figS.update_layout(height=460, plot_bgcolor="white", paper_bgcolor="white",
                   hovermode="closest", margin=dict(l=50, r=20, t=50, b=50),
                   legend=dict(orientation="h", y=1.18, x=0, font=dict(color=INK2)),
                   font=dict(family="system-ui, sans-serif"))


def div(f, did):
    return f.to_html(include_plotlyjs=False, full_html=False, div_id=did,
                     config={"displaylogo": False, "responsive": True})


rows = "\n".join(
    f"<tr{' class=\"in\"' if n <= nB else ''}><td>{n}</td><td>{n}</td>"
    f"<td>{c}</td><td>{p}</td></tr>"
    for n, c, p in zip(X, composites, primes))

html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>3D graph: natural, composite and prime numbers</title>
<style>
 :root {{ --ink:#191919; --ink2:#666; --line:#e6e6e6; --page:#f9f9f9; --card:#fff; --accent:#257de0; }}
 * {{ box-sizing:border-box; }}
 body {{ margin:0; background:var(--page); color:var(--ink);
        font:15px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }}
 main {{ max-width:1100px; margin:0 auto; padding:32px 20px 60px; }}
 h1 {{ font-size:28px; margin:0 0 6px; }}
 h2 {{ font-size:19px; margin:0 0 10px; }}
 .sub {{ color:var(--ink2); margin:0 0 24px; }}
 .card {{ background:var(--card); border:1px solid var(--line); border-radius:12px;
         padding:20px; margin:0 0 20px; }}
 .stats {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:12px; }}
 .stat {{ border:1px solid var(--line); border-radius:10px; padding:12px 14px; background:#fff; }}
 .stat b {{ display:block; font-size:24px; }}
 .stat span {{ color:var(--ink2); font-size:13px; }}
 .seq {{ font-family:ui-monospace,Menlo,Consolas,monospace; font-size:13px;
        color:var(--ink2); word-break:break-word; }}
 .tabs button {{ font:inherit; border:1px solid var(--line); background:#fff;
        padding:6px 14px; border-radius:8px; cursor:pointer; margin-right:6px; }}
 .tabs button[aria-pressed=true] {{ background:var(--ink); color:#fff; border-color:var(--ink); }}
 .tablewrap {{ max-height:520px; overflow:auto; border:1px solid var(--line); border-radius:8px; }}
 table {{ border-collapse:collapse; width:100%; font-variant-numeric:tabular-nums; }}
 th, td {{ padding:6px 12px; text-align:right; border-bottom:1px solid var(--line); }}
 th {{ position:sticky; top:0; background:#fff; color:var(--ink2); font-weight:600; }}
 tr.in td:first-child {{ box-shadow:inset 3px 0 0 var(--accent); }}
 .note {{ color:var(--ink2); font-size:13px; }}
 ul {{ margin:6px 0 0; padding-left:20px; }}
</style></head>
<body><main>
<h1>3D graph: x = natural, y = composite, z = prime</h1>
<p class="sub">Each point is (x, y, z) = (n, the n-th composite number, the n-th prime number).
Drag a 3D graph to rotate it, scroll to zoom, hover a point to read its values.</p>

<section class="card">
 <h2>Summary</h2>
 <div class="stats">
  <div class="stat"><b>100</b><span>points in graph A (n = 1 … 100)</span></div>
  <div class="stat"><b>25</b><span>points in graph B (all values ≤ 100)</span></div>
  <div class="stat"><b>25</b><span>primes ≤ 100</span></div>
  <div class="stat"><b>74</b><span>composites ≤ 100</span></div>
  <div class="stat"><b>541</b><span>the 100th prime</span></div>
  <div class="stat"><b>133</b><span>the 100th composite</span></div>
 </div>
 <ul>
  <li><b>x</b> natural numbers: 1, 2, 3, …, 100</li>
  <li><b>y</b> composite numbers (more than two divisors): 4, 6, 8, 9, 10, 12, …</li>
  <li><b>z</b> prime numbers (exactly two divisors): 2, 3, 5, 7, 11, 13, …</li>
  <li>1 is neither prime nor composite, so it appears only on the x axis.</li>
 </ul>
</section>

<section class="card">
 <h2>3D graphs</h2>
 <div id="wrapA">{div(figA, "gA")}</div>
 <div id="wrapB">{div(figB, "gB")}</div>
 <p class="note">Graph A pairs the first 100 of each sequence, so y reaches 133 and z reaches 541.
 Graph B keeps every value at or below 100. Only 25 primes are ≤ 100, so it stops at the 25th point, (25, 38, 97).</p>
</section>

<section class="card">
 <h2>Side and top views</h2>
 {div(figS, "gS")}
 <p class="note">Primes grow much faster than composites: by n = 100 the prime is about 4 times the composite.
 Composites are dense (most numbers are composite), so the n-th composite stays close to n.</p>
</section>

<section class="card">
 <h2>The numbers used</h2>
 <p><b>All 25 primes ≤ 100</b></p>
 <p class="seq">{", ".join(map(str, P100))}</p>
 <p><b>All 74 composites ≤ 100</b></p>
 <p class="seq">{", ".join(map(str, C100))}</p>
</section>

<section class="card">
 <h2>Full data table (100 points)</h2>
 <p class="note">Rows 1 to 25 (marked with a blue edge) are the points of graph B.</p>
 <div class="tablewrap"><table>
  <thead><tr><th>n</th><th>x (natural)</th><th>y (composite)</th><th>z (prime)</th></tr></thead>
  <tbody>
{rows}
  </tbody></table></div>
</section>
</main>
</body></html>"""

html = html.replace("<title>", "<script>" + get_plotlyjs() + "</script>\n<title>", 1)
(OUT / "xyz_report.html").write_text(html, encoding="utf-8")
print("done:", len(P100), "primes <=100,", len(C100), "composites <=100")
