# The rug-alarm watcher as a container (a long-running process; it serves no HTTP).
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY watcher ./watcher
CMD ["npx", "tsx", "watcher/main.ts"]
