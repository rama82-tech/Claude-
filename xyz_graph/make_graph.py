"""3D graph of (x, y, z) = (n, n-th composite, n-th prime) for n = 1..100.

Outputs:
  xyz_3d_graph.png   - static image (matplotlib)
  xyz_3d_graph.html  - interactive, rotatable graph (plotly, works offline)
  xyz_data.csv       - the 100 data points
"""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
import plotly.graph_objects as go

N = 100
OUT = Path(__file__).parent

# Sequential single-hue blue ramp (light -> dark) for n
RAMP = ["#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0",
        "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"]
INK, INK2 = "#191919", "#666666"


def is_prime(k: int) -> bool:
    if k < 2:
        return False
    i = 2
    while i * i <= k:
        if k % i == 0:
            return False
        i += 1
    return True


primes, composites, k = [], [], 2
while len(primes) < N or len(composites) < N:
    (primes if is_prime(k) else composites).append(k)
    k += 1

xs = list(range(1, N + 1))   # natural numbers
ys = composites[:N]          # composite numbers
zs = primes[:N]              # prime numbers

# ---- CSV ----
with open(OUT / "xyz_data.csv", "w") as f:
    f.write("n,x_natural,y_composite,z_prime\n")
    for n, x, y, z in zip(xs, xs, ys, zs):
        f.write(f"{n},{x},{y},{z}\n")

# ---- PNG (matplotlib) ----
cmap = LinearSegmentedColormap.from_list("blue", RAMP)
fig = plt.figure(figsize=(12, 9), dpi=200)
ax = fig.add_subplot(projection="3d")
ax.plot(xs, ys, zs, color="#84b9f3", linewidth=1.2, alpha=0.8)
sc = ax.scatter(xs, ys, zs, c=xs, cmap=cmap, s=26, depthshade=False,
                edgecolors="white", linewidths=0.6)
for i in (0, 24, 49, 74, 99):  # selective labels, not every point
    ax.text(xs[i], ys[i], zs[i] + 18, f"({xs[i]}, {ys[i]}, {zs[i]})",
            fontsize=8, color=INK)
ax.set_xlabel("x  — natural number (n)", color=INK2, labelpad=10)
ax.set_ylabel("y  — n-th composite", color=INK2, labelpad=10)
ax.set_zlabel("z  — n-th prime", color=INK2, labelpad=10)
for axis in (ax.xaxis, ax.yaxis, ax.zaxis):
    axis.pane.set_facecolor("white")
    axis.pane.set_edgecolor("#e0e0e0")
    axis._axinfo["grid"]["color"] = "#ececec"
ax.tick_params(colors=INK2, labelsize=8)
ax.view_init(elev=22, azim=-58)
cb = fig.colorbar(sc, ax=ax, shrink=0.55, pad=0.08)
cb.set_label("n", color=INK2)
cb.ax.tick_params(colors=INK2, labelsize=8)
ax.set_title("3D graph: x = natural numbers, y = composite numbers, z = prime numbers\n"
             "point n = (n, n-th composite, n-th prime), n = 1 … 100",
             color=INK, fontsize=12, pad=14)
fig.savefig(OUT / "xyz_3d_graph.png", bbox_inches="tight", facecolor="white")

# ---- HTML (plotly, interactive) ----
colorscale = [[i / (len(RAMP) - 1), c] for i, c in enumerate(RAMP)]
pfig = go.Figure()
pfig.add_trace(go.Scatter3d(
    x=xs, y=ys, z=zs, mode="lines",
    line=dict(color="#84b9f3", width=2), hoverinfo="skip", showlegend=False))
pfig.add_trace(go.Scatter3d(
    x=xs, y=ys, z=zs, mode="markers",
    marker=dict(size=4.5, color=xs, colorscale=colorscale,
                line=dict(color="white", width=1),
                colorbar=dict(title="n", thickness=12, len=0.6)),
    customdata=list(zip(ys, zs)),
    hovertemplate="n = %{x}<br>x (natural) = %{x}<br>"
                  "y (composite) = %{customdata[0]}<br>"
                  "z (prime) = %{customdata[1]}<extra></extra>",
    showlegend=False))
axis_style = dict(gridcolor="#ececec", zerolinecolor="#d0d0d0",
                  backgroundcolor="white", color=INK2)
pfig.update_layout(
    title=dict(text="3D graph: x = natural numbers, y = composite numbers, "
                    "z = prime numbers<br><sup>point n = (n, n-th composite, "
                    "n-th prime), n = 1 … 100 · drag to rotate, scroll to zoom, "
                    "hover a point for values</sup>",
               font=dict(color=INK)),
    scene=dict(xaxis=dict(title="x — natural number (n)", **axis_style),
               yaxis=dict(title="y — n-th composite", **axis_style),
               zaxis=dict(title="z — n-th prime", **axis_style),
               camera=dict(eye=dict(x=1.6, y=-1.6, z=0.9))),
    paper_bgcolor="white", margin=dict(l=0, r=0, t=80, b=0),
    font=dict(family="system-ui, sans-serif"))
pfig.write_html(OUT / "xyz_3d_graph.html", include_plotlyjs=True, full_html=True)

print("composites:", ys[:10], "...", ys[-1])
print("primes:", zs[:10], "...", zs[-1])
