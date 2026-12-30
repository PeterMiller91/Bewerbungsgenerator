FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=optional --omit=dev --ignore-scripts && npm cache clean --force
COPY . .
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0
USER node
EXPOSE 3000
VOLUME /data
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
