"""Initial canonical schema; immutable migration."""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

def idcol():
    return sa.Column("id", sa.String(64), primary_key=True)

def s(name, size=128, nullable=False):
    return sa.Column(name, sa.String(size), nullable=nullable)

def fk(name, table, nullable=False):
    return sa.Column(name, sa.String(64), sa.ForeignKey(table + ".id"), nullable=nullable)

def n(name, nullable=False):
    return sa.Column(name, sa.BigInteger(), nullable=nullable)

def dt(name, nullable=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)

def rate(name, nullable=False):
    return sa.Column(name, sa.Numeric(12, 6), nullable=nullable)

def unique(*names):
    return sa.UniqueConstraint(*names)

def upgrade():
    op.create_table("equipment", idcol(), s("code"), s("name"), unique("code"))
    op.create_table("defects", idcol(), s("code"), s("name"), unique("code"))
    op.create_table("source_mappings", idcol(), s("source_kind"), s("external_code"), fk("equipment_id", "equipment"), dt("effective_from"), dt("effective_to", True), unique("source_kind", "external_code", "effective_from"))
    op.create_table("schedules", idcol(), fk("equipment_id", "equipment"), dt("starts_at"), dt("ends_at"), s("kind"), sa.CheckConstraint("ends_at > starts_at"))
    op.create_table("ingestion_runs", idcol(), s("source_kind"), s("status"), s("parser_version"), dt("started_at"), dt("finished_at", True))
    op.create_table("source_versions", idcol(), fk("run_id", "ingestion_runs"), s("source_kind"), s("external_key", 256), s("revision"), s("sha256", 64), s("validation_status"), unique("source_kind", "external_key", "revision"))
    op.create_table("quality_observations", idcol(), fk("source_id", "source_versions"), fk("equipment_id", "equipment"), fk("defect_id", "defects"), s("external_key"), dt("observed_at"), n("quantity"), unique("source_id", "external_key"), sa.CheckConstraint("quantity >= 0"))
    op.create_table("waste_reports", idcol(), fk("source_id", "source_versions"), fk("equipment_id", "equipment"), dt("starts_at"), dt("ends_at"), n("production"), n("waste"), rate("reported_rate", True), unique("source_id", "equipment_id", "starts_at", "ends_at"), sa.CheckConstraint("ends_at > starts_at"), sa.CheckConstraint("production >= 0 AND waste >= 0"))
    op.create_table("waste_tags", idcol(), fk("report_id", "waste_reports"), fk("defect_id", "defects"), n("quantity"), unique("report_id", "defect_id"), sa.CheckConstraint("quantity >= 0"))
    op.create_table("machine_intervals", idcol(), fk("source_id", "source_versions"), fk("equipment_id", "equipment"), dt("starts_at"), dt("ends_at"), s("state"), unique("source_id", "equipment_id", "starts_at", "ends_at"), sa.CheckConstraint("ends_at > starts_at"))
    op.create_table("target_versions", idcol(), fk("equipment_id", "equipment"), fk("defect_id", "defects", True), s("metric"), n("version"), rate("threshold"), dt("effective_from"), dt("effective_to", True), unique("equipment_id", "defect_id", "metric", "version"))
    op.create_table("metric_snapshots", idcol(), fk("source_id", "source_versions"), fk("equipment_id", "equipment"), s("metric"), s("definition_version"), dt("starts_at"), dt("ends_at"), rate("value", True), n("numerator", True), n("denominator", True), unique("source_id", "equipment_id", "metric", "definition_version", "starts_at", "ends_at"))
    op.create_table("procedure_versions", idcol(), fk("equipment_id", "equipment"), fk("defect_id", "defects"), n("version"), s("status"), s("title", 256), unique("equipment_id", "defect_id", "version"))
    op.create_table("procedure_steps", idcol(), fk("procedure_id", "procedure_versions"), s("step_key"), sa.Column("instruction", sa.Text, nullable=False), sa.Column("branch_json", sa.Text, nullable=True), unique("procedure_id", "step_key"))
    op.create_table("cases", idcol(), fk("equipment_id", "equipment"), fk("target_id", "target_versions", True), fk("procedure_id", "procedure_versions", True), s("breach_key", 256), s("status"), s("owner", nullable=True), n("row_version"), dt("created_at"), unique("breach_key"), sa.CheckConstraint("row_version >= 1"))
    op.create_table("case_evidence", idcol(), fk("case_id", "cases"), fk("snapshot_id", "metric_snapshots"), s("kind"), unique("case_id", "snapshot_id", "kind"))
    op.create_table("case_responses", idcol(), fk("case_id", "cases"), fk("step_id", "procedure_steps"), s("actor"), s("idempotency_key"), sa.Column("response", sa.Text, nullable=False), dt("created_at"), unique("case_id", "idempotency_key"))
    op.create_table("corrective_actions", idcol(), fk("case_id", "cases"), s("actor"), s("idempotency_key"), sa.Column("description", sa.Text, nullable=False), dt("created_at"), unique("case_id", "idempotency_key"))
    op.create_table("case_reviews", idcol(), fk("case_id", "cases"), s("reviewer"), s("decision"), s("idempotency_key"), dt("created_at"), unique("case_id", "idempotency_key"))
    op.create_table("audit_events", idcol(), fk("case_id", "cases", True), s("actor"), s("event_type"), dt("created_at"), sa.Column("detail", sa.Text, nullable=False))
    op.create_index("ix_waste_period", "waste_reports", ["equipment_id", "starts_at"])
    op.create_index("ix_machine_period", "machine_intervals", ["equipment_id", "starts_at"])

def downgrade():
    for table in ("audit_events", "case_reviews", "corrective_actions", "case_responses", "case_evidence", "cases", "procedure_steps", "procedure_versions", "metric_snapshots", "target_versions", "machine_intervals", "waste_tags", "waste_reports", "quality_observations", "source_versions", "ingestion_runs", "schedules", "source_mappings", "defects", "equipment"):
        op.drop_table(table)
