FROM node:20-alpine

WORKDIR /app

# OpenSSL wird von Prisma benötigt
RUN apk add --no-cache openssl

# Dependencies (inkl. devDeps für Prisma CLI)
COPY package*.json ./
RUN npm ci

# Prisma Schema + Client generieren
COPY prisma ./prisma
RUN npx prisma generate

# Source
COPY src ./src

# Upload-Ordner anlegen
RUN mkdir -p /app/uploads

EXPOSE 3004

# Migrationen + Admin-Seed beim Start, dann Server starten
CMD ["sh", "-c", "npx prisma migrate deploy && node prisma/seed-admin.js && node src/server.js"]
