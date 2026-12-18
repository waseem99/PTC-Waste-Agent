# WA-037 exact-image findings and reproducible review

PR #66 / CI run 50004920468, commit 084bba21d6b635044ed7e613a712e3917480d2ce: all eleven engineering jobs succeeded. All three exact-image security jobs failed; release gate was skipped. The official Functions host's local disabled startup and restart passed. Counts are scanner matches, not unique vulnerabilities.

| Role | Critical | High | Fixed-version matches | Review groups |
|---|---:|---:|---:|---:|
| Synthetic API | 2 | 59 | 0 | 61 |
| Private API (Debian 13 trial) | 10 | 106 | 0 | 116 |
| Private Functions | 35 | 217 | 5 | 250 |

The API runtime key preparation is now isolated (ADR 0004); compare new exact-image findings, and do not assume absent runtime tools imply patched base packages. Five Functions matches involve vendor ASP.NET assemblies; review patched supported Microsoft base images, do not patch assemblies in-place. All other high/critical matches need distribution/vendor or dependency-owner review; the scanner's missing fixed version is not proof of exploitability, nonapplicability or a permanent lack of fixes. The security hold is unchanged.

Download the three named exact-image artifacts from a trusted GitHub Actions run. Obtain commit and image IDs independently from the reviewed candidate manifests and CI job evidence. Run:
```sh
python -m qa.security_review_packet /secure/review COMMIT /secure/review/packet.json \
  --synthetic-image SHA256_SYNTH --api-image SHA256_API --functions-image SHA256_FUNCTIONS
```
The artifact filenames must be candidate-security-synthetic-api.zip, candidate-security-private-api.zip, and candidate-security-private-functions.zip. The CLI validates the scan source, gate JSON, SBOM and embedded file hashes against the independently supplied identities. It groups only identical role/package/version/advisory namespace/fix records, retaining the original number of matches, path and advisory references. Unknown-severity findings remain separately flagged. Self-consistency does not authenticate source origin or approve release. The worklist starts entirely unresolved. Use the original artifacts to determine applicability and vendor fixes; no exception mechanism is added. Keep any approvals or customer infrastructure data outside the public repository. PTC IT/security review remains required.

The private candidate also includes a mandatory exact-image ODBC connection receipt. Older review bundles are checked using their own pinned version of the validator; new bundles must include this additional evidence. See ADR 0004.

Current PR #71 run 50241494597: official Functions scan still failed (35 critical, 217 high, eight unknown); both API image scan jobs passed. The managed Functions code-only study is described in [ADR 0007](../adr/0007-managed-functions-code-review.md); it does not waive the existing container release gate.
