# Smart Edu - single instance image. Data lives in /data (mount a persistent disk/volume there).
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_PATH=/data/smart_edu.db
RUN mkdir -p /data
EXPOSE 3000
# Run exactly ONE instance: SQLite does not support several instances sharing one file.
CMD ["npm", "start"]
