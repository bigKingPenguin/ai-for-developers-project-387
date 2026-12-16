FROM node:24.18.0-bookworm-slim AS web
WORKDIR /src/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.27.4-bookworm AS backend
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /server .
RUN install -d -m 0700 -o 65532 -g 65532 /rootfs/data

FROM scratch
WORKDIR /app
COPY --from=backend /rootfs/ /
COPY --from=web /src/frontend/dist ./frontend/dist
COPY --from=backend /server /app/server
ENV BOOKING_DB=/data/calendar.sqlite
ENV PORT=8080
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/server"]
