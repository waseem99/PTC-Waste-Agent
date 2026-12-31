"""Persistent guided troubleshooting sessions and command replay."""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("agent_sessions",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("case_id",sa.String(64),sa.ForeignKey("cases.id"),nullable=False,unique=True),
        sa.Column("procedure_id",sa.String(64),sa.ForeignKey("procedure_versions.id"),nullable=True),
        sa.Column("defect_id",sa.String(64),sa.ForeignKey("defects.id"),nullable=True),
        sa.Column("state",sa.String(32),nullable=False),
        sa.Column("step_key",sa.String(128),nullable=True),
        sa.Column("version",sa.Integer(),nullable=False),
        sa.Column("created_at",sa.DateTime(),nullable=False),
        sa.Column("updated_at",sa.DateTime(),nullable=False),
        sa.CheckConstraint("version >= 1"))
    op.create_table("agent_messages",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("session_id",sa.String(64),sa.ForeignKey("agent_sessions.id"),nullable=False),
        sa.Column("sequence",sa.Integer(),nullable=False),
        sa.Column("speaker",sa.String(32),nullable=False),
        sa.Column("text",sa.Text(),nullable=False),
        sa.Column("metadata_json",sa.Text(),nullable=False),
        sa.Column("created_at",sa.DateTime(),nullable=False),
        sa.UniqueConstraint("session_id","sequence"))
    op.create_table("agent_commands",
        sa.Column("id",sa.String(64),primary_key=True),
        sa.Column("session_id",sa.String(64),sa.ForeignKey("agent_sessions.id"),nullable=False),
        sa.Column("command_key",sa.String(128),nullable=False),
        sa.Column("fingerprint",sa.String(64),nullable=False),
        sa.Column("result_json",sa.Text(),nullable=False),
        sa.UniqueConstraint("session_id","command_key"))

def downgrade():
    conn=op.get_bind()
    if conn.execute(sa.text("SELECT COUNT(*) FROM agent_sessions")).scalar_one():
        raise RuntimeError("Restore a backup instead of deleting conversation history")
    for name in ("agent_commands","agent_messages","agent_sessions"):
        op.drop_table(name)
