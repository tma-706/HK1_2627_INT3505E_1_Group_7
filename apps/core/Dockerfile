FROM node:22-bookworm-slim AS build
WORKDIR /app/apps/core
COPY packages/post-rules/ /app/packages/post-rules/
COPY apps/core/package*.json ./
RUN npm ci --no-audit --no-fund
COPY apps/core/tsconfig.json ./
COPY apps/core/src/ ./src/
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
WORKDIR /app/apps/core
ENV NODE_ENV=production
COPY --from=build /app/packages/post-rules /app/packages/post-rules/
COPY --from=build /app/apps/core/node_modules ./node_modules/
COPY --from=build /app/apps/core/dist ./dist/
COPY apps/core/package.json ./
USER node
CMD ["node", "dist/api.js"]
