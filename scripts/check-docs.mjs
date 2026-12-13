import { execFileSync } from "node:child_process";

for (const script of ["tools/check_docs.py", "experiments/design-review/check_contracts.py"])
  execFileSync(process.platform === "win32" ? "python" : "python3", [script], { stdio: "inherit" });
