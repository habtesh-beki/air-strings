"""Custom pinch recognition built on top of the landmarks (independent of MediaPipe)."""
from collections import deque

import numpy as np

WRIST, THUMB_TIP, INDEX_TIP, MIDDLE_MCP = 0, 4, 8, 9


def pinch_ratio(world: np.ndarray) -> float:
    """Thumb-index gap divided by palm length.

    Dividing by the hand's own size makes one threshold work near or far from the camera;
    3D world landmarks make it hold up when the hand is tilted.
    """
    palm = float(np.linalg.norm(world[MIDDLE_MCP] - world[WRIST]))
    if palm < 1e-6:
        return 10.0
    return float(np.linalg.norm(world[THUMB_TIP] - world[INDEX_TIP])) / palm


class PinchDetector:
    """Hysteresis + debounce: closing needs ratio < on, opening needs ratio > off,
    and either must persist for a few frames."""

    def __init__(self, on=0.25, off=0.42, on_frames=2, off_frames=2):
        self.on, self.off = on, off
        self.on_frames, self.off_frames = on_frames, off_frames
        self.pinching = False
        self._count = 0
        self.history: deque[float] = deque(maxlen=5)

    def set_thresholds(self, on: float, off: float):
        self.on, self.off = on, max(off, on + 0.08)

    def update(self, ratio: float) -> bool:
        self.history.append(ratio)
        ratio = float(np.median(list(self.history)[-3:]))  # reject single-frame spikes
        wants_change = ratio > self.off if self.pinching else ratio < self.on
        self._count = self._count + 1 if wants_change else 0
        if self._count >= (self.off_frames if self.pinching else self.on_frames):
            self.pinching = not self.pinching
            self._count = 0
        return self.pinching

    def reset(self):
        self.pinching, self._count = False, 0
        self.history.clear()


class GestureRecognizer:
    def __init__(self, on=0.25, off=0.42, on_frames=2, off_frames=2):
        args = (on, off, on_frames, off_frames)
        self.detectors = {"left": PinchDetector(*args), "right": PinchDetector(*args)}

    def set_thresholds(self, on, off):
        for d in self.detectors.values():
            d.set_thresholds(on, off)

    def update(self, tracks) -> dict:
        """Turn tracks into the JSON the browser consumes."""
        hands = {}
        for side, det in self.detectors.items():
            tr = tracks.get(side)
            if tr is None:
                det.reset()
                continue
            ratio = pinch_ratio(tr.world)
            if tr.fresh:  # a coasting hand keeps its last pinch state
                det.update(ratio)
            hands[side] = {
                "landmarks": [[round(float(x), 4), round(float(y), 4)] for x, y in tr.landmarks],
                "pinching": det.pinching,
                "ratio": round(ratio, 3),
                "stale": not tr.fresh,
            }
        return hands
