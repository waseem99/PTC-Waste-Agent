"""Build XLSX fixture bytes from invented data."""
from io import BytesIO
import json
from openpyxl import Workbook

def json_bytes(rows):
    return json.dumps(rows, sort_keys=True).encode("utf-8")

def waste_workbook(rows, include_tags=True):
    book = Workbook()
    sheet = book.active
    sheet.title = "Reports"
    fields = ("id", "equipment", "start", "end", "production", "waste", "reported_rate")
    sheet.append(fields)
    for row in rows:
        sheet.append([row.get(key) for key in fields])
    if include_tags:
        tags = book.create_sheet("Tags")
        tags.append(("report_id", "defect", "quantity", "channel"))
        for row in rows:
            for defect, qty in row.get("tags", {}).items():
                tags.append((row["id"], defect, qty, None))
    output = BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()
