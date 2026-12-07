# tfp-testbed-compose

Demo project (b) of the TFP test bed: a small "short links" service in TypeScript (Node) +
Postgres with a static frontend, run with docker compose (DEV/QA/PROD). It is built by TFP agents and
exists to exercise TFP on a realistic project; project (a), `tfp-testbed-k8s`, implements the same
contract in Python on k3d.

- What to build: `SPEC.md`, plus the shared contract `docs/testbed-spec.md` and
  `docs/testbed-environments.md` (copies; maintained in TFP's `testbed/`).
- How work is done: `AGENTS.md` (task protocol) and the board in `tasks/` (`python tasks.py list`).
- Check: `sh .taskcheck`.
