# Operator console rehearsal

Run only on disposable synthetic data. Record the build, profile, window, persona, machine and case. Never attach private content to evidence.

| Check | Exercise | Expected result |
| --- | --- | --- |
| OS01 | Open Operator mode on the fresh fleet. Select another machine, use focus mode and Escape. | Third machine leads by waste units on the initial fixture. Selected line stays marked independently of hover. A tie lists both. Incomplete fleet history withholds ranking. |
| OS02 | Choose Talk with local recognition unavailable. Type “Bring in technical agent”. Try a closure request. | Text input remains available. The station diagram appears after sending the question. No case write or automatic closure. Speech permission and accuracy require a real device test. |
| OS03 | In Knowledge library select the third machine. Download the practice revision. As manager stage it and inspect changed keys. As reviewer approve. As manager publish. | The draft has no effect until publication. Another machine retains its previous edition. A file without training markers is blocked locally. |
| OS04 | In the fresh four-machine profile, assign and start the third machine's 13:00 automatic case. Open operator review. Choose D-A, channel 1, Sample A and Restart. | Check case time separately from the briefing range. The station map shows a hypothesis. The system requires a physical check. Nothing operates machinery. |
| OS05 | Confirm the observation. Pause, change machines and return. Resume, exclude a hypothesis and support another with a training reference. | Only the original line restores its case. Check the excluded action ID in the trail. Publication of another edition leaves the prior investigation pinned. |
| OS06 | Record an action in the linked case and submit for review. Try approval first. In operator review, independently verify the two following hours and return to the case for a decision. | Approval waits for attestation and server checks. Replaced evidence, other tag increases or missing hours prevent approval. Review the result and exported CSV in Log. |
| OS07 | On another case flag damage or uncertainty. Try continuing. Withdraw the practice version and revisit a pinned review. | No further guidance or positive action. The operator can open the case for manual escalation. |
| OS08 | Compare line and fleet forecasts, change the illustrative reduction and inspect historical errors. | No projection on incomplete or misaligned inputs. The observed points stay fixed. Eight horizons show the fallback and comparison count. |

Run `python -m pytest -q tests/test_operator_library.py` and `bash qa/run_fleet_acceptance.sh` from the repository with the test dependencies installed. Use the generated training workbook only in the browser.

## Offline revision review

On an authorized private workstation, outside any shared evidence folder, supply paths through local variables. The output path must be new and outside the checkout.

```sh
python -m backend.ingestion.action_book "$NEW_BOOK"
python -m backend.ingestion.action_book "$NEW_BOOK" --previous "$OLD_BOOK" --out "$PRIVATE_REVIEW"
```

Compare additions, removals and edits in all seven sections. Review unmapped IDs, supplied status, machine and channel scope, event and tag combinations, evidence fields and referral rules with the process owner. The private review file contains source material. Keep it private and out of Git, CI, browser uploads and demo storage. A successful parse authorizes zero actions. Real feed reconciliation, approved procedures, quality criteria and device acceptance remain separate.
