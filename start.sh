#!/usr/bin/env bash
# Starts the tracking backend and the web interface. Ctrl+C stops both.
# Extra arguments go to the backend, e.g. ./start.sh --camera 1
set -e
cd "$(dirname "$0")"
[ -x backend/.venv/bin/python ] || { echo "Run the setup steps in README.md first."; exit 1; }
[ -d frontend/node_modules ] || { echo "Run 'npm install' in frontend/ first."; exit 1; }
backend/.venv/bin/python backend/main.py "$@" &
BACKEND=$!
trap 'kill $BACKEND 2>/dev/null' EXIT
echo "Open http://localhost:5173"
cd frontend && npm run dev
