# Backup runner (docker-compose.prod.yml, profile « backup »): PostgreSQL 16 client tools, OpenSSL, age, the AWS CLI
# (S3-compatible upload, e.g. OVHcloud Object Storage) and scripts/backup.sh, restore-test.sh.
FROM postgres:16-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends openssl age awscli ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --chmod=755 scripts/backup.sh scripts/restore-test.sh /usr/local/bin/
ENTRYPOINT []
CMD ["backup.sh"]
