# Production Dockerfile cho OmniOps ERP API Gateway (Node 22 Alpine + node:sqlite WAL + Postgres + Redis)
FROM node:22-alpine

WORKDIR /app/server

# Cài đặt dependencies tối ưu cho Production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

# Copy mã nguồn backend và dữ liệu seed mặc định
COPY server/ ./
COPY data/ /app/data/

RUN mkdir -p /app/reports /app/server/jobs && chown -R node:node /app

USER node

ENV NODE_ENV=production
ENV API_PORT=3001
ENV TZ=Asia/Ho_Chi_Minh

EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3001/api/health || exit 1

CMD ["node", "index.js"]
