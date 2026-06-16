"""
db/database.py
--------------
Sets up the async SQLite database engine using SQLAlchemy.
All tables are created on app startup via `init_db()`.
"""

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

# SQLite file lives next to this project; swap the URL for Postgres in prod
DATABASE_URL = "sqlite+aiosqlite:///./agentic_monitor.db"

# echo=True logs every SQL statement — handy during dev, turn off in prod
engine = create_async_engine(DATABASE_URL, echo=False)

# Session factory — each request gets its own session via the `get_db` dependency
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    """Shared declarative base that all ORM models inherit from."""
    pass


async def init_db() -> None:
    """Create all tables if they don't already exist."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def get_db():
    """
    FastAPI dependency — yields a database session and ensures it's closed
    after the request finishes, even if an exception is raised.
    """
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
