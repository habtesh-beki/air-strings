"""Thin wrapper over MediaPipe's *pretrained* HandLandmarker. Nothing here is custom-trained."""
from dataclasses import dataclass
from pathlib import Path

import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision

MODEL_PATH = Path(__file__).parent / "models" / "hand_landmarker.task"


@dataclass
class Detection:
    label: str             # "Left" or "Right" (the user's own hand)
    score: float
    landmarks: np.ndarray  # (21, 2) normalised to the image, x right, y down
    world: np.ndarray      # (21, 3) metres, hand-centred: distances independent of the camera


class HandTracker:
    def __init__(self, swap_handedness: bool = False):
        if not MODEL_PATH.exists():
            raise FileNotFoundError(f"Missing {MODEL_PATH}. See README, 'Setup'.")
        self.swap = swap_handedness
        self._landmarker = vision.HandLandmarker.create_from_options(
            vision.HandLandmarkerOptions(
                base_options=BaseOptions(model_asset_path=str(MODEL_PATH)),
                # VIDEO mode tracks between frames instead of re-detecting every time.
                running_mode=vision.RunningMode.VIDEO,
                num_hands=2,
                min_hand_detection_confidence=0.6,
                min_hand_presence_confidence=0.5,
                min_tracking_confidence=0.5,
            )
        )
        self._last_ts = -1

    def detect(self, rgb: np.ndarray, timestamp_ms: int) -> list[Detection]:
        """`rgb` must already be mirrored (selfie view)."""
        timestamp_ms = max(timestamp_ms, self._last_ts + 1)  # MediaPipe needs strictly increasing
        self._last_ts = timestamp_ms
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        result = self._landmarker.detect_for_video(image, timestamp_ms)
        out = []
        for lm, world, handed in zip(result.hand_landmarks, result.hand_world_landmarks, result.handedness):
            label = handed[0].category_name
            if self.swap:
                label = "Right" if label == "Left" else "Left"
            out.append(Detection(
                label=label,
                score=handed[0].score,
                landmarks=np.array([[p.x, p.y] for p in lm], dtype=np.float32),
                world=np.array([[p.x, p.y, p.z] for p in world], dtype=np.float32),
            ))
        return out

    def close(self):
        self._landmarker.close()
