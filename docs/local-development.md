# Local synthetic development
Python 3.12, Node 22 and Docker are proposed. No tenant access necessary.

```sh
python -m venv .venv
# activate virtual environment
pip install -r requirements-dev.txt
python -m alembic upgrade head
python -m backend.seed
python -m pytest -q
uvicorn backend.main:app --reload
```

In a second terminal: cd frontend; npm install; npm run dev. Open the local Vite URL. Alternatively run docker compose up --build and open http://127.0.0.1:8000. Synthetic counts: equipment 1, quality observations 2, waste reports 2, machine intervals 4. No KPI production claims.

Functions: install Azure Functions Core Tools v4 and Azurite; from functions/ copy local.settings.example.json to local.settings.json; install requirements in a venv and run func start. Timer disabled by default; endpoint is a scaffold, no source reads.

Migrations: python -m alembic downgrade base (destructive; disposable demo database only), then upgrade head and seed. Never execute downgrade on operational data. Real Azure SQL migration validation deferred.

CI: Python lint/type checks/tests, frontend build, Docker smoke and secret scan. Direct dependencies pinned; full transitive lockfiles must be generated and reviewed in a network-enabled environment. No production CD.
