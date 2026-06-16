#!/usr/bin/env bash
# start_backend.sh — Run the FastAPI backend in development mode
set -e

cd "$(dirname "$0")/backend"

echo "📦 Installing Python dependencies..."
pip install -r requirements.txt -q

echo "🚀 Starting backend on http://localhost:8000"
echo "   API docs: http://localhost:8000/docs"
echo ""
uvicorn main:app --reload --port 8000 --log-level info
