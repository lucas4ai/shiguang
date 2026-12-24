#!/bin/bash
# Retries the AI-path offline cases while the upstream LLM gateway is flaky (429/503).
cd /e/Project/OPC/shiguang
CASES="S-02 S-05 S-06 F-02 F-03 F-04 F-07 F-09 F-11 F-12 F-13 R-04 R-06 T-02 T-03 SC-01 SC-02 SC-03 N-01"
for i in 1 2 3 4 5 6 7 8 9 10; do
  PYTHONIOENCODING=utf-8 npx tsx --tsconfig docs/qa/scripts/tsconfig.json docs/qa/scripts/run-offline.ts $CASES > docs/qa/run-output/offline-ai.log 2>&1
  if ! grep -q "SKIP" docs/qa/run-output/offline-ai.log; then echo "HEALTHY attempt $i" >> docs/qa/run-output/offline-ai.log; break; fi
  echo "attempt $i: upstream unavailable, sleep 45s" >> docs/qa/run-output/offline-ai-retry.log
  sleep 45
done
echo DONE >> docs/qa/run-output/offline-ai-retry.log
