"""Prepare a new production database, interactively.

Run from ``backend``:  python -m scripts.setup_production

Creates the tables, one administrator and, if wanted, the public demo tenant.
The connection string and password are typed at hidden prompts; neither is
printed or saved. Rerunning is safe: existing records are left alone.
"""

import getpass
import os
import re
import secrets
import sys
from pathlib import Path

MIN_PASSWORD = 12


def _ask(label: str) -> str:
    while True:
        value = input(f"{label}: ").strip()
        if value:
            return value


def _ask_password() -> str:
    while True:
        password = getpass.getpass(f"Admin password ({MIN_PASSWORD}+ characters, hidden): ")
        if len(password) < MIN_PASSWORD:
            print(f"Use at least {MIN_PASSWORD} characters.")
        elif password != getpass.getpass("Repeat the password: "):
            print("The passwords do not match.")
        else:
            return password


def url_problem(url: str) -> str | None:
    """Explain a bad paste without repeating any of it."""
    if not url:
        return "Nothing was pasted."
    if url.count("://") > 1:
        return "It was pasted more than once. Paste it once, then press Enter."
    if not re.fullmatch(r"postgres(ql)?(\+psycopg)?://[^:@/\s]+:[^@/\s]+@[^@/\s]+/\S+", url):
        return "That is not a complete connection string. Use the Copy button in Neon."
    if "sslmode=" not in url:
        return "It must end with ?sslmode=require. Copy the whole string."
    return None


def _ask_database_url() -> str:
    print("Paste the connection string once. Nothing appears as you paste.")
    while True:
        url = getpass.getpass("Database connection string (hidden): ")
        url = url.strip().strip("'\"")
        problem = url_problem(url)
        if problem is None:
            print("Received.")
            return url
        print(problem)


def check_connection(engine) -> None:
    """Fail with a plain message: driver errors can contain the password."""
    try:
        with engine.connect():
            return
    except Exception as error:  # noqa: BLE001 - never let the driver text through
        rejected = "password authentication failed" in str(error)
    sys.exit(
        "Neon rejected the password. Copy a fresh connection string and try again."
        if rejected
        else "Could not connect. Check the connection string and your internet."
    )


def direct_url(url: str) -> str:
    """Migrations need Neon's direct endpoint, not its transaction pooler."""
    return re.sub(r"-pooler(\.[^/@]*neon\.tech)", r"\1", url.strip().strip("'\""))


def configure_environment(url: str) -> None:
    os.environ.update(
        ENVIRONMENT="production",
        DATABASE_URL=direct_url(url),
        # Required by the settings checks but unused here: nothing is served.
        SECRET_KEY=secrets.token_hex(32),
        CORS_ORIGINS="https://setup.invalid",
        DEMO_PASSWORD="",
        ENABLE_DEMO_SEEDING="false",
    )


def create_admin(db, organization: str, name: str, email: str, password: str) -> None:
    from app.models import Organization, User
    from app.security import hash_password, normalize_email

    slug = re.sub(r"[^a-z0-9]+", "-", organization.lower()).strip("-") or "workspace"
    org = Organization(name=organization, slug=slug)
    db.add(org)
    db.flush()
    db.add(
        User(
            organization_id=org.id,
            full_name=name,
            email=normalize_email(email),
            password_hash=hash_password(password),
            role="admin",
        )
    )
    db.commit()


def main() -> None:
    configure_environment(_ask_database_url())

    from alembic import command
    from alembic.config import Config
    from app.db.session import SessionLocal, engine
    from app.demo_accounts import DEMO_ORGANIZATION_SLUG
    from app.models import Organization, User
    from sqlalchemy import select

    from scripts.demo_portfolio import build_demo_portfolio

    check_connection(engine)
    print(f"Connected to: {engine.url.host}")
    if input("Create the tables here? Type yes to continue: ").strip().lower() != "yes":
        sys.exit("Stopped. Nothing was changed.")

    backend = Path(__file__).resolve().parents[1]
    config = Config(str(backend / "alembic.ini"))
    config.set_main_option("script_location", str(backend / "alembic"))
    command.upgrade(config, "head")
    print("Tables are ready.")

    with SessionLocal() as db:
        existing = db.scalar(
            select(User.id)
            .join(Organization, Organization.id == User.organization_id)
            .where(User.role == "admin", Organization.slug != DEMO_ORGANIZATION_SLUG)
        )
        if existing:
            print("An administrator already exists, so none was added.")
        else:
            create_admin(
                db,
                _ask("Organisation name"),
                _ask("Your full name"),
                _ask("Admin email"),
                _ask_password(),
            )
            print("Administrator created.")

        if input("Add the public demo data? [yes/no]: ").strip().lower() == "yes":
            print("Adding demo data. This can take a few minutes...")
            created = build_demo_portfolio(db)
            print("Demo data added." if created else "Demo data already exists.")
    print("Done.")


if __name__ == "__main__":
    main()
