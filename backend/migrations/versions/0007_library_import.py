"""Independent review and immutable synthetic library import records."""
from alembic import op
import sqlalchemy as sa
revision="0007"
down_revision="0006"
branch_labels=None
depends_on=None

def upgrade():
    op.create_table("library_imports",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("equipment_id",sa.String(64),sa.ForeignKey("equipment.id"),nullable=False),
        sa.Column("defect_id",sa.String(64),sa.ForeignKey("defects.id"),nullable=False),
        sa.Column("source_ref",sa.String(128),nullable=False),
        sa.Column("sha256",sa.String(64),nullable=False),
        sa.Column("payload",sa.Text(),nullable=False),
        sa.Column("status",sa.String(32),nullable=False),
        sa.Column("actor",sa.String(128),nullable=False),
        sa.Column("reviewer",sa.String(128),nullable=True),
        sa.Column("review_note",sa.String(512),nullable=True),
        sa.Column("procedure_id",sa.String(64),sa.ForeignKey("procedure_versions.id"),nullable=True),
        sa.Column("created_at",sa.DateTime(),nullable=False),
        sa.Column("reviewed_at",sa.DateTime(),nullable=True),
        sa.Column("published_at",sa.DateTime(),nullable=True),
        sa.UniqueConstraint("equipment_id","defect_id","sha256"))

def downgrade():
    if op.get_bind().execute(sa.text("SELECT COUNT(*) FROM library_imports")).scalar_one():
        raise RuntimeError("Restore backup before removing procedure approvals")
    op.drop_table("library_imports")
