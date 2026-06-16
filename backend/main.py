"""
main.py — FastAPI application entry point.
Run: uvicorn main:app --reload --port 8000
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from db.database import init_db
from routes.agents import router as agents_router
from routes.events import router as events_router
from routes.preprocessing import router as preprocessing_router
from routes.monitor import router as monitor_router
from core.monitor.scheduler import scheduler


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 1. Ensure DB tables exist
    await init_db()
    # 2. Start polling loops for all agents that are already active
    await scheduler.start_all()
    yield
    # 3. Graceful shutdown — cancel all polling loops
    await scheduler.stop_all()


app = FastAPI(
    title="Agentic Monitor API",
    version="0.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(agents_router,        prefix="/api")
app.include_router(events_router,        prefix="/api")
app.include_router(preprocessing_router, prefix="/api")
app.include_router(monitor_router,       prefix="/api")


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "agentic-monitor",
        "version": "0.3.0",
        "active_monitors": len(scheduler.all_statuses()),
    }
