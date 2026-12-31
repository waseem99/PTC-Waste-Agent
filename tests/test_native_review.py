"""Invented native layout fixtures; no customer data or identifiers."""
from datetime import datetime
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from zipfile import ZipFile

from openpyxl import Workbook

from backend.ingestion.native_review import ReviewError, stage, summary, active
from backend.intelligence.native_review import read_preview


class NativeReviewTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        self.manifest=self.root/"manifest.json"
        self.db=self.root/"review.sqlite"
        self.doc={
            "version":"native-review-v1","timezone":"UTC","day_start_hour":7,
            "layouts":{
                "waste":{"period_separator":" / ","summary_row":4,
                    "cells":{"period":"B2","machine":"B3","production":"B4","waste":"B5","partial":"B6","waste_rate":"C5","partial_rate":"C6"},
                    "labels":{"A1":"Daily sample","A2":"Window","A3":"Asset","A4":"Good","A5":"Rejected","A6":"Reason counts"},
                    "tags":{"header_row":8,"last_row":10,
                        "headers":{"A":"Zone","B":"Reason","C":"Number","D":"Share","E":"Rate","F":"Accumulated"},
                        "columns":{"module":"A","tag":"B","quantity":"C","share":"D","rate":"E","cumulative":"F"}}},
                "states":{"sheet":"Intervals","start_cell":"B2","end_cell":"B3","header_row":4,
                    "columns":{"line":"Group","machine":"Asset","category":"Class","state":"State",
                        "description":"Note","comment":"Comment","start":"Begin","end":"End","duration_minutes":"Minutes",
                        "production_day":"Day","shift":"Shift","failure":"Failure"},
                    "category_map":{"on":"RUN","idle":"PLANNED","off":"UNPLANNED"},
                    "failure_values":{"y":True,"n":False},
                    "shift_windows":{"1":[0,8],"2":[8,16],"3":[16,24]}},
                "catalogue":{"metadata_prefix":"Schema=","columns":{"id":"Key","created":"Created","title":"Title",
                    "fault":"Type","material":"Area","category":"Group"}}
            },
            "sources":[
                {"key":"demo-waste-day","kind":"waste","path":"w.xlsx","start":"2025-01-01T07:00:00+00:00","end":"2025-01-02T07:00:00+00:00",
                 "equipment_by_sheet":{"Example":{"equipment":"DEMO-01","source_machine":"Invented machine","unit":"pieces"}}},
                {"key":"demo-state-day","kind":"states","path":"s.xlsx","start":"2025-01-01T07:00:00+00:00","end":"2025-01-02T07:00:00+00:00",
                 "equipment_by_pair":{'["Demo group","Demo machine"]':"DEMO-01"}},
                {"key":"demo-catalogue","kind":"catalogue","path":"c.csv"}
            ]}
        self.waste()
        self.states()
        self.catalogue()
        self.save()

    def tearDown(self):
        self.tmp.cleanup()

    def save(self):
        self.manifest.write_text(json.dumps(self.doc),encoding="utf-8")

    def waste(self,good=100,waste=5,partial=8,*,wrong_rate=False,wrong_tag=False,dup=False,legacy=False,formula=False):
        b=Workbook()
        s=b.active
        s.title="Example"
        for row in [
            ["Daily sample"],["Window","2025-01-01 07:00:00 / 2025-01-02 07:00:00"],
            ["Asset","Invented machine"],["Good",good],
            ["Rejected",waste,"#DIV/0!" if not good else (0.99 if wrong_rate else waste/(good+waste))],
            ["Reason counts",partial,"#DIV/0!" if not good else partial/(good+partial)],
            [],["Zone","Reason","Number","Share","Rate","Accumulated"]]:
            s.append(row)
        if partial:
            qty=partial-1 if wrong_tag else partial
            s.append(["Demo zone","Legacy\u0080 tag" if legacy else "Example defect",qty,qty/partial,qty/(good+partial),qty/(good+partial)])
            if dup:
                s.append(["Demo zone","Example defect",qty,qty/partial,qty/(good+partial),(2*qty)/(good+partial)])
        else:
            s.append([None,None,0,"#DIV/0!","#DIV/0!","#DIV/0!"])
        if formula:
            s["C5"]="=B5/(B4+B5)" # no cached result; ingestion must not invent it
        b.save(self.root/"w.xlsx")

    def states(self,*,gap=False,overlap=False,bad_duration=False,bad_shift=False,boundary_gap=False):
        b=Workbook()
        s=b.active
        s.title="Intervals"
        a=datetime(2025,1,1,7)
        m=datetime(2025,1,1,16)
        z=datetime(2025,1,2,7)
        start=datetime(2025,1,1,8) if boundary_gap else a
        second=datetime(2025,1,1,17) if gap else datetime(2025,1,1,15) if overlap else m
        for r in [
            ["Synthetic intervals"],["Start",a],["End",z],
            ["Group","Asset","Class","State","Note","Comment","Begin","End","Minutes","Day","Shift","Failure"],
            ["Demo group","Demo machine","on","running","","",start,m,1 if bad_duration else (m-start).total_seconds()/60,datetime(2025,1,1),2 if bad_shift else 1,"n"],
            ["Demo group","Demo machine","off","stopped","","",second,z,(z-second).total_seconds()/60,datetime(2025,1,1),2,"y"],
        ]:
            s.append(r)
        b.save(self.root/"s.xlsx")

    def catalogue(self,duplicate_id=False):
        title="Invented long description "+"x"*150
        second_id="1" if duplicate_id else "2"
        (self.root/"c.csv").write_text('Schema={}\nKey,Created,Title,Type,Area,Group\n'
          f'1,2024-01-01T12:00:00Z,{title},X,Example area,Example group\n'
          f'{second_id},2024-01-02T12:00:00Z,{title},X,Example area,Example group\n',encoding="utf-8")

    def run_stage(self):
        return stage(self.manifest,self.db)

    def test_full_ingest_and_preview(self):
        r=self.run_stage()
        self.assertEqual(r["records"],{"waste_reports":1,"waste_tags":1,"machine_intervals":2,"defect_catalogue":2})
        self.assertEqual(r["matched_machine_days"],1)
        self.assertEqual(r["warnings"],{"partial_exceeds_total_waste":1,"duplicate_catalogue_definition":1})
        self.assertIsNone(r["quality_event_count"])
        p=read_preview(self.db)["days"][0]
        self.assertEqual(p["waste"]["waste_percent"],"4.761905")
        self.assertEqual(p["waste"]["partial_percent"],"7.407407")
        self.assertEqual(p["waste"]["pareto"][0]["share_percent"],"100.000000")
        self.assertEqual(p["machine"]["running_seconds"],32400)
        self.assertEqual(p["machine"]["unplanned_stop_seconds"],54000)
        self.assertEqual(p["machine"]["shifts"]["1"]["RUN_seconds"],28800)
        self.assertEqual(p["machine"]["shifts"]["2"]["RUN_seconds"],3600)
        self.assertIsNone(p["machine"]["mtbf_hours"])

    def test_idempotent_replay(self):
        self.run_stage()
        r=self.run_stage()
        self.assertEqual(r["run"],{"replayed":3})
        self.assertEqual(r["revision_count"],3)
        self.assertEqual(r["records"]["waste_reports"],1)

    def test_new_revision_and_stale_replay(self):
        self.run_stage()
        old=(self.root/"w.xlsx").read_bytes()
        with sqlite3.connect(self.db) as conn:
            rev=conn.execute("SELECT revision FROM source_heads WHERE source_key='demo-waste-day'").fetchone()[0]
        self.waste(waste=10)
        with self.assertRaisesRegex(ReviewError,"stale_predecessor"):
            self.run_stage()
        self.doc["sources"][0]["previous_revision"]=rev
        self.save()
        self.assertEqual(self.run_stage()["run"],{"accepted":1,"replayed":2})
        self.assertEqual(read_preview(self.db)["days"][0]["waste"]["waste"],10)
        (self.root/"w.xlsx").write_bytes(old)
        self.assertEqual(self.run_stage()["run"],{"replayed":3})
        self.assertEqual(read_preview(self.db)["days"][0]["waste"]["waste"],10)

    def test_atomic_reject_preserves_all_active_facts(self):
        self.run_stage()
        with sqlite3.connect(self.db) as conn:
            revisions=dict(conn.execute("SELECT source_key,revision FROM source_heads"))
        self.waste(waste=10)
        self.catalogue(duplicate_id=True)
        self.doc["sources"][0]["previous_revision"]=revisions["demo-waste-day"]
        self.doc["sources"][2]["previous_revision"]=revisions["demo-catalogue"]
        self.save()
        with self.assertRaisesRegex(ReviewError,"duplicate_catalogue_id"):
            self.run_stage()
        self.assertEqual(read_preview(self.db)["days"][0]["waste"]["waste"],5)

    def test_zero_production_is_unknown(self):
        self.waste(good=0,waste=0,partial=0)
        r=self.run_stage()
        self.assertEqual(r["warnings"]["zero_production"],1)
        self.assertIsNone(read_preview(self.db)["days"][0]["waste"]["waste_percent"])

    def test_wrong_cached_rate_rejected(self):
        self.waste(wrong_rate=True)
        with self.assertRaisesRegex(ReviewError,"reported_rate_mismatch"):
            self.run_stage()

    def test_partial_tag_reconciliation_rejected(self):
        self.waste(wrong_tag=True)
        with self.assertRaisesRegex(ReviewError,"partial_tag_total_mismatch"):
            self.run_stage()

    def test_duplicate_tag_rejected(self):
        self.waste(dup=True)
        with self.assertRaisesRegex(ReviewError,"duplicate_tag"):
            self.run_stage()

    def test_formula_without_cache_rejected(self):
        self.waste(formula=True)
        with self.assertRaisesRegex(ReviewError,"invalid_numeric"):
            self.run_stage()

    def test_legacy_tag_preserved_and_flagged(self):
        self.waste(legacy=True)
        self.assertEqual(self.run_stage()["warnings"]["tag_encoding_review"],1)
        with sqlite3.connect(self.db) as conn:
            tag=active(conn,"waste_tags")[0]
        self.assertIn("\u0080",tag["raw_tag"])
        self.assertIn("\\u0080",tag["tag"])

    def test_state_gap_not_complete(self):
        self.states(gap=True)
        self.assertEqual(self.run_stage()["warnings"]["state_gap"],1)
        self.assertFalse(read_preview(self.db)["days"][0]["machine"]["coverage_complete"])

    def test_extra_state_only_boundary_gap(self):
        self.states(boundary_gap=True)
        self.doc["sources"]=self.doc["sources"][1:]
        self.save()
        self.run_stage()
        p=read_preview(self.db)["days"][0]
        self.assertIsNone(p["waste"])
        self.assertFalse(p["machine"]["coverage_complete"])

    def test_state_overlap_rejected(self):
        self.states(overlap=True)
        with self.assertRaisesRegex(ReviewError,"overlapping_intervals"):
            self.run_stage()

    def test_state_duration_rejected(self):
        self.states(bad_duration=True)
        with self.assertRaisesRegex(ReviewError,"state_duration_mismatch"):
            self.run_stage()

    def test_shift_mismatch_rejected(self):
        self.states(bad_shift=True)
        with self.assertRaisesRegex(ReviewError,"shift_mismatch"):
            self.run_stage()

    def test_cross_source_overlap_rejected(self):
        alt=dict(self.doc["sources"][0],key="demo-overlap")
        self.doc["sources"].append(alt)
        self.save()
        with self.assertRaisesRegex(ReviewError,"cross_source_overlap"):
            self.run_stage()

    def test_unsafe_workbook_part_rejected(self):
        with ZipFile(self.root/"w.xlsx","a") as z:
            z.writestr("xl/externalLinks/externalLink1.xml","x")
        with self.assertRaisesRegex(ReviewError,"workbook_unsafe_parts"):
            self.run_stage()

    def test_source_outside_private_root_rejected(self):
        self.doc["sources"][0]["path"]="../not-approved.xlsx"
        self.save()
        with self.assertRaisesRegex(ReviewError,"source_outside_review_root"):
            self.run_stage()

    def test_operational_database_is_refused_without_modification(self):
        with sqlite3.connect(self.db) as conn:
            conn.execute("CREATE TABLE equipment(id TEXT)")
        with self.assertRaisesRegex(ReviewError,"not_review_database"):
            self.run_stage()
        with self.assertRaisesRegex(ReviewError,"not_review_database"):
            read_preview(self.db)
        with sqlite3.connect(self.db) as conn:
            self.assertEqual(conn.execute("SELECT name FROM sqlite_master").fetchall(),[("equipment",)])

    def test_calendar_change_refused(self):
        self.run_stage()
        self.doc["day_start_hour"]=8
        self.save()
        with self.assertRaisesRegex(ReviewError,"review_calendar_conflict"):
            self.run_stage()

    def test_read_preview_does_not_create_missing_db(self):
        with self.assertRaisesRegex(ReviewError,"review_database_missing"):
            read_preview(self.db)
        self.assertFalse(self.db.exists())

    def test_independent_source_day_is_not_inferred_as_quality_events(self):
        r=self.run_stage()
        self.assertIsNone(r["quality_event_count"])
        with sqlite3.connect(self.db) as conn:
            self.assertEqual(summary(conn)["records"]["defect_catalogue"],2)
            self.assertEqual(len(active(conn,"quality_observations")),0)


    def test_hourly_workbook_range_to_incremental_review(self):
        from zoneinfo import ZoneInfo
        from openpyxl import load_workbook
        from backend.ingestion.native_review import hourly_waste_rows
        from backend.ingestion.mixed_feed_review import build_review
        from test_mixed_feed_review import hourly_document, SCOPE, EQ

        path = self.root / "w.xlsx"
        item = dict(self.doc["sources"][0], end="2025-01-01T08:00:00+00:00")
        layout = self.doc["layouts"]["waste"]

        def read_window(period):
            book = load_workbook(path)
            book.active["B2"] = period
            book.save(path)
            book.close()
            return hourly_waste_rows(path.read_bytes(), item, layout, ZoneInfo("UTC"),
                                     unit="pieces", revision=1, previous_revision=None)

        doc = hourly_document()
        rows, warnings = read_window("2025-01-01 07:00:00 / 2025-01-01 08:00:00")
        self.assertEqual(warnings["partial_exceeds_total_waste"], 1)
        doc["waste"].update(rows=rows, unit="pieces", end=item["end"])
        result = build_review(doc, SCOPE, confirmed_waste=True)["waste"]
        assert result["equipment"][EQ]["totals"]["partial"] == 8
        assert result["equipment"][EQ]["totals"]["partial_rate"] == "7.407407"
        assert result["intervals"][0]["start"] == "2025-01-01T07:00:00Z"
        assert result["intervals"][0]["end"] == "2025-01-01T08:00:00Z"
        for invalid in ("2025-01-01 07:00:00", "2025-01-01 07:00:00 / 2025-01-01 07:15:00",
                        "2025-01-01 08:00:00 / 2025-01-01 09:00:00"):
            with self.assertRaises(ReviewError):
                read_window(invalid)


if __name__=="__main__":
    unittest.main()
