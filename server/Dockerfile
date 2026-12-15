FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig*.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
# Fonts for the preview watermark text.
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production DB_PATH=/data/tracery.db STORAGE_DIR=/data/files PORT=8787
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# /data is a mounted volume (Railway volume or `docker run -v`). No VOLUME line: Railway rejects it.
EXPOSE 8787
CMD ["npm", "start"]
