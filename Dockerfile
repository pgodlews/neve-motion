# Névé Motion as a Hugging Face Docker Space: the static app and its room relay in one small container.
FROM node:22-alpine
ENV NODE_ENV=production PORT=7860
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN npm ci --prefix server --omit=dev --no-audit --no-fund && npm cache clean --force
COPY LICENSE ./
COPY server/server.mjs server/
COPY web/ web/
# the image's own user `node` is uid 1000, the one Spaces run as; the server writes nothing
USER 1000
EXPOSE 7860
CMD ["node", "server/server.mjs"]
