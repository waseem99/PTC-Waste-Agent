"""Durable connector checkpoints and redacted run history."""
from alembic import op
import sqlalchemy as sa
revision="0006"
down_revision="0005"
branch_labels=None
depends_on=None

def upgrade():
    op.create_table("connector_state",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("checkpoint",sa.Text(),nullable=True),
        sa.Column("lease",sa.String(64),nullable=True),
        sa.Column("lease_until",sa.DateTime(),nullable=True),
        sa.Column("last_success",sa.DateTime(),nullable=True),
        sa.Column("last_status",sa.String(32),nullable=False))
    op.create_table("connector_runs",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("connector_id",sa.String(64),sa.ForeignKey("connector_state.id"),nullable=False),
        sa.Column("started_at",sa.DateTime(),nullable=False),
        sa.Column("finished_at",sa.DateTime(),nullable=True),
        sa.Column("status",sa.String(32),nullable=False),
        sa.Column("accepted",sa.Integer(),nullable=False),
        sa.Column("duplicates",sa.Integer(),nullable=False),
        sa.Column("rejected",sa.Integer(),nullable=False),
        sa.Column("reason",sa.String(64),nullable=True))

def downgrade():
    if op.get_bind().execute(sa.text("SELECT COUNT(*) FROM connector_runs")).scalar_one():
        raise RuntimeError("Restore backup before removing connector history")
    op.drop_table("connector_runs")
    op.drop_table("connector_state")
