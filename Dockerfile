# Multi-stage Docker image for running TimeboPrint as a standalone Web App
FROM node:24-alpine AS builder
WORKDIR /app

COPY timeboprint/package.json timeboprint/package-lock.json ./
RUN npm ci

COPY timeboprint/ ./
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=5173
ENV TIMEBOPRINT_DATA_DIR=/data

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server
COPY --from=builder /app/shared ./shared
RUN find ./server ./shared -name '*.test.ts' -delete && mkdir -p /data

VOLUME ["/data"]
EXPOSE 5173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5173/api/health || exit 1

CMD ["node", "server/index.ts"]
