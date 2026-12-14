"""Independent path review and immutable import provenance."""
from alembic import op
import sqlalchemy as sa
revision="0007"
down_revision="0006"
branch_labels=None
depends_on=None

def upgrade():
    op.create_table("procedure_imports",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("equipment_id",sa.String(64),sa.ForeignKey("equipment.id"),nullable=False),
        sa.Column("procedure_id",sa.String(64),sa.ForeignKey("procedure_versions.id"),nullable=False,unique=True),
        sa.Column("command_key",sa.String(128),nullable=False),
        sa.Column("author",sa.String(128),nullable=False),
        sa.Column("source_ref",sa.String(128),nullable=False),
        sa.Column("fingerprint",sa.String(64),nullable=False),
        sa.Column("paths_json",sa.Text(),nullable=False),
        sa.Column("status",sa.String(32),nullable=False),
        sa.Column("reviewer",sa.String(128),nullable=True),
        sa.Column("review_note",sa.Text(),nullable=True),
        sa.Column("created_at",sa.DateTime(),nullable=False),
        sa.Column("reviewed_at",sa.DateTime(),nullable=True),
        sa.Column("published_at",sa.DateTime(),nullable=True),
        sa.UniqueConstraint("equipment_id","author","command_key"))
def downgrade():
    conn=op.get_bind()
    if conn.execute(sa.text("SELECT COUNT(*) FROM procedure_imports")).scalar_one():
        raise RuntimeError("Restore backup to preserve procedure review history")
    op.drop_table("procedure_imports")
