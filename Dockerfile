# Aşama 1: Üretim bağımlılıklarını kilitli lock dosyasından kur
FROM node:22.24.0-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Aşama 2: Minimum çalışma zamanı (güncel OS paketleri, npm/yarn/corepack temizlenmiş, non-root USER 65532)
FROM node:22.24.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

# OS güvenlik yamalarını uygula ve çalışma zamanında kullanılmayan paket yöneticilerini kaldır
RUN apk upgrade --no-cache \
  && rm -rf \
    /usr/local/lib/node_modules/npm \
    /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm \
    /usr/local/bin/npx \
    /usr/local/bin/corepack \
    /opt/yarn* \
    /usr/local/bin/yarn \
    /usr/local/bin/yarnpkg

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public

USER 65532

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "const http=require('node:http');const req=http.get('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz',res=>process.exit(res.statusCode===200?0:1));req.on('error',()=>process.exit(1));req.setTimeout(2500,()=>{req.destroy();process.exit(1);});"

CMD ["node", "src/server.js"]
