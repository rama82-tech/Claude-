"""Master timeline: t (seconds) -> float RGB frame."""
import scenes_a as A
try:
    import scenes_b as B
except ImportError:
    B = None
DUR = 21.2

def frame(t):
    if t < 1.60:
        return A.s1(t)
    if t < 7.20:
        return A.s2_s3(t, city_fn=(B.city_frame if B else None))
    return B.frame(t)
