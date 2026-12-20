FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/var/lib/cruz-de-mayo
COPY package.json server.js ./
COPY public ./public
EXPOSE 3000
VOLUME ["/var/lib/cruz-de-mayo"]
CMD ["node", "server.js"]
