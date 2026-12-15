FROM oven/bun:1.3.11 AS frontend
WORKDIR /src
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src/ src/
COPY packages/core/ packages/core/
COPY public/ public/
RUN bun run build

FROM golang:1.27-alpine AS backend
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY internal/ internal/
COPY resources/ resources/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /manga-shelf .

FROM alpine:3.23
WORKDIR /app
COPY --from=backend /manga-shelf /app/manga-shelf
COPY --from=frontend /src/public /app/public
USER 65532:65532
EXPOSE 7480
ENTRYPOINT ["/app/manga-shelf"]
