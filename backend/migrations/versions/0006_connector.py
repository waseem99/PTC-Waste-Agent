"""Durable connector checkpoints and per-item reconciliation."""
from alembic import op
import sqlalchemy as sa
revision="0006"
down_revision="0005"
branch_labels=None
depends_on=None

def upgrade():
    op.create_table("connector_checkpoints",
        sa.Column("scope",sa.String(64),primary_key=True),
        sa.Column("cursor",sa.Text(),nullable=True),
        sa.Column("generation",sa.Integer(),nullable=False),
        sa.Column("last_success",sa.DateTime(),nullable=True),
        sa.Column("last_attempt",sa.DateTime(),nullable=True),
        sa.Column("status",sa.String(32),nullable=False),
        sa.Column("reason",sa.String(64),nullable=True))
    op.create_table("connector_items",
        sa.Column("scope",sa.String(64),sa.ForeignKey("connector_checkpoints.scope"),primary_key=True),
        sa.Column("item_hash",sa.String(64),primary_key=True),
        sa.Column("revision",sa.String(64),nullable=False),
        sa.Column("source_key",sa.String(256),nullable=False))
    op.create_table("connector_runs",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("scope",sa.String(64),nullable=False),
        sa.Column("started_at",sa.DateTime(),nullable=False),
        sa.Column("finished_at",sa.DateTime(),nullable=True),
        sa.Column("status",sa.String(32),nullable=False),
        sa.Column("accepted",sa.Integer(),nullable=False),
        sa.Column("duplicates",sa.Integer(),nullable=False),
        sa.Column("rejected",sa.Integer(),nullable=False),
        sa.Column("reason",sa.String(64),nullable=True))

def downgrade():
    conn=op.get_bind()
    if conn.execute(sa.text("SELECT COUNT(*) FROM connector_runs")).scalar_one():
        raise RuntimeError("Restore backup to preserve connector history")
    for name in ("connector_runs","connector_items","connector_checkpoints"):
        op.drop_table(name)
