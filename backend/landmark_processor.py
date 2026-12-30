"""Stable identity for each hand, jitter filtering, and short tracking-loss recovery."""
import math
from dataclasses import dataclass, field

import numpy as np

SIDES = ("left", "right")


class OneEuroFilter:
    """Adaptive low-pass: heavy smoothing when still (no jitter), light when fast (no lag)."""

    def __init__(self, min_cutoff: float, beta: float, d_cutoff: float = 1.0):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.x = None
        self.dx = None
        self.t = 0.0

    @staticmethod
    def _alpha(cutoff, dt):
        tau = 1.0 / (2 * math.pi * cutoff)
        return 1.0 / (1.0 + tau / dt)

    def __call__(self, x: np.ndarray, t: float) -> np.ndarray:
        if self.x is None:
            self.x, self.dx, self.t = x.copy(), np.zeros_like(x), t
            return x
        dt = max(t - self.t, 1e-3)
        a_d = self._alpha(self.d_cutoff, dt)
        self.dx = a_d * (x - self.x) / dt + (1 - a_d) * self.dx
        a = self._alpha(self.min_cutoff + self.beta * np.abs(self.dx), dt)
        self.x = a * x + (1 - a) * self.x
        self.t = t
        return self.x.copy()


@dataclass
class Track:
    filter: OneEuroFilter
    landmarks: np.ndarray
    world: np.ndarray
    last_seen: float
    fresh: bool = field(default=True)  # False while coasting through a dropout


class LandmarkProcessor:
    """Assigns detections to a 'left' and a 'right' slot.

    MediaPipe's handedness label can flicker for a frame. Position continuity is more
    reliable, so an existing track claims the nearest detection; the label only decides
    where a newly appeared hand goes.
    """
    MAX_JUMP = 0.35  # normalised distance a wrist may move between frames

    def __init__(self, min_cutoff=1.6, beta=6.0, lost_hold_s=0.2):
        self.params = (min_cutoff, beta)
        self.lost_hold_s = lost_hold_s
        self.tracks: dict[str, Track] = {}

    def update(self, detections, t: float) -> dict[str, Track]:
        detections = detections[:2]
        pairs = sorted(
            (float(np.linalg.norm(d.landmarks[0] - tr.landmarks[0])), side, i)
            for side, tr in self.tracks.items() for i, d in enumerate(detections)
        )
        assigned: dict[str, int] = {}
        for dist, side, i in pairs:
            if dist <= self.MAX_JUMP and side not in assigned and i not in assigned.values():
                assigned[side] = i

        leftover = [i for i in range(len(detections)) if i not in assigned.values()]
        if len(leftover) == 2 and detections[leftover[0]].label == detections[leftover[1]].label:
            # Same label twice: in a mirrored view the user's left hand is on the left.
            a, b = sorted(leftover, key=lambda i: detections[i].landmarks[0, 0])
            assigned["left"], assigned["right"] = a, b
            leftover = []
        for i in leftover:
            side = detections[i].label.lower()
            if side in assigned:
                side = "right" if side == "left" else "left"
            if side not in assigned:
                assigned[side] = i
                self.tracks.pop(side, None)  # a new hand must not inherit old filter state

        for side in SIDES:
            if side in assigned:
                d = detections[assigned[side]]
                tr = self.tracks.get(side)
                if tr is None:
                    tr = self.tracks[side] = Track(OneEuroFilter(*self.params), d.landmarks, d.world, t)
                tr.landmarks = tr.filter(d.landmarks, t)
                tr.world, tr.last_seen, tr.fresh = d.world, t, True
            elif side in self.tracks:
                self.tracks[side].fresh = False
                if t - self.tracks[side].last_seen > self.lost_hold_s:
                    del self.tracks[side]
        return self.tracks
