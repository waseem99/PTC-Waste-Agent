"""Native data evidence, separate from the legacy synthetic metric schema."""
from alembic import op
import sqlalchemy as sa

revision="0008"
down_revision="0007"
branch_labels=None
depends_on=None


def ident(name="id",primary=False):
    return sa.Column(name,sa.String(64),nullable=False,primary_key=primary)


def scalar(name,kind,nullable=False):
    return sa.Column(name,kind,nullable=nullable)


def fk(name,table):
    return sa.Column(name,sa.String(64),sa.ForeignKey(table+".id"),nullable=False)


def datecol(name):
    # Naive UTC storage, explicit UTC on the API contract, as in existing intelligence.
    return scalar(name,sa.DateTime(timezone=True))


def count(name):
    return scalar(name,sa.BigInteger())


def rate(name):
    return scalar(name,sa.Numeric(12,6),True)


def source_record():
    return [ident("id",True),fk("source_id","native_source_versions"),ident("record_key")]


def upgrade():
    op.create_table("native_source_versions",ident("id",True),ident("source_key"),
        ident("stage_revision"),ident("payload_sha256"),ident("layout_sha256"),ident("mapping_sha256"),
        scalar("kind",sa.String(16)),datecol("imported_at"),count("record_count"),
        sa.CheckConstraint("kind IN ('waste','states','catalogue') AND record_count > 0"),
        sa.UniqueConstraint("source_key","stage_revision","mapping_sha256"))
    op.create_table("native_source_heads",ident("id",True),fk("source_id","native_source_versions"),
        sa.UniqueConstraint("source_id"))
    op.create_table("native_waste_reports",*source_record(),fk("equipment_id","equipment"),
        scalar("production_day",sa.String(10)),datecol("starts_at"),datecol("ends_at"),
        count("good_production"),count("whole_waste"),count("partial_waste"),
        count("whole_denominator"),count("partial_denominator"),
        rate("whole_rate"),rate("partial_rate"),rate("reported_whole_rate"),rate("reported_partial_rate"),
        scalar("unit",sa.Unicode(128),True),scalar("definition_version",sa.String(64)),
        scalar("provenance",sa.UnicodeText()),
        sa.UniqueConstraint("source_id","record_key"),
        sa.CheckConstraint("ends_at > starts_at AND good_production >= 0 AND whole_waste >= 0 AND partial_waste >= 0"),
        sa.CheckConstraint("whole_denominator = good_production + whole_waste AND partial_denominator = good_production + partial_waste"))
    op.create_index("ix_native_waste_equipment_period","native_waste_reports",["equipment_id","starts_at"])
    op.create_table("native_waste_tags",*source_record(),fk("report_id","native_waste_reports"),
        scalar("module",sa.Unicode(128)),scalar("label",sa.Unicode(255)),count("quantity"),rate("rate"),
        scalar("provenance",sa.UnicodeText()),sa.CheckConstraint("quantity >= 0"),
        sa.UniqueConstraint("source_id","record_key"))
    op.create_index("ix_native_tags_report","native_waste_tags",["report_id"])
    op.create_table("native_machine_intervals",*source_record(),fk("equipment_id","equipment"),
        scalar("production_day",sa.String(10)),datecol("starts_at"),datecol("ends_at"),
        datecol("window_start"),datecol("window_end"),count("duration_seconds"),
        scalar("classification",sa.String(16)),scalar("source_category",sa.Unicode(128)),
        scalar("process_failure_flag",sa.Boolean()),scalar("start_shift",sa.Integer()),
        scalar("shift_slices",sa.UnicodeText()),scalar("provenance",sa.UnicodeText()),
        sa.UniqueConstraint("source_id","record_key"),
        sa.CheckConstraint("window_start <= starts_at AND starts_at < ends_at AND ends_at <= window_end AND duration_seconds > 0"),
        sa.CheckConstraint("classification IN ('RUN','PLANNED','UNPLANNED','UNKNOWN')"))
    op.create_index("ix_native_state_equipment_period","native_machine_intervals",["equipment_id","starts_at"])
    op.create_table("native_defect_catalogue",*source_record(),scalar("external_id",sa.Unicode(128)),
        scalar("title",sa.Unicode(255)),scalar("fault",sa.Unicode(255)),
        scalar("material",sa.Unicode(255)),scalar("category",sa.Unicode(255)),datecol("created_at"),
        scalar("provenance",sa.UnicodeText()),sa.UniqueConstraint("source_id","record_key"))


def downgrade():
    if op.get_bind().execute(sa.text("SELECT COUNT(*) FROM native_source_versions")).scalar_one():
        raise RuntimeError("Restore a reviewed backup before removing native evidence")
    for table in ("native_defect_catalogue","native_machine_intervals","native_waste_tags",
                  "native_waste_reports","native_source_heads","native_source_versions"):
        op.drop_table(table)
