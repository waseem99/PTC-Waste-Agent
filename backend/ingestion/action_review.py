"""Private workbook intake: catalogue definitions and draft actions, never agent guidance.

No writes to domain tables and no automated classification or approval. Source bytes
and normalized records stay in an isolated review workspace.
"""
from hashlib import sha256
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter, range_boundaries
from decimal import Decimal
from collections import Counter
import json
import os
import re

from backend.ingestion.native_review import workbook, sheet_rows, count, number, require, ReviewError, MAX_BYTES, MAX_EXPANDED

CAT_FIELDS = ("DEFECT CODE", "ELEMENT NAME", "ELEMENT CODE", "MATERIAL NAME", "MATERIAL CODE",
              "DEFECT CATEGORY", "DEFECT CATEGORY CODE", "DEFECT NUMBER", "DEFECT RANK", "DEFECT DESCRIPTION")
ACTION_FIELDS = ("Action ID", "Machine", "Channel", "Source reject tag", "Defect family", "Reject count",
                 "Share of partial waste %", "Priority rank", "Detection trigger", "Question 1",
                 "Question 2 if YES", "Question 2 if NO", "Suggested diagnostic check (not approved)",
                 "Possible cause to validate (not established)", "Action gate", "Verification",
                 "Escalation trigger", "Approval status", "SOP reference")


def text(value, limit=4000):
    require(isinstance(value,str) and bool(value.strip()) and len(value)<=limit,"invalid_review_text")
    return value.strip()


def read_rows(path, sheet, header_row, fields):
    """Exact header names, bounded workbook, checksum and row lineage."""
    path=Path(path)
    require(0<path.stat().st_size<=MAX_BYTES,"payload_size")
    raw=path.read_bytes()
    # The catalogue may contain inert external-link parts. Never load or resolve
    # them, and accept only independently verified simple local code concatenation.
    with ZipFile(BytesIO(raw)) as archive:
        entries=archive.infolist()
        require(len(entries)<=256 and sum(e.file_size for e in entries)<=MAX_EXPANDED
                and len({e.filename for e in entries})==len(entries),"unsafe_review_archive")
        require(not any("vbaproject" in e.filename.lower() for e in entries),"unsafe_review_archive")
    is_catalogue=fields==CAT_FIELDS
    book=(load_workbook(BytesIO(raw),read_only=True,data_only=True,keep_links=False)
          if is_catalogue else workbook(raw))
    formulas=None
    try:
        formulas=load_workbook(BytesIO(raw),read_only=True,data_only=False,keep_links=False)
        rows=sheet_rows(book,sheet)
        formula_rows=sheet_rows(formulas,sheet)
        require(type(header_row) is int and 1<=header_row<=len(rows),"invalid_header_row")
        header=list(rows[header_row-1])
        require(all(header.count(k)==1 for k in fields),"review_header_mismatch")
        positions=[header.index(k) for k in fields]
        records=[]
        for row_number,row in enumerate(rows[header_row:],header_row+1):
            values=[row[i] for i in positions]
            raw_values=[formula_rows[row_number-1][i] for i in positions]
            if all(v is None or v=="" for v in values):
                require(not any(isinstance(v,str) and v.startswith("=") for v in raw_values),"missing_formula_cache")
                continue
            require(all(v is not None and v!="" for v in values),"missing_review_field")
            for index, v in enumerate(raw_values):
                if isinstance(v,str) and v.startswith("="):
                    # A code formula may concatenate only cells of the same row.
                    refs=[get_column_letter(positions[k]+1)+str(row_number) for k in (2,4,6,8,7)]
                    allowed="="+"&".join(refs[:-1])+'&"-"&'+refs[-1]
                    require(is_catalogue and index==0 and v==allowed,"unsupported_review_formula")
            records.append((row_number,dict(zip(fields,values))))
        require(bool(records),"empty_review_sheet")
        return sha256(raw).hexdigest(),records
    finally:
        book.close()
        if formulas is not None:
            formulas.close()


def code(value):
    # Explicitly normalize formatting whitespace but never punctuation or meaning.
    value="".join(text(value,128).split())
    require(bool(re.fullmatch(r"[A-Za-z0-9-]{1,128}",value)),"invalid_defect_code")
    return value


def stage_catalogue(path, sheet, header_row=2):
    digest,rows=read_rows(path,sheet,header_row,CAT_FIELDS)
    records=[]
    seen=set()
    for row_num,r in rows:
        ident=code(r["DEFECT CODE"])
        constructed=code("".join(str(r[k]) for k in ("ELEMENT CODE","MATERIAL CODE","DEFECT CATEGORY CODE","DEFECT RANK"))+"-"+str(r["DEFECT NUMBER"]))
        require(ident==constructed,"defect_code_component_mismatch")
        require(ident not in seen,"duplicate_defect_code")
        seen.add(ident)
        rank="".join(text(r["DEFECT RANK"],16).split())
        require(rank in {"A","B"},"unknown_defect_rank")
        records.append(dict(code=ident,element=text(r["ELEMENT NAME"],128),
            element_code=text(r["ELEMENT CODE"],16),material=text(r["MATERIAL NAME"],128),
            material_code=text(str(r["MATERIAL CODE"]),32),category=text(r["DEFECT CATEGORY"],128),
            category_code=text(str(r["DEFECT CATEGORY CODE"]),32),defect_number=text(str(r["DEFECT NUMBER"]),32),
            rank=rank,description=text(r["DEFECT DESCRIPTION"]),source_sha256=digest,source_row=row_num,
            active_mapping=False))
    return records


def stage_filtered_catalogue(path, sheet, header_row=2):
    """Use the saved category value filter, never hidden rows alone.

    Support the explicit, simple table category filter; reject missing, stale
    or unsupported filter types rather than implicitly authorizing all codes.
    """
    catalogue=stage_catalogue(path,sheet,header_row)
    raw=Path(path).read_bytes()
    digest=sha256(raw).hexdigest()
    require(all(r["source_sha256"]==digest for r in catalogue),"catalogue_changed")
    book=load_workbook(BytesIO(raw),read_only=False,data_only=True,keep_links=False)
    try:
        ws=book[sheet]
        tables=[]
        for table in ws.tables.values():
            left,top,right,bottom=range_boundaries(table.ref)
            if (top==header_row and bottom==max(r["source_row"] for r in catalogue)
                    and tuple(ws.cell(top,c).value for c in range(left,right+1))==CAT_FIELDS
                    and tuple(c.name for c in table.tableColumns)==CAT_FIELDS):
                tables.append((table,left))
        require(len(tables)==1,"explicit_catalogue_table_required")
        table,left=tables[0]
        af=table.autoFilter
        require(af is not None and af.ref==table.ref and len(af.filterColumn)==1
                and not ws.auto_filter.ref,"explicit_category_filter_required")
        col=af.filterColumn[0]
        require(col.colId==CAT_FIELDS.index("DEFECT CATEGORY") and col.filters is not None
                and all(getattr(col,k) is None for k in ("customFilters","dynamicFilter","top10","colorFilter","iconFilter"))
                and not col.filters.blank and not col.filters.dateGroupItem,"unsupported_catalogue_filter")
        values=list(col.filters.filter)
        require(bool(values) and all(isinstance(v,str) and bool(v.strip()) and v==v.strip() for v in values)
                and len(set(values))==len(values),"empty_or_invalid_catalogue_filter")
        selected=[r for r in catalogue if ws.cell(r["source_row"],left+col.colId).value in values]
        visible=[r for r in catalogue if not ws.row_dimensions[r["source_row"]].hidden]
        require(bool(selected) and selected==visible,"catalogue_filter_visibility_mismatch")
        selection={"version":"catalogue-category-filter-v1","source_sha256":digest,
                   "category_values":sorted(values),"eligible_codes":sorted(r["code"] for r in selected),
                   "selected_rows":sorted(r["source_row"] for r in selected),"total_definitions":len(catalogue)}
        validate_selection(catalogue,selection)
        return catalogue,selection
    finally:
        book.close()


def validate_selection(catalogue, selection):
    """Validate exact catalogue lineage and selection; no approval is implied."""
    require(isinstance(selection,dict) and set(selection)=={"version","source_sha256","category_values",
            "eligible_codes","selected_rows","total_definitions"}
            and selection["version"]=="catalogue-category-filter-v1"
            and type(selection["total_definitions"]) is int
            and selection["total_definitions"]==len(catalogue),"invalid_action_eligibility")
    values=selection["category_values"]
    require(isinstance(values,list) and bool(values) and all(isinstance(v,str) and v and v==v.strip() for v in values)
            and sorted(set(values))==values,"invalid_action_filter_values")
    require(all(r["source_sha256"]==selection["source_sha256"] for r in catalogue)
            and len({r["source_row"] for r in catalogue})==len(catalogue),"invalid_filter_lineage")
    selected=[r for r in catalogue if r["category"] in values]
    require(bool(selected) and selection["eligible_codes"]==sorted(r["code"] for r in selected)
            and selection["selected_rows"]==sorted(r["source_row"] for r in selected),"invalid_action_eligibility")
    return frozenset(selection["eligible_codes"])


def review_mapping_candidate(package, equipment_id, source_reject_tag, codes):
    """Prepare an SME review candidate; no writes, inferred mapping, or guidance."""
    require(package.get("version")=="catalogue-action-review-v2","filtered_catalogue_required")
    allowed=validate_selection(package["catalogue"],package["action_eligibility"])
    require(isinstance(codes,list) and bool(codes) and all(isinstance(c,str) and c in allowed for c in codes)
            and len(set(codes))==len(codes),"defect_code_not_action_eligible")
    require(any(r["equipment_id"]==equipment_id and r["source_reject_tag"]==source_reject_tag
                for r in package["mapping_queue"]),"unknown_observed_tag")
    return {"equipment_id":equipment_id,"source_reject_tag":source_reject_tag,
            "catalogue_codes":sorted(codes),"status":"pending_sme_approval","executable":False}


def stage_actions(path, sheet, machine_aliases, scope, observed_tags, header_row=1):
    """Exact machine/tag comparison only: no automatic defect-code or channel inference."""
    digest,rows=read_rows(path,sheet,header_row,ACTION_FIELDS)
    require(isinstance(machine_aliases,dict) and set(machine_aliases.values())<=scope.equipment_ids,
            "invalid_action_machine_mapping")
    records=[]
    seen=set()
    tag_keys=set()
    for row_num,r in rows:
        ident=text(r["Action ID"],128)
        require(ident not in seen,"duplicate_action_id")
        seen.add(ident)
        alias=text(r["Machine"],128)
        require(alias in machine_aliases,"unmapped_action_machine")
        equipment_id=machine_aliases[alias]
        tag=text(r["Source reject tag"],255)
        require((equipment_id,tag) not in tag_keys,"duplicate_action_tag")
        tag_keys.add((equipment_id,tag))
        share=number(r["Share of partial waste %"])
        require(share<=Decimal(100),"invalid_action_share")
        qty=count(r["Reject count"])
        rank=count(r["Priority rank"])
        require(rank>0,"invalid_priority_rank")
        fields={field:text(r[field]) for field in ACTION_FIELDS[8:] if field not in {"Approval status","SOP reference"}}
        records.append(dict(action_id=ident,equipment_id=equipment_id,channel=text(r["Channel"],128),
            source_reject_tag=tag,defect_family=text(r["Defect family"],128),sample_reject_count=qty,
            sample_share_percent=str(share),sample_priority_rank=rank,draft_fields=fields,
            supplied_approval_status=text(r["Approval status"],512),supplied_sop_reference=text(r["SOP reference"],512),
            observed_exact_tag=(equipment_id,tag) in observed_tags,catalogue_codes=[],
            mapping_status="pending_ptc_mapping",action_status="draft_review_only",executable=False,
            source_sha256=digest,source_row=row_num))
    return records


def review_package(catalogue, actions, scope, observed_tags, *, selection=None):
    """Only private review outputs; pending items never become agent procedures."""
    observed=set(observed_tags)
    require(all(eq in scope.equipment_ids for eq,_ in observed),"out_of_scope_observed_tag")
    covered={(a["equipment_id"],a["source_reject_tag"]) for a in actions if a["observed_exact_tag"]}
    package={"version":"catalogue-action-review-v1","catalogue":catalogue,"draft_actions":actions,
            "mapping_queue":[{"equipment_id":eq,"source_reject_tag":tag,"catalogue_codes":[],
                              "status":"pending_ptc_mapping","draft_action_available":(eq,tag) in covered}
                             for eq,tag in sorted(observed)],
            "summary":{"catalogue_codes":len(catalogue),"draft_actions":len(actions),
                       "exact_observed_action_tags":len(covered),"observed_machine_tags":len(observed),
                       "draft_actions_by_machine":dict(Counter(a["equipment_id"] for a in actions)),
                       "approved_mappings":0,"executable_actions":0,"production_import":False}}

    if selection is not None:
        allowed=validate_selection(catalogue,selection)
        package["version"]="catalogue-action-review-v2"
        package["action_eligibility"]=selection
        package["draft_actions"]=[dict(a,action_status="demo_sample_only",
            mapping_status="pending_filtered_code_mapping") for a in actions]
        package["mapping_queue"]=[dict(r,status="unclassified_action_scope",action_required=None)
                                  for r in package["mapping_queue"]]
        package["summary"].update(eligible_defect_codes=len(allowed),sample_actions=len(actions),
                                  unclassified_machine_tags=len(observed))
    return package


def save_private(package, path):
    path=Path(path).resolve()
    if path.is_relative_to(Path.cwd().resolve()):
        raise ReviewError("private_external_path_required")
    # New immutable artifact; owner only, no shell/log output of record data.
    with os.fdopen(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w",encoding="utf-8") as f:
        json.dump(package,f,ensure_ascii=False,sort_keys=True,indent=2)
