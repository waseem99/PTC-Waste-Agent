"""Source pointers, attempts, quarantine and additional normalized fields."""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("quality_observations", sa.Column("product_code", sa.String(128), nullable=True))
    op.add_column("waste_reports", sa.Column("external_key", sa.String(128), nullable=True))
    op.add_column("waste_reports", sa.Column("tags_available", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("machine_intervals", sa.Column("external_key", sa.String(128), nullable=True))
    op.add_column("machine_intervals", sa.Column("source_state", sa.String(128), nullable=True))
    op.add_column("machine_intervals", sa.Column("reported_duration_seconds", sa.BigInteger(), nullable=True))
    op.create_table("waste_tag_channels",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("tag_id", sa.String(64), sa.ForeignKey("waste_tags.id"), nullable=False),
        sa.Column("channel", sa.String(128), nullable=False),
        sa.Column("quantity", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("tag_id", "channel"), sa.CheckConstraint("quantity >= 0"))
    op.create_table("source_heads",
        sa.Column("source_kind", sa.String(128), primary_key=True),
        sa.Column("external_key", sa.String(256), primary_key=True),
        sa.Column("source_id", sa.String(64), sa.ForeignKey("source_versions.id"), nullable=False, unique=True))
    op.create_table("ingestion_attempts",
        sa.Column("run_id", sa.String(64), sa.ForeignKey("ingestion_runs.id"), primary_key=True),
        sa.Column("external_key", sa.String(256), nullable=False),
        sa.Column("revision", sa.String(128), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("source_id", sa.String(64), sa.ForeignKey("source_versions.id"), nullable=True),
        sa.Column("record_count", sa.Integer(), nullable=False))
    op.create_table("ingestion_diagnostics",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("run_id", sa.String(64), sa.ForeignKey("ingestion_runs.id"), nullable=False),
        sa.Column("severity", sa.String(16), nullable=False),
        sa.Column("code", sa.String(64), nullable=False),
        sa.Column("location", sa.String(128), nullable=False))
    conn = op.get_bind()
    ambiguity = "SELECT source_kind, external_key, COUNT(*) FROM source_versions WHERE validation_status = 'valid' GROUP BY source_kind, external_key HAVING COUNT(*) > 1"
    if op.get_context().as_sql:
        # Offline review SQL must preserve the same guard; never silently choose a legacy head.
        if op.get_context().dialect.name != "mssql":
            raise RuntimeError("Offline legacy reconciliation plan supported for SQL Server only")
        op.execute("IF EXISTS (" + ambiguity + ") BEGIN; THROW 50001, 'Ambiguous legacy versions: manual reconciliation required', 1; END")
    else:
        rows = conn.execute(sa.text(ambiguity)).all()
        if rows:
            raise RuntimeError("Ambiguous legacy versions: manual reconciliation required")
    conn.execute(sa.text("INSERT INTO source_heads (source_kind, external_key, source_id) SELECT source_kind, external_key, id FROM source_versions WHERE validation_status = 'valid'"))
    conn.execute(sa.text("UPDATE waste_reports SET tags_available = 1 WHERE id IN (SELECT report_id FROM waste_tags)"))

def downgrade():
    # Dropping revision pointers after replacements would silently expose old facts.
    conn = op.get_bind()
    if conn.execute(sa.text("SELECT COUNT(*) FROM ingestion_attempts")).scalar_one():
        raise RuntimeError("Downgrade requires disposable empty database or restore from backup")
    for table in ("ingestion_diagnostics", "ingestion_attempts", "source_heads", "waste_tag_channels"):
        op.drop_table(table)
    for table, columns in (
        ("machine_intervals", ("reported_duration_seconds", "source_state", "external_key")),
        ("waste_reports", ("tags_available", "external_key")),
        ("quality_observations", ("product_code",)),
    ):
        with op.batch_alter_table(table) as batch:
            for col in columns:
                batch.drop_column(col)
