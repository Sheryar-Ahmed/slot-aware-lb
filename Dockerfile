# One image for the worker and the load runner. Node runs the TypeScript directly.
FROM node:22.24.0-alpine3.25
WORKDIR /app
COPY package.json ./
COPY shared shared
COPY simulator simulator
COPY worker worker
COPY load load
USER 1000
EXPOSE 8080
CMD ["node", "worker/main.ts"]
