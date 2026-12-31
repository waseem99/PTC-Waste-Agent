"""Persist target evaluations and replay-safe case commands."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("target_evaluations",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False, unique=True),
        sa.Column("target_id", sa.String(64), sa.ForeignKey("target_versions.id"), nullable=False),
        sa.Column("case_id", sa.String(64), sa.ForeignKey("cases.id"), nullable=True),
        sa.Column("starts_at", sa.DateTime(), nullable=False),
        sa.Column("ends_at", sa.DateTime(), nullable=False),
        sa.Column("evaluated_at", sa.DateTime(), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("reason", sa.String(64), nullable=False),
        sa.Column("severity", sa.String(16), nullable=True),
        sa.Column("value", sa.Numeric(12,6), nullable=True),
        sa.Column("numerator", sa.BigInteger(), nullable=True),
        sa.Column("denominator", sa.BigInteger(), nullable=True),
        sa.Column("source_ids", sa.Text(), nullable=False),
        sa.Column("report_ids", sa.Text(), nullable=False),
        sa.CheckConstraint("ends_at > starts_at"))
    op.create_table("case_context",
        sa.Column("case_id", sa.String(64), sa.ForeignKey("cases.id"), primary_key=True),
        sa.Column("origin", sa.String(16), nullable=False),
        sa.Column("metric", sa.String(128), nullable=True),
        sa.Column("defect_id", sa.String(64), sa.ForeignKey("defects.id"), nullable=True),
        sa.Column("starts_at", sa.DateTime(), nullable=True),
        sa.Column("ends_at", sa.DateTime(), nullable=True),
        sa.Column("recurrence_of", sa.String(64), sa.ForeignKey("cases.id"), nullable=True),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("severity", sa.String(16), nullable=True))
    op.create_table("case_commands",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("case_id", sa.String(64), sa.ForeignKey("cases.id"), nullable=False),
        sa.Column("command_key", sa.String(128), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("result_json", sa.Text(), nullable=False),
        sa.UniqueConstraint("case_id", "command_key"))
    op.create_index("ix_case_context_recurrence", "case_context", ["metric", "defect_id", "starts_at"])
    op.create_index("ix_target_evaluation_window", "target_evaluations", ["target_id", "starts_at", "ends_at"])

def downgrade():
    conn = op.get_bind()
    for name in ("case_commands", "case_context", "target_evaluations"):
        if conn.execute(sa.text("SELECT COUNT(*) FROM " + name)).scalar_one():
            raise RuntimeError("Restore a backup instead of dropping populated intelligence history")
    for name in ("case_commands", "case_context", "target_evaluations"):
        op.drop_table(name)
