"""Localhost WebSocket server: camera -> MediaPipe -> gestures -> browser.

Binary message = uint32 LE header length | JSON header | JPEG bytes.
The browser acks each frame; we never queue more than one, so lag cannot build up.
"""
import argparse
import asyncio
import json
import logging
import struct
import time

import cv2
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from camera import Camera, to_portrait
from config import Config
from gesture_recognizer import GestureRecognizer
from hand_tracker import HandTracker
from landmark_processor import LandmarkProcessor

log = logging.getLogger("instrument")


class Pipeline:
    def __init__(self, cfg: Config, source: str | None):
        self.cfg = cfg
        self.tracker = HandTracker(cfg.swap_handedness)
        try:
            self.camera = Camera(cfg.camera_index, cfg.capture_width, cfg.capture_height, source)
        except Exception:
            self.tracker.close()
            raise
        self.processor = LandmarkProcessor(cfg.min_cutoff, cfg.beta, cfg.lost_hold_s)
        self.gestures = GestureRecognizer(cfg.pinch_on, cfg.pinch_off,
                                          cfg.pinch_on_frames, cfg.pinch_off_frames)
        self.seq = 0
        self.record = None
        if cfg.record_path:
            self.record = open(cfg.record_path, "a", buffering=1)
        self.logged_size = False

    def step(self) -> bytes | None:
        """One frame end to end (blocking; runs in a worker thread)."""
        self.seq, raw = self.camera.read(self.seq)
        if raw is None:
            return None
        t = time.monotonic()
        if not self.logged_size:
            log.info("camera delivers %dx%d", raw.shape[1], raw.shape[0])
            self.logged_size = True
        frame = to_portrait(raw, self.cfg.out_width, self.cfg.out_height, self.cfg.rotate)
        detections = self.tracker.detect(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB), int(t * 1000))
        hands = self.gestures.update(self.processor.update(detections, t))
        if self.record:
            self.record.write(json.dumps({"t": round(t, 3), "hands": hands}) + "\n")
        ok, jpg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, self.cfg.jpeg_quality])
        if not ok:
            return None
        header = json.dumps({
            "t": t,
            "width": self.cfg.out_width,
            "height": self.cfg.out_height,
            "inferenceMs": round((time.monotonic() - t) * 1000, 1),
            "hands": hands,
        }).encode()
        return struct.pack("<I", len(header)) + header + jpg.tobytes()

    def close(self):
        self.camera.close()
        self.tracker.close()
        if self.record:
            self.record.close()


class Server:
    def __init__(self, cfg: Config, source: str | None = None):
        self.cfg, self.source = cfg, source
        self.busy = False  # one client owns the camera at a time

    async def handle(self, ws):
        if self.busy:
            await ws.send(json.dumps({"type": "error", "message": "Already open in another tab."}))
            return
        self.busy = True
        pipeline = None
        stream = None
        inflight = asyncio.Semaphore(2)
        thresholds = None

        async def pump():
            while True:
                await inflight.acquire()
                packet = await asyncio.to_thread(pipeline.step)
                if pipeline.camera.error:
                    await ws.send(json.dumps({"type": "error", "message": pipeline.camera.error}))
                    await ws.send(json.dumps({"type": "camera", "on": False}))
                    return
                if packet is None:
                    inflight.release()
                    continue
                await ws.send(packet)

        async def stop():
            nonlocal stream, pipeline, inflight
            if stream:
                stream.cancel()
                await asyncio.gather(stream, return_exceptions=True)
                stream = None
            if pipeline:
                # A cancelled step() may still be running in its thread; give it time to finish.
                await asyncio.sleep(0.6)
                pipeline.close()
                pipeline = None
            inflight = asyncio.Semaphore(2)

        try:
            async for message in ws:
                try:
                    msg = json.loads(message)
                    kind = msg["type"]
                    if kind == "ack":
                        inflight.release()
                    elif kind == "start_camera" and (pipeline is None or pipeline.camera.error):
                        await stop()  # releases a failed camera before retrying
                        pipeline = await asyncio.to_thread(Pipeline, self.cfg, self.source)
                        if thresholds:
                            pipeline.gestures.set_thresholds(*thresholds)
                        stream = asyncio.create_task(pump())
                        await ws.send(json.dumps({"type": "camera", "on": True}))
                    elif kind == "stop_camera":
                        await stop()
                        await ws.send(json.dumps({"type": "camera", "on": False}))
                    elif kind == "set_thresholds":
                        thresholds = (float(msg["on"]), float(msg["off"]))
                        if pipeline:
                            pipeline.gestures.set_thresholds(*thresholds)
                except ConnectionClosed:
                    raise
                except Exception as exc:
                    log.exception("request failed")
                    await ws.send(json.dumps({"type": "error", "message": str(exc)}))
        except ConnectionClosed:
            pass
        finally:
            await stop()
            self.busy = False


async def run(cfg: Config, source: str | None):
    # Origin check: otherwise any website you visit could connect to localhost and watch you.
    origins = [f"http://{h}:{p}" for h in ("localhost", "127.0.0.1") for p in (5173, 4173)]
    async with serve(Server(cfg, source).handle, cfg.host, cfg.port, origins=origins,
                     max_size=1 << 16, compression=None):
        log.info("Tracking server on ws://%s:%d", cfg.host, cfg.port)
        await asyncio.Future()


def main():
    cfg = Config()
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--camera", type=int, default=cfg.camera_index)
    ap.add_argument("--rotate", type=int, choices=[0, 90, 180, 270], default=cfg.rotate)
    ap.add_argument("--swap-hands", action="store_true", help="invert left/right labels")
    ap.add_argument("--source", help="image/video file instead of a webcam (testing)")
    ap.add_argument("--record", help="append hand measurements (no video) to this file")
    args = ap.parse_args()
    cfg.record_path = args.record
    cfg.camera_index, cfg.rotate = args.camera, args.rotate
    cfg.swap_handedness ^= args.swap_hands
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        asyncio.run(run(cfg, args.source))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
