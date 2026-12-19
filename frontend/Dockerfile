FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-retries=5 --fetch-timeout=120000 --maxsockets=5
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --fetch-retries=5 --fetch-timeout=120000 --maxsockets=5
COPY --from=build /app/dist ./dist
COPY server ./server
ENV NODE_ENV=production \
    PORT=80 \
    HOST=0.0.0.0 \
    API_TARGET=http://backend:8000
USER node
EXPOSE 80
CMD ["node", "server/index.mjs"]
