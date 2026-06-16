#!/usr/bin/env bash
# start_frontend.sh — Run the React frontend in development mode
set -e

cd "$(dirname "$0")/frontend"

echo "📦 Installing npm dependencies..."
npm install -q

echo "🚀 Starting frontend on http://localhost:5173"
echo ""
npm run dev
