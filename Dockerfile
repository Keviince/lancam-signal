FROM --platform=$BUILDPLATFORM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22-alpine
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY server.mjs protocol.mjs ./
ENV BIND_HOST=0.0.0.0
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
