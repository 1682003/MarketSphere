FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY apps/api/package*.json ./
RUN npm install

COPY apps/api/ ./

RUN npx prisma generate
RUN npm run build

EXPOSE 4002

CMD ["npm", "start"]
