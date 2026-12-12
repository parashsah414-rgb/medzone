# MEDZONE — standalone Docker image (Render ले यही प्रयोग गर्छ)।
# Bun runtime मा standalone/server.ts चल्छ: client/dist serve गर्छ,
# POST /actions handle गर्छ, SQLite database + local files प्रयोग गर्छ।

FROM oven/bun:1.3

WORKDIR /app

# Standalone server का dependencies मात्र install गर्ने (drizzle-orm)।
COPY standalone/package.json ./standalone/package.json
RUN cd standalone && bun install --production

# Prebuilt web app, prebuilt action bundle, migrations र server code।
COPY client/dist ./client/dist
COPY server/dist ./server/dist
COPY drizzle ./drizzle
COPY standalone ./standalone

ENV NODE_ENV=production
# Render ले PORT आफैं दिन्छ; server ले त्यही प्रयोग गर्छ।
EXPOSE 3000

CMD ["bun", "standalone/server.ts"]
