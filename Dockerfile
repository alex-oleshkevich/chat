FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates sqlite3 tzdata \
    && rm -rf /var/lib/apt/lists/* && useradd -u 10001 -M app
WORKDIR /app
COPY target/release/chat /app/chat
COPY public /app/public
COPY resources/views /app/resources/views
COPY resources/fonts /app/resources/fonts
COPY lang /app/lang
RUN mkdir -p storage/app storage/framework storage/logs && chown -R app storage
USER 10001
ENV APP_ENV=production APP_DEBUG=false SERVER_HOST=0.0.0.0 SERVER_PORT=8000 LOG_CHANNEL=stderr
# rmcp logs the answers of services, which may repeat a key.
ENV RUST_LOG=info,rmcp=off
EXPOSE 8000
CMD ["./chat"]
