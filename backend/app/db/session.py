from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import settings

if settings.database_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
    engine_options = {}
    pool_class = None
else:
    connect_args = {
        "connect_timeout": settings.db_connect_timeout,
        "options": f"-c statement_timeout={settings.db_statement_timeout_ms}",
    }
    engine_options = {
        "pool_pre_ping": True,
        "pool_recycle": settings.db_pool_recycle,
        "pool_size": settings.db_pool_size,
        "max_overflow": settings.db_max_overflow,
    }
    pool_class = None
    url = make_url(settings.database_url)
    host = url.host or ""
    supabase_pooler = host.endswith("pooler.supabase.com") and url.port == 6543
    neon_pooler = host.endswith(".neon.tech") and "-pooler." in host
    if supabase_pooler or neon_pooler:
        # A transaction pooler already pools connections. NullPool rejects
        # sizing options, prepared statements do not survive a connection
        # being handed to another client, and PgBouncer refuses the
        # statement_timeout startup option.
        pool_class = NullPool
        engine_options = {}
        connect_args = {
            "connect_timeout": settings.db_connect_timeout,
            "prepare_threshold": None,
        }

engine_options["connect_args"] = connect_args
if pool_class is not None:
    engine_options["poolclass"] = pool_class
engine = create_engine(
    settings.database_url,
    **engine_options,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
