"""All backend tuning knobs in one place."""
from dataclasses import dataclass


@dataclass
class Config:
    host: str = "127.0.0.1"   # localhost only: this socket streams your webcam
    port: int = 8765
    camera_index: int = 0
    capture_width: int = 1920  # requested; the camera may give less
    capture_height: int = 1080
    rotate: int = 0            # 90/180/270 if you physically turn the webcam
    out_width: int = 720       # 9:16 frame sent to the browser
    out_height: int = 1280
    jpeg_quality: int = 72
    # Pinch thresholds: thumb-index distance / palm length. Two values = hysteresis.
    pinch_on: float = 0.35
    pinch_off: float = 0.60
    pinch_on_frames: int = 2
    pinch_off_frames: int = 4
    # One Euro filter
    min_cutoff: float = 1.6
    beta: float = 6.0
    lost_hold_s: float = 0.20  # keep a vanished hand this long before dropping it
    # We detect on a mirrored (selfie) frame, where this model reports the opposite hand
    # (checked on MediaPipe's sample photo), so swapping is the correct default.
    swap_handedness: bool = True
    record_path: str | None = None  # debugging: hand numbers only, never images
