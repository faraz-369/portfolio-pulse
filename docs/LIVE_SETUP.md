# Going live: Vercel and Neon

Vercel runs both the website and the API (`vercel.json`). Neon holds the data.

## 1. Database

1. Create a Neon project in the same region as the Vercel functions.
2. Copy its connection string. The pooled and direct strings both work.
3. From a checkout of this repository, run (Windows PowerShell):

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r backend/requirements.txt
cd backend
..\.venv\Scripts\python -m scripts.setup_production
```

The script asks for the connection string and admin password at hidden prompts.
It shows the database host and changes nothing until you type `yes`. It creates
the tables, the first administrator and, optionally, the demo data.

## 2. Vercel environment variables

| Name | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `SECRET_KEY` | output of `python -c "import secrets; print(secrets.token_hex(32))"` |
| `DATABASE_URL` | the Neon connection string, ending with `sslmode=require` |
| `CORS_ORIGINS` | the site's address, for example `https://example.vercel.app` |
| `ENABLE_PUBLIC_DEMO` | `true` to show "Try the demo" |

Redeploy after changing any of them. The API refuses to start if a required
value is missing or unsafe.

## 3. The public demo

Visitors enter as a `viewer` in a separate organisation with synthetic data. The
API refuses every write from that role, and `tests/test_public_demo.py` checks
each write route. The demo accounts have random passwords that nobody knows.
Set `ENABLE_PUBLIC_DEMO=false` and redeploy to close the demo.

## Known limits

There is no login rate limiting, password reset email or MFA yet. Do not use the
site for real customer data until those exist.
