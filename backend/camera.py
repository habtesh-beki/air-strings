"""Capture in a background thread and keep only the newest frame: old frames are latency."""
import threading
import time

import cv2
import numpy as np


def to_portrait(frame: np.ndarray, out_w: int, out_h: int, rotate: int = 0) -> np.ndarray:
    """Rotate, centre-crop to the output aspect ratio, resize and mirror."""
    if rotate:
        frame = np.rot90(frame, k=(rotate // 90) % 4)
    h, w = frame.shape[:2]
    target = out_w / out_h
    if w / h > target:
        cw = int(round(h * target))
        x = (w - cw) // 2
        frame = frame[:, x:x + cw]
    else:
        ch = int(round(w / target))
        y = (h - ch) // 2
        frame = frame[y:y + ch]
    frame = cv2.resize(frame, (out_w, out_h), interpolation=cv2.INTER_LINEAR)
    return cv2.flip(frame, 1)  # mirror: moving right moves right on screen


class Camera:
    def __init__(self, index: int, width: int, height: int, source: str | None = None):
        self.source = source
        if source:  # still image or video file, used for testing without a webcam
            self._still = cv2.imread(source)
            self._cap = None if self._still is not None else cv2.VideoCapture(source)
        else:
            self._still = None
            self._cap = cv2.VideoCapture(index)
            self._cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
            self._cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
            self._cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
            self._cap.set(cv2.CAP_PROP_FPS, 30)
            self._cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        if self._cap is not None and not self._cap.isOpened():
            raise RuntimeError(f"Cannot open camera {source or index}. Is another app using it?")
        self._frame = None
        self._seq = 0
        self._cond = threading.Condition()
        self._running = True
        self.error: str | None = None
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def _loop(self):
        failures = 0
        while self._running:
            if self._still is not None:
                ok, frame = True, self._still
                time.sleep(1 / 30)
            else:
                ok, frame = self._cap.read()
                if self.source:
                    if not ok:
                        self._cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    time.sleep(1 / 30)
            if not ok:
                failures += 1
                if failures > 60:
                    self.error = "Camera stopped delivering frames."
                    break
                time.sleep(0.02)
                continue
            failures = 0
            with self._cond:
                self._frame, self._seq = frame, self._seq + 1
                self._cond.notify_all()

    def read(self, after_seq: int, timeout: float = 0.5):
        """Block until a frame newer than `after_seq` exists. Returns (seq, frame or None)."""
        with self._cond:
            self._cond.wait_for(lambda: self._seq > after_seq, timeout)
            if self._seq > after_seq:
                return self._seq, self._frame
            return after_seq, None

    def close(self):
        self._running = False
        self._thread.join(timeout=2)
        if self._cap is not None and not self._thread.is_alive():
            self._cap.release()
