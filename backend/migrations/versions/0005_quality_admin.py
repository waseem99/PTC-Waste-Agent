"""Versioned configuration and measured action verification."""
from alembic import op
import sqlalchemy as sa
revision="0005"
down_revision="0004"
branch_labels=None
depends_on=None

def upgrade():
    op.add_column("corrective_actions",sa.Column("effective_at",sa.DateTime(),nullable=True))
    op.create_table("configuration_versions",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("equipment_id",sa.String(64),sa.ForeignKey("equipment.id"),nullable=False),
        sa.Column("kind",sa.String(32),nullable=False),
        sa.Column("config_key",sa.String(256),nullable=False),
        sa.Column("version",sa.Integer(),nullable=False),
        sa.Column("status",sa.String(32),nullable=False),
        sa.Column("payload",sa.Text(),nullable=False),
        sa.Column("actor",sa.String(128),nullable=False),
        sa.Column("created_at",sa.DateTime(),nullable=False),
        sa.Column("published_at",sa.DateTime(),nullable=True),
        sa.UniqueConstraint("equipment_id","kind","config_key","version"))
    op.create_table("action_verifications",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("case_id",sa.String(64),sa.ForeignKey("cases.id"),nullable=False),
        sa.Column("action_id",sa.String(64),sa.ForeignKey("corrective_actions.id"),nullable=False),
        sa.Column("review_id",sa.String(64),sa.ForeignKey("case_reviews.id"),nullable=False,unique=True),
        sa.Column("report_id",sa.String(64),sa.ForeignKey("waste_reports.id"),nullable=False),
        sa.Column("source_id",sa.String(64),sa.ForeignKey("source_versions.id"),nullable=False),
        sa.Column("target_id",sa.String(64),sa.ForeignKey("target_versions.id"),nullable=False),
        sa.Column("numerator",sa.BigInteger(),nullable=False),
        sa.Column("denominator",sa.BigInteger(),nullable=False),
        sa.Column("value",sa.Numeric(12,6),nullable=False),
        sa.Column("threshold",sa.Numeric(12,6),nullable=False),
        sa.Column("passed",sa.Boolean(),nullable=False),
        sa.Column("created_at",sa.DateTime(),nullable=False))

def downgrade():
    conn=op.get_bind()
    for name in ("action_verifications","configuration_versions","corrective_actions"):
        if conn.execute(sa.text("SELECT COUNT(*) FROM "+name)).scalar_one():
            raise RuntimeError("Restore backup before dropping populated configuration or action history")
    op.drop_table("action_verifications")
    op.drop_table("configuration_versions")
    with op.batch_alter_table("corrective_actions") as batch:
        batch.drop_column("effective_at")
