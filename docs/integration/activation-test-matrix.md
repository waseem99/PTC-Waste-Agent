# Activation regression matrix
| Case | Expected result | Evidence |
|---|---|---|
| Private-dev config missing/changed, CI, demo auth/flags or alternate DB URL | Refuse activation | test_private_activation.py |
| Azure SQL mock old schema or wrong identity | Refuse engine/identity | test_private_activation.py |
| API role tries any domain or ingestion write | Deny | test_private_activation.py |
| Ingest role tries domain write | Deny | test_private_activation.py |
| Verified private-dev API | GET only, no demo or agent guidance | test_private_activation.py |
| Multiple sources, partial failure, retry and replay | Preserve successful source, flag overall failure, no duplicates | test_private_activation.py |
| Duplicate source alias/item or overlapping List IDs | Reject batch before fetch | test_private_activation.py |
| Private network definitions | Offline Bicep compile only | infrastructure CI |
| Actual PTC Azure SQL/Graph/Entra/Copilot | Requires authorized private environment and evidence | pending |

No client data, credentials or tenant calls in CI. All production activation remains blocked.
