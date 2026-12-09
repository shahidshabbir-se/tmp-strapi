# DLC Strapi backend

Deploy this repository from its root using `Dockerfile`. If the hosting platform is configured to use an automatic builder (such as Railpack), select the Dockerfile builder instead. The Docker build copies `vendor/dlc-domain` before running `npm ci`, so the build does not need access to the DLC monorepo.

Set the Strapi environment variables in the hosting platform; the image does not include `.env`. See `strapi/.env.example` for the environment template. If you use SQLite or local uploads, mount persistent storage for `/app/.tmp` and `/app/public/uploads` as applicable.

For a local build on Node.js 24, run `npm ci --include=dev` and `npm run build` from the repository root.
