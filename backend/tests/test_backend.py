import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from camera import to_portrait
from gesture_recognizer import PinchDetector, pinch_ratio
from hand_tracker import Detection
from landmark_processor import LandmarkProcessor


def det(label, x):
    lm = np.full((21, 2), 0.5, np.float32)
    lm[:, 0] = x
    return Detection(label, 0.9, lm, np.zeros((21, 3), np.float32))


class PinchTests(unittest.TestCase):
    def test_ratio_is_scale_invariant(self):
        w = np.zeros((21, 3))
        w[9] = [0, 0.1, 0]
        w[4] = [0.02, 0, 0]
        self.assertAlmostEqual(pinch_ratio(w), pinch_ratio(w * 3), places=6)
        self.assertAlmostEqual(pinch_ratio(w), 0.2, places=6)

    def test_hysteresis_holds_in_the_band(self):
        p = PinchDetector()
        for _ in range(5):
            p.update(0.1)
        self.assertTrue(p.pinching)
        for _ in range(10):
            p.update(0.45)  # between on and off
        self.assertTrue(p.pinching)
        for _ in range(8):
            p.update(0.8)
        self.assertFalse(p.pinching)

    def test_single_frame_spike_ignored(self):
        p = PinchDetector()
        for r in (0.9, 0.9, 0.05, 0.9, 0.9):
            p.update(r)
        self.assertFalse(p.pinching)


class ProcessorTests(unittest.TestCase):
    def test_label_flicker_does_not_swap_hands(self):
        p = LandmarkProcessor()
        p.update([det("Left", 0.2), det("Right", 0.8)], 0.0)
        tracks = p.update([det("Right", 0.21), det("Left", 0.79)], 0.033)
        self.assertLess(tracks["left"].landmarks[0, 0], 0.5)

    def test_dropout_is_held_then_released(self):
        p = LandmarkProcessor(lost_hold_s=0.2)
        p.update([det("Left", 0.2)], 0.0)
        self.assertFalse(p.update([], 0.1)["left"].fresh)
        self.assertNotIn("left", p.update([], 0.4))


class CameraTests(unittest.TestCase):
    def test_portrait_crop_and_mirror(self):
        frame = np.zeros((720, 1280, 3), np.uint8)
        frame[:, 640:] = 255  # right half white
        out = to_portrait(frame, 720, 1280)
        self.assertEqual(out.shape, (1280, 720, 3))
        self.assertGreater(out[640, 50, 0], 200)  # mirrored: white now on the left


if __name__ == "__main__":
    unittest.main()
