# Air Strings

Create strings in mid-air with two pinching hands, then play them with your fingertips.
Runs entirely on your computer. Hand tracking uses Google's **pretrained** MediaPipe Hand
Landmarker; the gesture recognition, string physics and sound synthesis are written here.
No model is trained by this project.

## Run

```bash
./start.sh          # then open http://localhost:5173 in Chrome and press Start
```

Options: `--camera 1` (another webcam), `--rotate 90` (webcam turned on its side),
`--swap-hands` (if your left hand is labelled R).

## Setup (only on a new machine)

```bash
python3.11 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
curl -L -o backend/models/hand_landmarker.task \
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
cd frontend && npm install
```

## Gestures

| Do this | Result |
|---|---|
| Pinch both hands, pull apart, let go | New string (up to 12) |
| Sweep index/middle/ring/little fingertip through a string | Pluck |
| Pinch on a string and move | Move it |
| Pinch both ends of a string, pull or push | Stretch: the note changes |
| Drag a string into the delete circle, hold until full, release | Delete |

A pinch **on** an existing string grabs it, so start new strings a little away from others.
Click a string to get **− / +** (retune) and **Delete** buttons.

Keys: **H** hides all buttons (for recording), **Z** undoes the last string.

## Recording for TikTok

Press **Calibrate** once, then **H**, make the browser full screen (F11) and record the
9:16 area with OBS on a 1080×1920 canvas. Capture desktop audio, not the microphone.
A 1080p+ webcam helps: the 9:16 crop keeps only the middle third of a landscape frame.
Turning the webcam sideways and using `--rotate 90` keeps the whole sensor.

## How it works

```
Python: camera → crop 9:16 → mirror → MediaPipe → One Euro filter → pinch detection
          │  one WebSocket message = JPEG + landmarks (so they can never drift apart)
Browser: state machine → crossing detection → wave physics → canvas
                                            └→ Karplus–Strong → Web Audio
```

**Why this split.** Perception lives in Python. All string state lives in the browser, so
there is one source of truth. The browser acknowledges each frame and the server keeps at
most two in flight: when something is slow, frames are dropped instead of queuing into lag.

**Tracking** (`backend/landmark_processor.py`). A *One Euro filter* smooths hard when a
point is still and lightly when it moves fast. Hand identity follows position, because the
Left/Right label can flicker. A vanished hand is held for 0.2 s.

**Pinch** (`backend/gesture_recognizer.py`). Thumb–index gap ÷ palm length, measured on 3D
landmarks, so distance from the camera does not matter. Two thresholds (*hysteresis*:
close below 0.35, open above 0.60) plus a short debounce stop flickering.

**State machine** (`frontend/src/gestures/GestureStateMachine.ts`). Each hand gets a role
when its pinch closes (new anchor, grab, or used up) and keeps it until it opens. Fingers
move while opening, so anchors are read from 200 ms before the release. If a hand leaves
the view while stretching, the string is saved where it was last seen.

**Plucking** (`StringCollision.ts`). The finger's path since it was last clearly on one
side must intersect the string and end clearly on the other side. Touching or trembling
never fires; a fast swipe cannot skip over.

**Physics** (`physics/StringPhysics.ts`). The damped wave equation on 64 segments with
fixed ends. A pluck adds a triangle with its corner where you plucked, and the wave travels
from there. It runs at 3.5–8.5 Hz so you can see it.

**Sound** (`audio/KarplusStrong.ts`). Noise circulating in a delay line one period long,
averaged and slightly attenuated each pass. An all-pass filter provides the fractional
delay that keeps high notes in tune (tested within 8 cents). Pluck position and speed
shape the excitation.

**Notes** (`music/tuning.ts`). Length 180–1300 px maps linearly onto the chosen scale from
C3–C6 (or your custom list): longer is lower.

## Tuning the feel

`frontend/src/config.ts` (string limit, grab radius, cooldown…) and `backend/config.py`
(pinch thresholds, smoothing).

## Tests

```bash
(cd backend && .venv/bin/python -m unittest discover -s tests)
(cd frontend && npm test && npm run build)
python backend/main.py --source some_photo.jpg   # run without a webcam (use the venv python)
```

## Troubleshooting

- **"Waiting for backend…"**: the Python server is not running, or the page is not on port 5173.
- **Camera will not open**: close other apps using it, or try `--camera 1`.
- **Pinches stick or miss**: run Calibrate in your recording light.
- **Jittery or laggy**: add light. Dim rooms make webcams drop their frame rate.
