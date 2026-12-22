#!/bin/bash
git diff --quiet HEAD^ HEAD -- \
  app/ \
  components/ \
  content/ \
  layouts/ \
  lib/ \
  prisma/ \
  public/ \
  realtime/ \
  hooks/ \
  scripts/ \
  next.config.ts \
  instrumentation.ts \
  proxy.ts \
  postcss.config.mjs \
  components.json \
  package.json \
  pnpm-lock.yaml \
  tsconfig.json
