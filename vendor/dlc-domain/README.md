# Standalone Strapi copy of @dlc/domain

The original Strapi app resolves this private package from the DLC pnpm
workspace. This repository deploys independently, so npm installs this copy
instead. Keep `src/index.cjs` and `src/index.d.ts` in sync with the monorepo's
`packages/domain/src` when the shared contract changes. Initially copied from
DLC commit `6869cecc43cccb77da54fa4c61b74ec5d9306b8b`.
