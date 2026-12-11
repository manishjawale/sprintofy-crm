FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY . .
USER node
EXPOSE 4000
CMD ["sh", "-c", "node scripts/migrate.js && node src/index.js"]
