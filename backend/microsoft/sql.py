"""Guarded SQL Server compatibility support. No production runtime activation."""
from datetime import timezone
from sqlalchemy import DateTime
from sqlalchemy.types import TypeDecorator
from sqlalchemy.dialects.mssql import DATETIMEOFFSET
from sqlalchemy.engine import URL
from uuid import UUID

class UTCOffset(TypeDecorator):
    impl=DateTime
    cache_ok=True

    def load_dialect_impl(self,dialect):
        return dialect.type_descriptor(DATETIMEOFFSET())

    def process_bind_param(self,value,dialect):
        if value is None:
            return None
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)

    def process_result_value(self,value,dialect):
        if value is None or value.tzinfo is None:
            return value
        return value.astimezone(timezone.utc).replace(tzinfo=None)

def azure_sql_url(server,database,client_id):
    if not isinstance(server,str) or not server.endswith(".database.windows.net") or any(c not in "abcdefghijklmnopqrstuvwxyz0123456789-." for c in server) or server.count(".")!=3:
        raise ValueError("Invalid Azure SQL host")
    if not isinstance(database,str) or not database or len(database)>128 or any(c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_" for c in database):
        raise ValueError("Invalid database")
    return URL.create("mssql+pyodbc",username=str(UUID(client_id)),host=server,port=1433,database=database,
        query={"driver":"ODBC Driver 18 for SQL Server","Authentication":"ActiveDirectoryMsi","Encrypt":"yes","TrustServerCertificate":"no"})
