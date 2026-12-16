# LUPZN SpoolCore: plain Node, no build step, no dependencies.
FROM node:22-alpine
WORKDIR /app
# package.json, server/ and web/; .dockerignore keeps out the rest. SpoolCore Pro is not part of this repository:
# when the maintainer's checkout carries it in pro/ (own licence), it goes into the official image too, otherwise
# this is the plain MIT build.
COPY . ./
RUN mkdir -p /data && chown node:node /data
ENV PORT=3080 DATA_DIR=/data WEB_DIR=/app/web
USER node
EXPOSE 3080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD wget -qO- http://127.0.0.1:3080/health || exit 1
CMD ["node", "server/server.js"]
