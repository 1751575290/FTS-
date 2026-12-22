FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /build
RUN npm install --global pnpm@11.25.0
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm build
ARG FTS_RELEASE=local
RUN echo "$FTS_RELEASE" | grep -Eq '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$' && \
    printf '\n<!--fts-release:%s-->\n' "$FTS_RELEASE" >> dist/index.html

FROM nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/fts-security-headers.conf
COPY --from=build /build/dist/ /usr/share/nginx/html/
EXPOSE 80
