"""Generate a DBA-reviewed, insert-only SQL Server master-data initialization plan."""
import argparse
import json
import re
from pathlib import Path
from backend.microsoft.preflight import validate

def literal(value):
    return "N'"+value.replace("'","''")+"'"

def checked(value,limit):
    if not isinstance(value,str) or not value or value!=value.strip() or len(value.encode("utf-8"))>limit or not value.isprintable():
        raise ValueError("invalid_master_value")
    return value

def render(config,manifest):
    url,_,_=validate(config)
    if not re.fullmatch(r"waste_dev_[a-zA-Z0-9_]{1,80}",url.database or ""):
        raise ValueError("private_dev_database_required")
    if not isinstance(manifest,dict) or set(manifest)!={"equipment","defects"}:
        raise ValueError("invalid_master_manifest")
    lines=["-- REVIEW ONLY: authorized DBA, private development database, no runtime execution.",
        "SET XACT_ABORT ON;","SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;",
        "IF DB_NAME() <> "+literal(url.database)+" THROW 50002, 'Wrong database', 1;",
        "IF CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) <> N'Latin1_General_100_BIN2_UTF8' THROW 50002, 'Wrong collation', 1;",
        "IF OBJECT_ID('dbo.alembic_version','U') IS NULL THROW 50002, 'Missing reviewed schema', 1;",
        "IF (SELECT COUNT(*) FROM dbo.alembic_version) <> 1 OR NOT EXISTS (SELECT 1 FROM dbo.alembic_version WHERE version_num='0008') THROW 50002, 'Wrong schema', 1;",
        "BEGIN TRY","BEGIN TRANSACTION;"]
    for table in ("equipment","defects"):
        rows=manifest[table]
        if not isinstance(rows,list) or not 1<=len(rows)<=1000:
            raise ValueError("invalid_master_manifest")
        ids=set()
        codes=set()
        for row in rows:
            if not isinstance(row,dict) or set(row)!={"id","code","name"}:
                raise ValueError("invalid_master_manifest")
            ident,code,name=(checked(row[k],64 if k=="id" else 128) for k in ("id","code","name"))
            if ident in ids or code in codes:
                raise ValueError("duplicate_master_key")
            ids.add(ident)
            codes.add(code)
            i,c,n=map(literal,(ident,code,name))
            lines.extend([
                f"IF EXISTS (SELECT 1 FROM dbo.{table} WHERE (id={i} OR code={c}) AND NOT (id={i} AND code={c} AND name={n})) THROW 50002, 'Master conflict; no overwrite', 1;",
                f"IF NOT EXISTS (SELECT 1 FROM dbo.{table} WHERE id={i}) INSERT dbo.{table} (id,code,name) VALUES ({i},{c},{n});"])
    lines.extend(["COMMIT TRANSACTION;","END TRY","BEGIN CATCH","IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;","THROW;","END CATCH;"])
    return "\n".join(lines)+"\n"

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--config",required=True)
    parser.add_argument("--masters",required=True)
    parser.add_argument("--output",required=True)
    args=parser.parse_args()
    try:
        out=Path(args.output)
        if not out.is_absolute() or out.resolve().is_relative_to(Path.cwd().resolve()):
            raise ValueError()
        sql=render(json.loads(Path(args.config).read_text()),json.loads(Path(args.masters).read_text()))
        # Exclusive creation; no output to logs, no database connection.
        with out.open("x",encoding="utf-8") as handle:
            handle.write(sql)
    except (ValueError,KeyError,TypeError,OSError):
        raise SystemExit("Master plan blocked") from None
    print("Review SQL created; execution and authorization pending")

if __name__=="__main__":
    main()
