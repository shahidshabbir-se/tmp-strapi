FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++     && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY vendor/dlc-domain/ ./vendor/dlc-domain/
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=1337
WORKDIR /app
COPY --from=build --chown=node:node /app/ ./
RUN mkdir -p .tmp public/uploads && chown node:node .tmp public/uploads
USER node
EXPOSE 1337
CMD ["npm", "start"]
